import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '../../../../db/client';
import { ensureDemoBootstrapped } from '../../../../db/bootstrap';
import { withTenantContext } from '../../../../db/rls';
import { getPaymentProvider } from '../../../../modules/payments';
import { getNotificationProvider } from '../../../../modules/notifications';
import { recordAuditLog } from '../../../../modules/audit/logger';

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const signature = req.headers.get('x-paystack-signature') || '';

    const paymentProvider = getPaymentProvider();
    const isValid = paymentProvider.verifyWebhookSignature(rawBody, signature);

    if (!isValid) {
      return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 400 });
    }

    const payload = JSON.parse(rawBody);
    const event = payload.event;
    const data = payload.data || {};
    const reference = data.reference;

    if (!reference || typeof reference !== 'string') {
      return NextResponse.json({ error: 'Missing transaction reference' }, { status: 400 });
    }

    const db = await getDb();
    await ensureDemoBootstrapped(db);

    if (event === 'charge.success') {
      // Look up payment record across tenants via platform admin RLS context
      const existingRes = await withTenantContext(db, { isPlatformAdmin: true }, async (adminDb) => {
        return adminDb.query<{
          id: string;
          lab_id: string;
          booking_id: string;
          patient_id: string;
          amount_kobo: number;
          status: string;
          patient_user_id: string;
          patient_name: string;
          patient_email: string | null;
          patient_phone: string | null;
          booking_ref: string;
        }>(
          `SELECT p.id, p.lab_id, p.booking_id, p.patient_id, p.amount_kobo, p.status,
                  pt.user_id AS patient_user_id, u.full_name AS patient_name, u.email AS patient_email, u.phone AS patient_phone,
                  b.reference AS booking_ref
           FROM payments p
           JOIN bookings b ON b.id = p.booking_id
           JOIN patients pt ON pt.id = p.patient_id
           JOIN users u ON u.id = pt.user_id
           WHERE p.transaction_reference = $1 OR p.idempotency_key = $1
           LIMIT 1`,
          [reference]
        );
      });

      const paymentRow = existingRes.rows[0];
      if (!paymentRow) {
        return NextResponse.json({ error: 'Referenced payment record not found' }, { status: 404 });
      }

      if (paymentRow.status === 'successful') {
        return NextResponse.json({ message: 'Event already processed', reference }, { status: 200 });
      }

      const paidAmountKobo = Number(data.amount || 0);
      if (paidAmountKobo > 0 && paidAmountKobo < paymentRow.amount_kobo) {
        return NextResponse.json(
          { error: 'Paid amount is less than required booking amount' },
          { status: 400 }
        );
      }

      await withTenantContext(db, { labId: paymentRow.lab_id }, async (scopedDb) => {
        await scopedDb.query(
          `UPDATE payments
           SET status = 'successful',
               metadata = $2::jsonb,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [paymentRow.id, JSON.stringify({ channel: data.channel || 'paystack', paidAt: data.paid_at || new Date().toISOString() })]
        );

        await scopedDb.query(
          `UPDATE bookings
           SET payment_status = 'paid',
               status = CASE WHEN status = 'booked' THEN 'confirmed' ELSE status END,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [paymentRow.booking_id]
        );
      });

      const amountNgn = (paymentRow.amount_kobo / 100).toLocaleString();
      const message = `Your booking ${paymentRow.booking_ref} has been confirmed. Payment of ₦${amountNgn} received successfully.`;

      await db.query(
        `INSERT INTO notifications (user_id, lab_id, event, title, message, channel, status)
         VALUES ($1, $2, 'payment_received', 'DamsX Booking Confirmed', $3, 'in_app', 'sent')`,
        [paymentRow.patient_user_id, paymentRow.lab_id, message]
      );

      const notificationProvider = getNotificationProvider();
      await notificationProvider.send({
        recipient: {
          userId: paymentRow.patient_user_id,
          name: paymentRow.patient_name || data.customer?.first_name || 'Patient',
          email: paymentRow.patient_email || data.customer?.email,
          phone: paymentRow.patient_phone || data.customer?.phone
        },
        event: 'booking_confirmed',
        title: 'DamsX Booking Confirmed',
        message,
        channels: ['sms', 'email']
      });

      await recordAuditLog(db, {
        labId: paymentRow.lab_id,
        actorId: paymentRow.patient_user_id,
        actorRole: 'system_webhook',
        action: 'PAYMENT_CONFIRMED',
        entityType: 'payment',
        entityId: paymentRow.id,
        description: `Payment ${reference} confirmed via Paystack webhook`
      });

      return NextResponse.json({ status: 'success', reference, bookingReference: paymentRow.booking_ref }, { status: 200 });
    }

    return NextResponse.json({ status: 'ignored_event', event }, { status: 200 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Webhook processing error' }, { status: 500 });
  }
}
