import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '../../../../db/client';
import { ensureDemoBootstrapped } from '../../../../db/bootstrap';
import { withTenantContext } from '../../../../db/rls';
import { getPaymentProvider } from '../../../../modules/payments';
import { getNotificationProvider } from '../../../../modules/notifications';
import { recordAuditLog } from '../../../../modules/audit/logger';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const reference = body?.reference?.trim();
    if (!reference) {
      return NextResponse.json({ error: 'Transaction reference is required' }, { status: 400 });
    }

    const db = await getDb();
    await ensureDemoBootstrapped(db);

    const paymentRes = await withTenantContext(db, { isPlatformAdmin: true }, async (adminDb) => {
      return adminDb.query<{
        id: string;
        lab_id: string;
        booking_id: string;
        amount_kobo: number;
        status: string;
        booking_ref: string;
        patient_user_id: string;
        patient_name: string;
        patient_email: string | null;
        patient_phone: string | null;
      }>(
        `SELECT p.id, p.lab_id, p.booking_id, p.amount_kobo, p.status,
                b.reference AS booking_ref, pt.user_id AS patient_user_id,
                u.full_name AS patient_name, u.email AS patient_email, u.phone AS patient_phone
         FROM payments p
         JOIN bookings b ON b.id = p.booking_id
         JOIN patients pt ON pt.id = p.patient_id
         JOIN users u ON u.id = pt.user_id
         WHERE p.transaction_reference = $1
         LIMIT 1`,
        [reference]
      );
    });

    const paymentRow = paymentRes.rows[0];
    if (!paymentRow) {
      return NextResponse.json({ error: 'Payment record not found' }, { status: 404 });
    }

    if (paymentRow.status === 'successful') {
      return NextResponse.json({
        verified: true,
        alreadyProcessed: true,
        reference,
        bookingReference: paymentRow.booking_ref
      });
    }

    const paymentProvider = getPaymentProvider();
    const verification = await paymentProvider.verifyPayment(reference);

    if (!verification.success || verification.status !== 'successful') {
      await withTenantContext(db, { labId: paymentRow.lab_id }, async (scopedDb) => {
        await scopedDb.query(
          `UPDATE payments SET status = 'failed', updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
          [paymentRow.id]
        );
      });
      return NextResponse.json({ verified: false, error: 'Payment was not successful' }, { status: 402 });
    }

    // For real Paystack provider, ensure returned amount satisfies expected amount
    if (paymentProvider.name === 'paystack' && verification.amountKobo < paymentRow.amount_kobo) {
      return NextResponse.json({ verified: false, error: 'Paid amount mismatch' }, { status: 400 });
    }

    await withTenantContext(db, { labId: paymentRow.lab_id }, async (scopedDb) => {
      await scopedDb.query(
        `UPDATE payments
         SET status = 'successful',
             metadata = $2::jsonb,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [paymentRow.id, JSON.stringify({ channel: verification.channel, paidAt: verification.paidAt || new Date().toISOString() })]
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

    const message = `Payment confirmed for booking ${paymentRow.booking_ref} (₦${(paymentRow.amount_kobo / 100).toLocaleString()}).`;
    await db.query(
      `INSERT INTO notifications (user_id, lab_id, event, title, message, channel, status)
       VALUES ($1, $2, 'payment_received', 'Payment Verified', $3, 'in_app', 'sent')`,
      [paymentRow.patient_user_id, paymentRow.lab_id, message]
    );

    const notificationProvider = getNotificationProvider();
    await notificationProvider.send({
      recipient: {
        userId: paymentRow.patient_user_id,
        name: paymentRow.patient_name,
        email: paymentRow.patient_email,
        phone: paymentRow.patient_phone
      },
      event: 'payment_received',
      title: 'Payment Verified',
      message,
      channels: ['sms']
    });

    await recordAuditLog(db, {
      labId: paymentRow.lab_id,
      actorId: paymentRow.patient_user_id,
      actorRole: 'patient',
      action: 'PAYMENT_VERIFIED',
      entityType: 'payment',
      entityId: paymentRow.id,
      description: `Verified payment ${reference} via ${paymentProvider.name}`
    });

    return NextResponse.json({
      verified: true,
      reference,
      bookingReference: paymentRow.booking_ref,
      amountKobo: paymentRow.amount_kobo
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Verification failed' }, { status: 500 });
  }
}
