import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withTenantContext } from '@/db/rls';
import { resolveTenantAccess } from '@/modules/tenancy/service';
import { getNotificationProvider } from '@/modules/notifications';
import { recordAuditLog } from '@/modules/audit/logger';
import { getClientIp } from '@/modules/security/rate-limit';

const SAMPLE_STAGE_VALUES = [
  'registered',
  'collected',
  'received',
  'processing',
  'completed',
  'validated',
  'released',
  'rejected',
  'recollection_requested'
] as const;

const UpdateSampleSchema = z.object({
  stage: z.enum(SAMPLE_STAGE_VALUES),
  departmentId: z.string().uuid().optional().nullable(),
  rejectionReason: z.string().trim().max(400).optional(),
  notes: z.string().trim().max(400).optional()
});

export async function PATCH(
  req: NextRequest,
  context: { params: { slug: string; sampleId: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug);
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, user, membership, permissions, isPlatformAdmin } = access;
  const hasPerm = (p: Parameters<typeof permissions.includes>[0]) =>
    isPlatformAdmin || permissions.includes(p);

  try {
    const json = await req.json().catch(() => null);
    const parsed = UpdateSampleSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid sample transition payload' },
        { status: 400 }
      );
    }

    const d = parsed.data;

    // Role-based stage gate
    if (d.stage === 'collected' || d.stage === 'recollection_requested') {
      if (!hasPerm('lab:samples.collect') && !hasPerm('lab:samples.process') && !hasPerm('lab:bookings.manage')) {
        return NextResponse.json({ error: 'Permission denied: sample collection role required' }, { status: 403 });
      }
    } else if (d.stage === 'validated' || d.stage === 'released') {
      if (!hasPerm('lab:samples.validate') && !hasPerm('lab:results.validate') && !hasPerm('lab:results.release')) {
        return NextResponse.json(
          { error: 'Permission denied: QA / Clinical Approver authorization required to validate or release specimens' },
          { status: 403 }
        );
      }
    } else if (
      !hasPerm('lab:samples.process') &&
      !hasPerm('lab:samples.validate') &&
      !hasPerm('lab:bookings.manage')
    ) {
      return NextResponse.json({ error: 'Permission denied: laboratory bench processing access required' }, { status: 403 });
    }

    if ((d.stage === 'rejected' || d.stage === 'recollection_requested') && (!d.rejectionReason || d.rejectionReason.length < 5)) {
      return NextResponse.json(
        { error: 'Please specify a rejection / recollection reason (at least 5 characters)' },
        { status: 400 }
      );
    }

    const ip = getClientIp(req);

    const outcome = await withTenantContext(
      db,
      isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
      async (scopedDb) => {
        const sRes = await scopedDb.query<{
          id: string;
          booking_id: string;
          booking_ref: string;
          sample_barcode: string;
          current_stage: string;
          patient_user_id: string;
          patient_name: string;
          patient_email: string | null;
          patient_phone: string | null;
        }>(
          `SELECT s.id, s.booking_id, b.reference AS booking_ref, s.sample_barcode, s.current_stage,
                  pt.user_id AS patient_user_id, u.full_name AS patient_name,
                  u.email AS patient_email, u.phone AS patient_phone
           FROM samples s
           JOIN bookings b ON b.id = s.booking_id
           JOIN patients pt ON pt.id = b.patient_id
           JOIN users u ON u.id = pt.user_id
           WHERE s.id = $1 AND s.lab_id = $2
           FOR UPDATE`,
          [context.params.sampleId, lab.id]
        );

        const sample = sRes.rows[0];
        if (!sample) {
          return { errorStatus: 404, error: 'Specimen not found in this laboratory' } as const;
        }

        if (d.departmentId) {
          const dc = await scopedDb.query('SELECT id FROM departments WHERE id = $1 AND lab_id = $2', [d.departmentId, lab.id]);
          if (!dc.rows[0]) {
            return { errorStatus: 400, error: 'Department does not belong to this laboratory' } as const;
          }
        }

        const noteText =
          d.notes ||
          (d.rejectionReason ? `${d.stage.replace('_', ' ')}: ${d.rejectionReason}` : `Transitioned to ${d.stage.toUpperCase()}`);

        await scopedDb.query(
          `UPDATE samples
           SET current_stage = $2::text,
               department_id = COALESCE($3::uuid, department_id),
               collected_at = CASE WHEN $2::text = 'collected' AND collected_at IS NULL THEN CURRENT_TIMESTAMP ELSE collected_at END,
               phlebotomist_id = CASE WHEN $2::text = 'collected' AND phlebotomist_id IS NULL THEN $4::uuid ELSE phlebotomist_id END,
               received_at = CASE WHEN $2::text = 'received' AND received_at IS NULL THEN CURRENT_TIMESTAMP ELSE received_at END,
               received_by = CASE WHEN $2::text = 'received' AND received_by IS NULL THEN $4::uuid ELSE received_by END,
               rejection_reason = CASE WHEN $2::text IN ('rejected', 'recollection_requested') THEN $5::text ELSE rejection_reason END,
               recollection_count = CASE WHEN $2::text = 'recollection_requested' THEN COALESCE(recollection_count, 0) + 1 ELSE COALESCE(recollection_count, 0) END,
               notes = COALESCE($6::text, notes),
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1::uuid`,
          [sample.id, d.stage, d.departmentId ?? null, user.id, d.rejectionReason || null, d.notes || null]
        );

        await scopedDb.query(
          `INSERT INTO sample_events (lab_id, sample_id, stage, actor_id, actor_name, notes)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [lab.id, sample.id, d.stage, user.id, user.fullName, noteText]
        );

        // Keep booking lifecycle aligned non-destructively
        if (d.stage === 'collected' || d.stage === 'received') {
          await scopedDb.query(
            `UPDATE bookings
             SET status = CASE WHEN status IN ('booked', 'confirmed', 'collector_assigned') THEN 'sample_collected' ELSE status END,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1`,
            [sample.booking_id]
          );
        } else if (d.stage === 'processing' || d.stage === 'completed') {
          await scopedDb.query(
            `UPDATE bookings
             SET status = CASE WHEN status NOT IN ('results_ready', 'cancelled') THEN 'processing' ELSE status END,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1`,
            [sample.booking_id]
          );
        }

        return { errorStatus: null, sample, noteText } as const;
      }
    );

    if (outcome.errorStatus) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.errorStatus });
    }

    if (d.stage === 'rejected' || d.stage === 'recollection_requested') {
      const msg = `${lab.name} flagged specimen ${outcome.sample.sample_barcode} (booking ${outcome.sample.booking_ref}) for ${
        d.stage === 'recollection_requested' ? 'recollection' : 'rejection'
      }: ${d.rejectionReason}`;
      await db.query(
        `INSERT INTO notifications (user_id, lab_id, event, title, message, channel, status)
         VALUES ($1, $2, 'booking_confirmed', 'Specimen Exception Notice', $3, 'in_app', 'sent')`,
        [outcome.sample.patient_user_id, lab.id, msg]
      );
      await getNotificationProvider().send({
        recipient: {
          userId: outcome.sample.patient_user_id,
          name: outcome.sample.patient_name,
          email: outcome.sample.patient_email,
          phone: outcome.sample.patient_phone
        },
        event: 'booking_confirmed',
        title: 'Specimen Exception Notice',
        message: msg,
        channels: ['sms']
      });
    }

    await recordAuditLog(db, {
      labId: lab.id,
      actorId: user.id,
      actorRole: membership?.subRole || user.role,
      action:
        d.stage === 'rejected'
          ? 'SAMPLE_REJECTED'
          : d.stage === 'recollection_requested'
            ? 'SAMPLE_RECOLLECT'
            : 'SAMPLE_STAGE_UPDATED',
      entityType: 'sample',
      entityId: outcome.sample.id,
      description: `Specimen ${outcome.sample.sample_barcode} -> ${d.stage}: ${outcome.noteText}`,
      ipAddress: ip
    });

    return NextResponse.json({
      updated: true,
      stage: d.stage,
      sampleBarcode: outcome.sample.sample_barcode
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to update specimen stage' }, { status: 500 });
  }
}
