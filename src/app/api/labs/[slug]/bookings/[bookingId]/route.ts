import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { z } from 'zod';
import { withTenantContext } from '@/db/rls';
import { resolveTenantAccess } from '@/modules/tenancy/service';
import { getNotificationProvider } from '@/modules/notifications';
import { recordAuditLog } from '@/modules/audit/logger';
import { getClientIp } from '@/modules/security/rate-limit';

const BookingActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('accept'),
    departmentId: z.string().uuid().optional().nullable()
  }),
  z.object({
    action: z.literal('reject'),
    reason: z.string().trim().min(3, 'Rejection reason is required').max(400)
  }),
  z.object({
    action: z.literal('assign'),
    departmentId: z.string().uuid().optional().nullable(),
    phlebotomistId: z.string().uuid().optional().nullable()
  }),
  z.object({
    action: z.literal('reschedule'),
    scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    scheduledSlot: z.string().trim().min(3).max(60),
    collectionAddress: z.string().trim().max(300).optional().nullable()
  }),
  z.object({
    action: z.literal('record_collection'),
    sampleType: z.string().trim().min(2).max(100).optional(),
    notes: z.string().trim().max(400).optional()
  }),
  z.object({
    action: z.literal('update_status'),
    status: z.enum(['confirmed', 'processing', 'results_ready'])
  }),
  z.object({
    action: z.literal('message_patient'),
    message: z.string().trim().min(3, 'Message text is required').max(600)
  }),
  z.object({
    action: z.literal('record_payment'),
    provider: z.enum(['cash_pos', 'bank_transfer', 'pos']).default('cash_pos'),
    notes: z.string().trim().max(300).optional()
  })
]);

