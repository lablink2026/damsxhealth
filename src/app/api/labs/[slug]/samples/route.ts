import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { z } from 'zod';
import { withTenantContext } from '@/db/rls';
import { resolveTenantAccess } from '@/modules/tenancy/service';
import { recordAuditLog } from '@/modules/audit/logger';
import { getClientIp } from '@/modules/security/rate-limit';

export async function GET(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:samples.read');
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, isPlatformAdmin } = access;
  const { searchParams } = new URL(req.url);
  const stageFilter = searchParams.get('stage')?.trim();
  const deptFilter = searchParams.get('departmentId')?.trim();
  const q = searchParams.get('q')?.trim();

  try {
    const data = await withTenantContext(
      db,
      isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
      async (scopedDb) => {
        const filters: string[] = ['s.lab_id = $1'];
        const params: any[] = [lab.id];

        if (stageFilter && stageFilter !== 'ALL') {
          if (stageFilter === 'received') {
            filters.push(`s.current_stage IN ('received', 'received_at_lab')`);
          } else {
            params.push(stageFilter);
            filters.push(`s.current_stage = $${params.length}`);
          }
        }
        if (deptFilter && deptFilter !== 'ALL') {
          params.push(deptFilter);
          filters.push(`s.department_id = $${params.length}`);
        }
        if (q) {
          params.push(`%${q}%`);
          filters.push(`(s.sample_barcode ILIKE $${params.length} OR b.reference ILIKE $${params.length} OR u.full_name ILIKE $${params.length})`);
        }

        const samplesRes = await scopedDb.query<{
          id: string;
          booking_id: string;
          booking_ref: string;
          patient_name: string;
          patient_sex: string;
          sample_barcode: string;
          sample_type: string;
          current_stage: string;
          collected_at: string | null;
          collection_location: string | null;
          phlebotomist_name: string | null;
          received_at: string | null;
          received_by_name: string | null;
          department_id: string | null;
          department_name: string | null;
          test_id: string | null;
          test_code: string | null;
          test_name: string | null;
          rejection_reason: string | null;
          recollection_count: number;
          notes: string | null;
          created_at: string;
        }>(
          `SELECT
             s.id, s.booking_id, b.reference AS booking_ref,
             u.full_name AS patient_name, pt.sex AS patient_sex,
             s.sample_barcode, s.sample_type, s.current_stage,
             s.collected_at, s.collection_location, ph.full_name AS phlebotomist_name,
             s.received_at, rec.full_name AS received_by_name,
             s.department_id, d.name AS department_name,
             s.test_id, t.code AS test_code, t.name AS test_name,
             s.rejection_reason, COALESCE(s.recollection_count, 0) AS recollection_count,
             s.notes, s.created_at
           FROM samples s
           JOIN bookings b ON b.id = s.booking_id
           JOIN patients pt ON pt.id = b.patient_id
           JOIN users u ON u.id = pt.user_id
           LEFT JOIN users ph ON ph.id = s.phlebotomist_id
           LEFT JOIN users rec ON rec.id = s.received_by
           LEFT JOIN departments d ON d.id = s.department_id
           LEFT JOIN tests t ON t.id = s.test_id
           WHERE ${filters.join(' AND ')}
           ORDER BY s.created_at DESC
           LIMIT 100`,
          params
        );

        const sampleIds = samplesRes.rows.map((s) => s.id);
        const eventsMap = new Map<string, Array<{ id: string; stage: string; actorName: string; notes: string | null; timestamp: string }>>();

        if (sampleIds.length > 0) {
          const evRes = await scopedDb.query<{
            id: string;
            sample_id: string;
            stage: string;
            actor_name: string;
            notes: string | null;
            event_timestamp: string;
          }>(
            `SELECT id, sample_id, stage, actor_name, notes, event_timestamp
             FROM sample_events
             WHERE sample_id = ANY($1::uuid[])
             ORDER BY event_timestamp DESC`,
            [sampleIds]
          );
          for (const ev of evRes.rows) {
            const list = eventsMap.get(ev.sample_id) || [];
            list.push({
              id: ev.id,
              stage: ev.stage,
              actorName: ev.actor_name,
              notes: ev.notes,
              timestamp: ev.event_timestamp
            });
            eventsMap.set(ev.sample_id, list);
          }
        }

        const deptsRes = await scopedDb.query<{ id: string; code: string; name: string }>(
          `SELECT id, code, name FROM departments WHERE lab_id = $1 AND is_active = true ORDER BY name ASC`,
          [lab.id]
        );

        const activeBookingsRes = await scopedDb.query<{
          id: string;
          reference: string;
          patient_name: string;
          collection_type: string;
          collection_address: string | null;
          assigned_department_id: string | null;
        }>(
          `SELECT b.id, b.reference, u.full_name AS patient_name, b.collection_type, b.collection_address, b.assigned_department_id
           FROM bookings b
           JOIN patients pt ON pt.id = b.patient_id
           JOIN users u ON u.id = pt.user_id
           WHERE b.lab_id = $1 AND b.status != 'cancelled'
           ORDER BY b.created_at DESC
           LIMIT 40`,
          [lab.id]
        );

        return {
          samples: samplesRes.rows.map((s) => ({
            id: s.id,
            bookingId: s.booking_id,
            bookingReference: s.booking_ref,
            patientName: s.patient_name,
            patientSex: s.patient_sex,
            sampleBarcode: s.sample_barcode,
            sampleType: s.sample_type,
            currentStage: s.current_stage === 'received_at_lab' ? 'received' : s.current_stage,
            rawStage: s.current_stage,
            collectedAt: s.collected_at,
            collectionLocation: s.collection_location,
            phlebotomistName: s.phlebotomist_name,
            receivedAt: s.received_at,
            receivedByName: s.received_by_name,
            departmentId: s.department_id,
            departmentName: s.department_name,
            testId: s.test_id,
            testCode: s.test_code,
            testName: s.test_name,
            rejectionReason: s.rejection_reason,
            recollectionCount: s.recollection_count,
            notes: s.notes,
            events: eventsMap.get(s.id) || [],
            createdAt: s.created_at
          })),
          departments: deptsRes.rows,
          activeBookings: activeBookingsRes.rows.map((b) => ({
            id: b.id,
            reference: b.reference,
            patientName: b.patient_name,
            collectionType: b.collection_type,
            collectionAddress: b.collection_address,
            departmentId: b.assigned_department_id
          }))
        };
      }
    );

    return NextResponse.json(data);
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to load samples' }, { status: 500 });
  }
}

