import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { z } from 'zod';
import { withTenantContext } from '@/db/rls';
import { resolveTenantAccess } from '@/modules/tenancy/service';
import { getNotificationProvider } from '@/modules/notifications';
import { recordAuditLog } from '@/modules/audit/logger';
import { getClientIp } from '@/modules/security/rate-limit';

export async function GET(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:finance.read');
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, isPlatformAdmin } = access;
  const { searchParams } = new URL(req.url);
  const statusFilter = searchParams.get('status')?.trim();
  const providerFilter = searchParams.get('provider')?.trim();
  const reconciledFilter = searchParams.get('reconciled')?.trim();
  const q = searchParams.get('q')?.trim();

  try {
    const data = await withTenantContext(
      db,
      isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
      async (scopedDb) => {
        // 1. Summary totals
        const summaryPayRes = await scopedDb.query<{
          gross_revenue_kobo: number;
          reconciled_kobo: number;
          unreconciled_kobo: number;
          total_transactions: number;
          unreconciled_count: number;
        }>(
          `SELECT
             COALESCE(SUM(amount_kobo) FILTER (WHERE status IN ('successful', 'refunded')), 0)::bigint AS gross_revenue_kobo,
             COALESCE(SUM(amount_kobo) FILTER (WHERE status = 'successful' AND reconciled_at IS NOT NULL), 0)::bigint AS reconciled_kobo,
             COALESCE(SUM(amount_kobo) FILTER (WHERE status = 'successful' AND reconciled_at IS NULL), 0)::bigint AS unreconciled_kobo,
             COUNT(*)::int AS total_transactions,
             COUNT(*) FILTER (WHERE status = 'successful' AND reconciled_at IS NULL)::int AS unreconciled_count
           FROM payments
           WHERE lab_id = $1`,
          [lab.id]
        );

        const outstandingRes = await scopedDb.query<{
          id: string;
          reference: string;
          patient_name: string;
          patient_phone: string | null;
          status: string;
          payment_method: string;
          scheduled_date: string;
          total_kobo: number;
        }>(
          `SELECT b.id, b.reference, u.full_name AS patient_name, u.phone AS patient_phone,
                  b.status, COALESCE(b.payment_method, 'pay_at_lab') AS payment_method,
                  b.scheduled_date::text AS scheduled_date, b.total_kobo
           FROM bookings b
           JOIN patients pt ON pt.id = b.patient_id
           JOIN users u ON u.id = pt.user_id
           WHERE b.lab_id = $1
             AND b.status != 'cancelled'
             AND COALESCE(b.payment_status, 'unpaid') NOT IN ('paid', 'refunded')
           ORDER BY b.scheduled_date ASC, b.created_at DESC`,
          [lab.id]
        );

        const refundsRes = await scopedDb.query<{
          id: string;
          payment_id: string;
          booking_id: string;
          booking_ref: string;
          patient_name: string;
          amount_kobo: number;
          reason: string;
          status: string;
          refund_reference: string;
          processed_by_name: string | null;
          created_at: string;
        }>(
          `SELECT rf.id, rf.payment_id, rf.booking_id, b.reference AS booking_ref,
                  u.full_name AS patient_name, rf.amount_kobo, rf.reason, rf.status,
                  rf.refund_reference, proc.full_name AS processed_by_name, rf.created_at
           FROM refunds rf
           JOIN bookings b ON b.id = rf.booking_id
           JOIN patients pt ON pt.id = b.patient_id
           JOIN users u ON u.id = pt.user_id
           LEFT JOIN users proc ON proc.id = rf.processed_by
           WHERE rf.lab_id = $1
           ORDER BY rf.created_at DESC
           LIMIT 50`,
          [lab.id]
        );

        // 2. Provider breakdown & daily revenue trend
        const providerRes = await scopedDb.query<{
          provider: string;
          tx_count: number;
          total_kobo: number;
        }>(
          `SELECT provider, COUNT(*)::int AS tx_count, COALESCE(SUM(amount_kobo), 0)::bigint AS total_kobo
           FROM payments
           WHERE lab_id = $1 AND status IN ('successful', 'refunded')
           GROUP BY provider
           ORDER BY total_kobo DESC`,
          [lab.id]
        );

        const dailyRes = await scopedDb.query<{
          day: string;
          tx_count: number;
          collected_kobo: number;
        }>(
          `SELECT DATE(created_at)::text AS day, COUNT(*)::int AS tx_count,
                  COALESCE(SUM(amount_kobo) FILTER (WHERE status = 'successful'), 0)::bigint AS collected_kobo
           FROM payments
           WHERE lab_id = $1
           GROUP BY DATE(created_at)
           ORDER BY day DESC
           LIMIT 14`,
          [lab.id]
        );

        // 3. Filtered Transactions
        const filters: string[] = ['p.lab_id = $1'];
        const params: any[] = [lab.id];

        if (statusFilter && statusFilter !== 'ALL') {
          params.push(statusFilter);
          filters.push(`p.status = $${params.length}`);
        }
        if (providerFilter && providerFilter !== 'ALL') {
          params.push(providerFilter);
          filters.push(`p.provider = $${params.length}`);
        }
        if (reconciledFilter === 'reconciled') {
          filters.push('p.reconciled_at IS NOT NULL');
        } else if (reconciledFilter === 'unreconciled') {
          filters.push("p.status = 'successful' AND p.reconciled_at IS NULL");
        }
        if (q) {
          params.push(`%${q}%`);
          filters.push(`(p.transaction_reference ILIKE $${params.length} OR b.reference ILIKE $${params.length} OR u.full_name ILIKE $${params.length})`);
        }

        const txRes = await scopedDb.query<{
          id: string;
          booking_id: string;
          booking_ref: string;
          patient_name: string;
          patient_email: string | null;
          provider: string;
          payment_channel: string | null;
          transaction_reference: string;
          amount_kobo: number;
          refunded_kobo: number;
          currency: string;
          status: string;
          reconciled_at: string | null;
          reconciled_by_name: string | null;
          reconciliation_notes: string | null;
          created_at: string;
        }>(
          `SELECT p.id, p.booking_id, b.reference AS booking_ref,
                  u.full_name AS patient_name, u.email AS patient_email,
                  p.provider, p.payment_channel, p.transaction_reference,
                  p.amount_kobo, COALESCE(p.refunded_kobo, 0) AS refunded_kobo,
                  p.currency, p.status, p.reconciled_at,
                  rec.full_name AS reconciled_by_name, p.reconciliation_notes, p.created_at
           FROM payments p
           JOIN bookings b ON b.id = p.booking_id
           JOIN patients pt ON pt.id = p.patient_id
           JOIN users u ON u.id = pt.user_id
           LEFT JOIN users rec ON rec.id = p.reconciled_by
           WHERE ${filters.join(' AND ')}
           ORDER BY p.created_at DESC
           LIMIT 100`,
          params
        );

        const s = summaryPayRes.rows[0];
        const gross = Number(s?.gross_revenue_kobo || 0);
        const refundedTotal = refundsRes.rows
          .filter((r) => r.status === 'processed')
          .reduce((sum, r) => sum + Number(r.amount_kobo), 0);
        const outstandingTotal = outstandingRes.rows.reduce((sum, b) => sum + Number(b.total_kobo), 0);

        return {
          summary: {
            grossRevenueKobo: gross,
            reconciledRevenueKobo: Number(s?.reconciled_kobo || 0),
            unreconciledRevenueKobo: Number(s?.unreconciled_kobo || 0),
            outstandingBalanceKobo: outstandingTotal,
            refundedTotalKobo: refundedTotal,
            netRevenueKobo: Math.max(0, gross - refundedTotal),
            totalTransactions: s?.total_transactions || 0,
            unreconciledCount: s?.unreconciled_count || 0,
            outstandingCount: outstandingRes.rows.length,
            refundsCount: refundsRes.rows.length
          },
          providerBreakdown: providerRes.rows.map((p) => ({
            provider: p.provider,
            count: p.tx_count,
            totalKobo: Number(p.total_kobo)
          })),
          dailyRevenue: [...dailyRes.rows].reverse().map((d) => ({
            date: d.day,
            count: d.tx_count,
            collectedKobo: Number(d.collected_kobo)
          })),
          transactions: txRes.rows.map((t) => ({
            id: t.id,
            bookingId: t.booking_id,
            bookingReference: t.booking_ref,
            patientName: t.patient_name,
            patientEmail: t.patient_email,
            provider: t.provider,
            paymentChannel: t.payment_channel,
            transactionReference: t.transaction_reference,
            amountKobo: t.amount_kobo,
            refundedKobo: t.refunded_kobo,
            currency: t.currency,
            status: t.status,
            reconciledAt: t.reconciled_at,
            reconciledByName: t.reconciled_by_name,
            reconciliationNotes: t.reconciliation_notes,
            createdAt: t.created_at
          })),
          outstandingBookings: outstandingRes.rows.map((b) => ({
            id: b.id,
            reference: b.reference,
            patientName: b.patient_name,
            patientPhone: b.patient_phone,
            status: b.status,
            paymentMethod: b.payment_method,
            scheduledDate: b.scheduled_date,
            totalKobo: b.total_kobo
          })),
          refunds: refundsRes.rows.map((r) => ({
            id: r.id,
            paymentId: r.payment_id,
            bookingId: r.booking_id,
            bookingReference: r.booking_ref,
            patientName: r.patient_name,
            amountKobo: r.amount_kobo,
            reason: r.reason,
            status: r.status,
            refundReference: r.refund_reference,
            processedByName: r.processed_by_name || 'System',
            createdAt: r.created_at
          }))
        };
      }
    );

    return NextResponse.json(data);
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to load financial records' }, { status: 500 });
  }
}

const FinanceActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('record_payment'),
    bookingId: z.string().uuid(),
    provider: z.enum(['cash_pos', 'bank_transfer', 'pos']).default('cash_pos'),
    notes: z.string().trim().max(300).optional()
  }),
  z.object({
    action: z.literal('reconcile'),
    paymentId: z.string().uuid(),
    notes: z.string().trim().max(400).optional()
  }),
  z.object({
    action: z.literal('refund'),
    paymentId: z.string().uuid(),
    amountKobo: z.number().int().positive(),
    reason: z.string().trim().min(5, 'Refund reason is required').max(400)
  })
]);

export async function POST(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug);
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, user, membership, permissions, isPlatformAdmin } = access;
  const hasPerm = (p: Parameters<typeof permissions.includes>[0]) =>
    isPlatformAdmin || permissions.includes(p);
  const ip = getClientIp(req);

  try {
    const json = await req.json().catch(() => null);
    const parsed = FinanceActionSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid financial request' },
        { status: 400 }
      );
    }

    const d = parsed.data;

    if (d.action === 'refund' && !hasPerm('lab:finance.refund')) {
      return NextResponse.json({ error: 'Permission denied: lab:finance.refund required' }, { status: 403 });
    }
    if (d.action === 'reconcile' && !hasPerm('lab:finance.manage')) {
      return NextResponse.json({ error: 'Permission denied: lab:finance.manage required' }, { status: 403 });
    }
    if (d.action === 'record_payment' && !hasPerm('lab:finance.manage') && !hasPerm('lab:bookings.manage')) {
      return NextResponse.json({ error: 'Permission denied: cannot record payment intake' }, { status: 403 });
    }

    const result = await withTenantContext(
      db,
      isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
      async (scopedDb) => {
        if (d.action === 'record_payment') {
          const bRes = await scopedDb.query<{
            id: string;
            reference: string;
            status: string;
            payment_status: string;
            patient_id: string;
            patient_user_id: string;
            patient_name: string;
            patient_email: string | null;
            patient_phone: string | null;
            total_kobo: number;
          }>(
            `SELECT b.id, b.reference, b.status, COALESCE(b.payment_status, 'unpaid') AS payment_status,
                    b.patient_id, pt.user_id AS patient_user_id,
                    u.full_name AS patient_name, u.email AS patient_email, u.phone AS patient_phone,
                    b.total_kobo
             FROM bookings b
             JOIN patients pt ON pt.id = b.patient_id
             JOIN users u ON u.id = pt.user_id
             WHERE b.id = $1 AND b.lab_id = $2
             FOR UPDATE`,
            [d.bookingId, lab.id]
          );

          const booking = bRes.rows[0];
          if (!booking) return { status: 404, error: 'Booking not found' } as const;
          if (booking.status === 'cancelled') return { status: 400, error: 'Booking is cancelled' } as const;
          if (booking.payment_status === 'paid') return { status: 400, error: 'Booking is already paid' } as const;

          const existingPay = await scopedDb.query<{ id: string }>(
            `SELECT id FROM payments WHERE booking_id = $1 AND lab_id = $2 ORDER BY created_at DESC LIMIT 1`,
            [booking.id, lab.id]
          );

          if (existingPay.rows[0]) {
            await scopedDb.query(
              `UPDATE payments
               SET provider = $2,
                   payment_channel = $2,
                   status = 'successful',
                   recorded_by = $3,
                   reconciliation_notes = COALESCE($4, reconciliation_notes),
                   updated_at = CURRENT_TIMESTAMP
               WHERE id = $1`,
              [existingPay.rows[0].id, d.provider, user.id, d.notes || null]
            );
          } else {
            const txRef = `FIN-${booking.reference}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
            await scopedDb.query(
              `INSERT INTO payments (lab_id, booking_id, patient_id, provider, payment_channel, transaction_reference, amount_kobo, currency, status, recorded_by, reconciliation_notes, idempotency_key)
               VALUES ($1, $2, $3, $4, $4, $5, $6, $7, 'successful', $8, $9, $5)`,
              [lab.id, booking.id, booking.patient_id, d.provider, txRef, booking.total_kobo, lab.currencyCode || 'NGN', user.id, d.notes || null]
            );
          }

          await scopedDb.query(
            `UPDATE bookings
             SET payment_status = 'paid',
                 payment_method = $2,
                 status = CASE WHEN status = 'booked' THEN 'confirmed' ELSE status END,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1`,
            [booking.id, d.provider]
          );

          return {
            status: 200,
            payload: { recorded: true },
            notify: {
              userId: booking.patient_user_id,
              name: booking.patient_name,
              email: booking.patient_email,
              phone: booking.patient_phone,
              title: 'Payment Recorded',
              message: `${lab.name} confirmed receipt of your ${d.provider.replace('_', ' ')} payment for booking ${booking.reference}.`
            },
            audit: {
              action: 'PAYMENT_RECORDED',
              entityType: 'booking',
              entityId: booking.id,
              description: `Collected ${d.provider} payment for ${booking.reference}`
            }
          } as const;
        }

        if (d.action === 'reconcile') {
          const pRes = await scopedDb.query<{ id: string; transaction_reference: string; status: string; reconciled_at: string | null }>(
            `SELECT id, transaction_reference, status, reconciled_at
             FROM payments
             WHERE id = $1 AND lab_id = $2
             FOR UPDATE`,
            [d.paymentId, lab.id]
          );
          const payment = pRes.rows[0];
          if (!payment) return { status: 404, error: 'Payment transaction not found' } as const;
          if (payment.status !== 'successful') {
            return { status: 400, error: `Only successful payments can be reconciled (current status: ${payment.status})` } as const;
          }

          await scopedDb.query(
            `UPDATE payments
             SET reconciled_at = COALESCE(reconciled_at, CURRENT_TIMESTAMP),
                 reconciled_by = $2,
                 reconciliation_notes = COALESCE($3, reconciliation_notes),
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1`,
            [payment.id, user.id, d.notes || 'Verified & reconciled by lab finance']
          );

          return {
            status: 200,
            payload: { reconciled: true },
            audit: {
              action: 'PAYMENT_RECONCILED',
              entityType: 'payment',
              entityId: payment.id,
              description: `Reconciled transaction ${payment.transaction_reference}`
            }
          } as const;
        }

        // action === 'refund'
        const pRes = await scopedDb.query<{
          id: string;
          booking_id: string;
          booking_ref: string;
          transaction_reference: string;
          amount_kobo: number;
          refunded_kobo: number;
          status: string;
          patient_user_id: string;
          patient_name: string;
          patient_email: string | null;
          patient_phone: string | null;
        }>(
          `SELECT p.id, p.booking_id, b.reference AS booking_ref, p.transaction_reference,
                  p.amount_kobo, COALESCE(p.refunded_kobo, 0) AS refunded_kobo, p.status,
                  pt.user_id AS patient_user_id, u.full_name AS patient_name,
                  u.email AS patient_email, u.phone AS patient_phone
           FROM payments p
           JOIN bookings b ON b.id = p.booking_id
           JOIN patients pt ON pt.id = p.patient_id
           JOIN users u ON u.id = pt.user_id
           WHERE p.id = $1 AND p.lab_id = $2
           FOR UPDATE`,
          [d.paymentId, lab.id]
        );

        const payment = pRes.rows[0];
        if (!payment) return { status: 404, error: 'Payment transaction not found' } as const;
        if (payment.status !== 'successful') {
          return { status: 400, error: `Cannot refund transaction in status "${payment.status}"` } as const;
        }

        const remainingRefundable = payment.amount_kobo - payment.refunded_kobo;
        if (d.amountKobo > remainingRefundable) {
          return {
            status: 400,
            error: `Refund amount exceeds remaining refundable balance (₦${(remainingRefundable / 100).toLocaleString()}).`
          } as const;
        }

        const newRefundedTotal = payment.refunded_kobo + d.amountKobo;
        const isFullRefund = newRefundedTotal >= payment.amount_kobo;
        const refundRef = `RFND-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

        const rfInsert = await scopedDb.query<{ id: string }>(
          `INSERT INTO refunds (lab_id, payment_id, booking_id, amount_kobo, reason, status, refund_reference, processed_by)
           VALUES ($1, $2, $3, $4, $5, 'processed', $6, $7)
           RETURNING id`,
          [lab.id, payment.id, payment.booking_id, d.amountKobo, d.reason, refundRef, user.id]
        );

        await scopedDb.query(
          `UPDATE payments
           SET refunded_kobo = $2,
               status = $3,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [payment.id, newRefundedTotal, isFullRefund ? 'refunded' : 'successful']
        );

        await scopedDb.query(
          `UPDATE bookings
           SET payment_status = $2,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [payment.booking_id, isFullRefund ? 'refunded' : 'partial_refund']
        );

        return {
          status: 201,
          payload: {
            refund: {
              id: rfInsert.rows[0].id,
              refundReference: refundRef,
              amountKobo: d.amountKobo,
              status: 'processed',
              fullRefund: isFullRefund
            }
          },
          notify: {
            userId: payment.patient_user_id,
            name: payment.patient_name,
            email: payment.patient_email,
            phone: payment.patient_phone,
            title: 'Payment Refund Processed',
            message: `A refund of ₦${(d.amountKobo / 100).toLocaleString()} (${refundRef}) was processed for booking ${payment.booking_ref}. Reason: ${d.reason}`
          },
          audit: {
            action: 'PAYMENT_REFUNDED',
            entityType: 'payment',
            entityId: payment.id,
            description: `Issued refund ${refundRef} of ₦${(d.amountKobo / 100).toLocaleString()} on ${payment.transaction_reference}: ${d.reason}`
          }
        } as const;
      }
    );

    if ('error' in result) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    if ('notify' in result && result.notify) {
      await db.query(
        `INSERT INTO notifications (user_id, lab_id, event, title, message, channel, status)
         VALUES ($1, $2, 'payment_received', $3, $4, 'in_app', 'sent')`,
        [result.notify.userId, lab.id, result.notify.title, result.notify.message]
      );
      await getNotificationProvider().send({
        recipient: {
          userId: result.notify.userId,
          name: result.notify.name,
          email: result.notify.email,
          phone: result.notify.phone
        },
        event: 'payment_received',
        title: result.notify.title,
        message: result.notify.message,
        channels: ['sms']
      });
    }

    await recordAuditLog(db, {
      labId: lab.id,
      actorId: user.id,
      actorRole: membership?.subRole || user.role,
      action: result.audit.action,
      entityType: result.audit.entityType,
      entityId: result.audit.entityId,
      description: result.audit.description,
      ipAddress: ip
    });

    return NextResponse.json(result.payload, { status: result.status });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Financial operation failed' }, { status: 500 });
  }
}