export async function PATCH(
  req: NextRequest,
  context: { params: { slug: string; bookingId: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug);
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, user, membership, permissions, isPlatformAdmin } = access;
  const hasPerm = (p: Parameters<typeof permissions.includes>[0]) =>
    isPlatformAdmin || permissions.includes(p);

  try {
    const json = await req.json().catch(() => null);
    const parsed = BookingActionSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid booking action payload' },
        { status: 400 }
      );
    }

    const d = parsed.data;

    // Fine-grained RBAC gate per action
    if (d.action === 'record_collection') {
      if (!hasPerm('lab:samples.collect') && !hasPerm('lab:bookings.manage')) {
        return NextResponse.json({ error: 'Permission denied: sample collection access required' }, { status: 403 });
      }
    } else if (d.action === 'record_payment') {
      if (!hasPerm('lab:finance.manage') && !hasPerm('lab:bookings.manage')) {
        return NextResponse.json({ error: 'Permission denied: payment collection access required' }, { status: 403 });
      }
    } else if (d.action === 'update_status') {
      if (!hasPerm('lab:bookings.manage') && !hasPerm('lab:samples.process')) {
        return NextResponse.json({ error: 'Permission denied: insufficient privileges to update booking stage' }, { status: 403 });
      }
    } else if (d.action === 'message_patient') {
      if (!hasPerm('lab:bookings.manage') && !hasPerm('lab:samples.collect')) {
        return NextResponse.json({ error: 'Permission denied: cannot message patient' }, { status: 403 });
      }
    } else if (!hasPerm('lab:bookings.manage')) {
      return NextResponse.json({ error: 'Permission denied: lab:bookings.manage required' }, { status: 403 });
    }

    const ip = getClientIp(req);

    const outcome = await withTenantContext(
      db,
      isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
      async (scopedDb) => {
        const bRes = await scopedDb.query<{
          id: string;
          reference: string;
          status: string;
          patient_id: string;
          patient_user_id: string;
          patient_name: string;
          patient_email: string | null;
          patient_phone: string | null;
          collection_type: string;
          scheduled_date: string;
          scheduled_slot: string;
          payment_status: string;
          total_kobo: number;
        }>(
          `SELECT b.id, b.reference, b.status, b.patient_id, pt.user_id AS patient_user_id,
                  u.full_name AS patient_name, u.email AS patient_email, u.phone AS patient_phone,
                  b.collection_type, b.scheduled_date::text AS scheduled_date, b.scheduled_slot,
                  COALESCE(b.payment_status, 'unpaid') AS payment_status, b.total_kobo
           FROM bookings b
           JOIN patients pt ON pt.id = b.patient_id
           JOIN users u ON u.id = pt.user_id
           WHERE b.id = $1 AND b.lab_id = $2
           LIMIT 1`,
          [context.params.bookingId, lab.id]
        );

        const booking = bRes.rows[0];
        if (!booking) {
          return { errorStatus: 404, error: 'Booking not found in this laboratory' } as const;
        }

        // Validate optional department belongs to same lab
        if ('departmentId' in d && d.departmentId) {
          const deptCheck = await scopedDb.query<{ id: string }>(
            'SELECT id FROM departments WHERE id = $1 AND lab_id = $2 LIMIT 1',
            [d.departmentId, lab.id]
          );
          if (!deptCheck.rows[0]) {
            return { errorStatus: 400, error: 'Selected department does not belong to this laboratory' } as const;
          }
        }

        let notifyTitle: string | null = null;
        let notifyMsg: string | null = null;
        let auditAction = 'BOOKING_UPDATED';
        let auditDesc = `Updated booking ${booking.reference}`;
        let newStatus = booking.status;
        let createdSampleBarcode: string | null = null;

        if (d.action === 'accept') {
          if (booking.status === 'cancelled' || booking.status === 'results_ready') {
            return { errorStatus: 400, error: `Cannot accept booking in status "${booking.status}"` } as const;
          }
          newStatus = booking.status === 'booked' ? 'confirmed' : booking.status;
          await scopedDb.query(
            `UPDATE bookings
             SET status = $2,
                 assigned_department_id = COALESCE($3, assigned_department_id),
                 accepted_at = COALESCE(accepted_at, CURRENT_TIMESTAMP),
                 accepted_by = COALESCE(accepted_by, $4),
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1`,
            [booking.id, newStatus, d.departmentId ?? null, user.id]
          );
          auditAction = 'BOOKING_ACCEPTED';
          auditDesc = `Accepted booking ${booking.reference}`;
          notifyTitle = 'Booking Confirmed';
          notifyMsg = `${lab.name} confirmed your booking ${booking.reference} for ${booking.scheduled_date} (${booking.scheduled_slot}).`;
        } else if (d.action === 'reject') {
          if (booking.status === 'results_ready' || booking.status === 'cancelled') {
            return { errorStatus: 400, error: `Cannot reject booking in status "${booking.status}"` } as const;
          }
          newStatus = 'cancelled';
          await scopedDb.query(
            `UPDATE bookings
             SET status = 'cancelled',
                 rejection_reason = $2,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1`,
            [booking.id, d.reason]
          );
          auditAction = 'BOOKING_REJECTED';
          auditDesc = `Rejected/cancelled booking ${booking.reference}: ${d.reason}`;
          notifyTitle = 'Booking Update';
          notifyMsg = `${lab.name} could not fulfil booking ${booking.reference}: ${d.reason}`;
        } else if (d.action === 'assign') {
          if (d.departmentId !== undefined) {
            await scopedDb.query(
              `UPDATE bookings SET assigned_department_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
              [booking.id, d.departmentId]
            );
          }

          if (d.phlebotomistId) {
            const staffCheck = await scopedDb.query<{ id: string; full_name: string }>(
              `SELECT u.id, u.full_name
               FROM memberships m
               JOIN users u ON u.id = m.user_id
               WHERE m.lab_id = $1 AND m.user_id = $2 AND m.is_active = true
               LIMIT 1`,
              [lab.id, d.phlebotomistId]
            );
            if (!staffCheck.rows[0]) {
              return { errorStatus: 400, error: 'Selected collector is not an active staff member of this laboratory' } as const;
            }

            const existingVisit = await scopedDb.query<{ id: string }>(
              'SELECT id FROM collection_visits WHERE booking_id = $1 AND lab_id = $2 LIMIT 1',
              [booking.id, lab.id]
            );

            if (existingVisit.rows[0]) {
              await scopedDb.query(
                `UPDATE collection_visits SET phlebotomist_id = $2, status = 'assigned' WHERE id = $1`,
                [existingVisit.rows[0].id, d.phlebotomistId]
              );
            } else {
              await scopedDb.query(
                `INSERT INTO collection_visits (lab_id, booking_id, phlebotomist_id, status, scheduled_at)
                 VALUES ($1, $2, $3, 'assigned', $4)`,
                [lab.id, booking.id, d.phlebotomistId, `${booking.scheduled_date}T09:00:00Z`]
              );
            }

            if (booking.status === 'booked' || booking.status === 'confirmed') {
              newStatus = 'collector_assigned';
              await scopedDb.query(
                `UPDATE bookings SET status = 'collector_assigned', updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
                [booking.id]
              );
            }

            notifyTitle = 'Phlebotomist Assigned';
            notifyMsg = `${staffCheck.rows[0].full_name} has been assigned to collect samples for booking ${booking.reference}.`;
          }

          auditAction = 'BOOKING_ASSIGNED';
          auditDesc = `Updated department/collector assignment for ${booking.reference}`;
        } else if (d.action === 'reschedule') {
          await scopedDb.query(
            `UPDATE bookings
             SET scheduled_date = $2,
                 scheduled_slot = $3,
                 collection_address = COALESCE($4, collection_address),
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1`,
            [booking.id, d.scheduledDate, d.scheduledSlot, d.collectionAddress ?? null]
          );
          await scopedDb.query(
            `UPDATE collection_visits SET scheduled_at = $2 WHERE booking_id = $1`,
            [booking.id, `${d.scheduledDate}T09:00:00Z`]
          );
          auditAction = 'BOOKING_RESCHEDULED';
          auditDesc = `Rescheduled ${booking.reference} to ${d.scheduledDate} (${d.scheduledSlot})`;
          notifyTitle = 'Appointment Rescheduled';
          notifyMsg = `Your booking ${booking.reference} at ${lab.name} was rescheduled to ${d.scheduledDate} (${d.scheduledSlot}).`;
        } else if (d.action === 'record_collection') {
          if (booking.status === 'cancelled') {
            return { errorStatus: 400, error: 'Cannot record sample collection on a cancelled booking' } as const;
          }

          let inferredSampleType = d.sampleType;
          if (!inferredSampleType) {
            const tRes = await scopedDb.query<{ sample_type: string }>(
              `SELECT t.sample_type
               FROM booking_items bi
               JOIN tests t ON t.id = bi.test_id
               WHERE bi.booking_id = $1
               LIMIT 1`,
              [booking.id]
            );
            inferredSampleType = tRes.rows[0]?.sample_type || 'Whole Blood / Serum';
          }

          const barcode = `SMP-${lab.slug.slice(0, 3).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
          createdSampleBarcode = barcode;

          const sInsert = await scopedDb.query<{ id: string }>(
            `INSERT INTO samples (lab_id, booking_id, sample_barcode, sample_type, collected_at, phlebotomist_id, current_stage, notes)
             VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP, $5, 'collected', $6)
             RETURNING id`,
            [lab.id, booking.id, barcode, inferredSampleType, user.id, d.notes || 'Collected by laboratory personnel']
          );

          await scopedDb.query(
            `INSERT INTO sample_events (lab_id, sample_id, stage, actor_id, actor_name, notes)
             VALUES ($1, $2, 'collected', $3, $4, $5)`,
            [lab.id, sInsert.rows[0].id, user.id, user.fullName, d.notes || 'Specimen collected and barcoded']
          );

          await scopedDb.query(
            `UPDATE collection_visits
             SET status = 'collected', completed_at = CURRENT_TIMESTAMP
             WHERE booking_id = $1`,
            [booking.id]
          );

          newStatus = 'sample_collected';
          await scopedDb.query(
            `UPDATE bookings SET status = 'sample_collected', updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
            [booking.id]
          );

          auditAction = 'SAMPLE_COLLECTED';
          auditDesc = `Recorded specimen ${barcode} (${inferredSampleType}) for ${booking.reference}`;
          notifyTitle = 'Sample Collected';
          notifyMsg = `Your specimen (${barcode}) for booking ${booking.reference} has been collected and logged by ${lab.name}.`;
        } else if (d.action === 'update_status') {
          if (booking.status === 'cancelled') {
            return { errorStatus: 400, error: 'Cannot change status of a cancelled booking' } as const;
          }
          newStatus = d.status;
          await scopedDb.query(
            `UPDATE bookings SET status = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
            [booking.id, d.status]
          );
          auditAction = 'BOOKING_STAGE_CHANGED';
          auditDesc = `Moved booking ${booking.reference} to ${d.status}`;
        } else if (d.action === 'message_patient') {
          auditAction = 'PATIENT_MESSAGED';
          auditDesc = `Sent patient update on ${booking.reference}`;
          notifyTitle = `Message from ${lab.name}`;
          notifyMsg = d.message;
        } else if (d.action === 'record_payment') {
          if (booking.status === 'cancelled') {
            return { errorStatus: 400, error: 'Cannot collect payment for a cancelled booking' } as const;
          }
          if (booking.payment_status === 'paid') {
            return { errorStatus: 400, error: 'Booking payment is already settled' } as const;
          }

          const existingPayRes = await scopedDb.query<{ id: string }>(
            `SELECT id FROM payments WHERE booking_id = $1 AND lab_id = $2 ORDER BY created_at DESC LIMIT 1`,
            [booking.id, lab.id]
          );

          if (existingPayRes.rows[0]) {
            await scopedDb.query(
              `UPDATE payments
               SET provider = $2,
                   payment_channel = $2,
                   status = 'successful',
                   recorded_by = $3,
                   reconciliation_notes = COALESCE($4, reconciliation_notes),
                   updated_at = CURRENT_TIMESTAMP
               WHERE id = $1`,
              [existingPayRes.rows[0].id, d.provider, user.id, d.notes || null]
            );
          } else {
            const txRef = `REC-${booking.reference}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
            await scopedDb.query(
              `INSERT INTO payments (lab_id, booking_id, patient_id, provider, payment_channel, transaction_reference, amount_kobo, currency, status, recorded_by, reconciliation_notes, idempotency_key)
               VALUES ($1, $2, $3, $4, $4, $5, $6, $7, 'successful', $8, $9, $5)`,
              [lab.id, booking.id, booking.patient_id, d.provider, txRef, booking.total_kobo, lab.currencyCode || 'NGN', user.id, d.notes || null]
            );
          }

          if (booking.status === 'booked') newStatus = 'confirmed';
          await scopedDb.query(
            `UPDATE bookings
             SET payment_status = 'paid',
                 payment_method = $2,
                 status = $3,
                 accepted_at = COALESCE(accepted_at, CURRENT_TIMESTAMP),
                 accepted_by = COALESCE(accepted_by, $4),
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1`,
            [booking.id, d.provider, newStatus, user.id]
          );

          auditAction = 'PAYMENT_RECORDED';
          auditDesc = `Recorded ${d.provider} payment of ${(booking.total_kobo / 100).toLocaleString()} for ${booking.reference}`;
          notifyTitle = 'Payment Receipt';
          notifyMsg = `${lab.name} recorded your ${d.provider.replace('_', ' ')} payment for booking ${booking.reference}.`;
        }

        return {
          errorStatus: null,
          booking,
          newStatus,
          createdSampleBarcode,
          notifyTitle,
          notifyMsg,
          auditAction,
          auditDesc
        } as const;
      }
    );

    if (outcome.errorStatus) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.errorStatus });
    }

    if (outcome.notifyTitle && outcome.notifyMsg) {
      await db.query(
        `INSERT INTO notifications (user_id, lab_id, event, title, message, channel, status)
         VALUES ($1, $2, 'booking_confirmed', $3, $4, 'in_app', 'sent')`,
        [outcome.booking.patient_user_id, lab.id, outcome.notifyTitle, outcome.notifyMsg]
      );
      await getNotificationProvider().send({
        recipient: {
          userId: outcome.booking.patient_user_id,
          name: outcome.booking.patient_name,
          email: outcome.booking.patient_email,
          phone: outcome.booking.patient_phone
        },
        event: 'booking_confirmed',
        title: outcome.notifyTitle,
        message: outcome.notifyMsg,
        channels: ['sms']
      });
    }

    await recordAuditLog(db, {
      labId: lab.id,
      actorId: user.id,
      actorRole: membership?.subRole || user.role,
      action: outcome.auditAction,
      entityType: 'booking',
      entityId: outcome.booking.id,
      description: outcome.auditDesc,
      ipAddress: ip
    });

    return NextResponse.json({
      updated: true,
      status: outcome.newStatus,
      sampleBarcode: outcome.createdSampleBarcode
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to process booking action' }, { status: 500 });
  }
}