const RegisterSampleSchema = z.object({
  bookingId: z.string().uuid(),
  departmentId: z.string().uuid().optional().nullable(),
  testId: z.string().uuid().optional().nullable(),
  sampleType: z.string().trim().min(2).max(100),
  collectionLocation: z.string().trim().max(250).optional(),
  initialStage: z.enum(['registered', 'collected']).default('registered'),
  notes: z.string().trim().max(400).optional()
});

export async function POST(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug);
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, user, membership, permissions, isPlatformAdmin } = access;
  const canCollect =
    isPlatformAdmin || permissions.includes('lab:samples.collect') || permissions.includes('lab:bookings.manage');
  if (!canCollect) {
    return NextResponse.json({ error: 'Permission denied: sample registration requires collection or booking privileges' }, { status: 403 });
  }

  try {
    const json = await req.json().catch(() => null);
    const parsed = RegisterSampleSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid sample registration details' },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const ip = getClientIp(req);

    const created = await withTenantContext(
      db,
      isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
      async (scopedDb) => {
        const bCheck = await scopedDb.query<{
          id: string;
          reference: string;
          assigned_department_id: string | null;
          collection_type: string;
          collection_address: string | null;
        }>(
          'SELECT id, reference, assigned_department_id, collection_type, collection_address FROM bookings WHERE id = $1 AND lab_id = $2 LIMIT 1',
          [d.bookingId, lab.id]
        );
        const booking = bCheck.rows[0];
        if (!booking) return { errorStatus: 404, error: 'Booking not found in this laboratory' } as const;

        if (d.departmentId) {
          const dc = await scopedDb.query('SELECT id FROM departments WHERE id = $1 AND lab_id = $2', [d.departmentId, lab.id]);
          if (!dc.rows[0]) return { errorStatus: 400, error: 'Department does not belong to this laboratory' } as const;
        }

        const barcode = `SMP-${lab.slug.slice(0, 3).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        const location =
          d.collectionLocation ||
          (booking.collection_type === 'home_collection'
            ? `Home: ${booking.collection_address || 'Patient address'}`
            : `Walk-in Reception · ${lab.name}`);

        const deptId = d.departmentId ?? booking.assigned_department_id;
        const collectedAt = d.initialStage === 'collected' ? new Date().toISOString() : null;

        const ins = await scopedDb.query<{ id: string }>(
          `INSERT INTO samples (
             lab_id, booking_id, department_id, test_id, sample_barcode, sample_type,
             collected_at, collection_location, phlebotomist_id, current_stage, notes
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
           RETURNING id`,
          [
            lab.id,
            booking.id,
            deptId,
            d.testId ?? null,
            barcode,
            d.sampleType,
            collectedAt,
            location,
            d.initialStage === 'collected' ? user.id : null,
            d.initialStage,
            d.notes || `Registered for booking ${booking.reference}`
          ]
        );

        const sampleId = ins.rows[0].id;
        await scopedDb.query(
          `INSERT INTO sample_events (lab_id, sample_id, stage, actor_id, actor_name, notes)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            lab.id,
            sampleId,
            d.initialStage,
            user.id,
            user.fullName,
            d.notes || `Specimen ${barcode} ${d.initialStage} at ${location}`
          ]
        );

        if (d.initialStage === 'collected') {
          await scopedDb.query(
            `UPDATE bookings
             SET status = CASE WHEN status IN ('booked', 'confirmed', 'collector_assigned') THEN 'sample_collected' ELSE status END,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1`,
            [booking.id]
          );
        }

        return { errorStatus: null, sampleId, barcode, bookingRef: booking.reference } as const;
      }
    );

    if (created.errorStatus) {
      return NextResponse.json({ error: created.error }, { status: created.errorStatus });
    }

    await recordAuditLog(db, {
      labId: lab.id,
      actorId: user.id,
      actorRole: membership?.subRole || user.role,
      action: 'SAMPLE_REGISTERED',
      entityType: 'sample',
      entityId: created.sampleId,
      description: `Registered specimen ${created.barcode} (${d.sampleType}) for ${created.bookingRef}`,
      ipAddress: ip
    });

    return NextResponse.json(
      { sample: { id: created.sampleId, barcode: created.barcode, stage: d.initialStage } },
      { status: 201 }
    );
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to register sample' }, { status: 500 });
  }
}
