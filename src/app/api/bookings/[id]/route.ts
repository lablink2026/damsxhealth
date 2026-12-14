import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '../../../../db/client';
import { withTenantContext } from '../../../../db/rls';
import { requireAuth } from '../../../../modules/auth/session';
import { recordAuditLog } from '../../../../modules/audit/logger';

const UpdateBookingSchema = z.object({
  action: z.enum(['cancel', 'reschedule']),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  scheduledSlot: z.string().trim().min(3).max(50).optional()
});

export async function PATCH(
  req: NextRequest,
  context: { params: { id: string } }
) {
  try {
    const auth = await requireAuth(req, ['patient', 'platform_admin']);
    if (auth.errorResponse || !auth.user) return auth.errorResponse!;

    const json = await req.json().catch(() => null);
    const parsed = UpdateBookingSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid booking update payload' }, { status: 400 });
    }

    const db = await getDb();
    const lookupRes = await withTenantContext(db, { isPlatformAdmin: true }, async (adminDb) => {
      return adminDb.query<{
        id: string;
        lab_id: string;
        patient_id: string;
        status: string;
        reference: string;
      }>(
        'SELECT id, lab_id, patient_id, status, reference FROM bookings WHERE id = $1 LIMIT 1',
        [context.params.id]
      );
    });

    const booking = lookupRes.rows[0];
    if (!booking) {
      return NextResponse.json({ error: 'Booking not found' }, { status: 404 });
    }

    if (auth.user.role === 'patient' && booking.patient_id !== auth.user.patientId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    if (['sample_collected', 'processing', 'results_ready', 'cancelled'].includes(booking.status)) {
      return NextResponse.json(
        { error: `Cannot modify booking in status "${booking.status}"` },
        { status: 400 }
      );
    }

    await withTenantContext(db, { labId: booking.lab_id }, async (scopedDb) => {
      if (parsed.data.action === 'cancel') {
        await scopedDb.query(
          `UPDATE bookings SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
          [booking.id]
        );
      } else if (parsed.data.scheduledDate && parsed.data.scheduledSlot) {
        await scopedDb.query(
          `UPDATE bookings
           SET scheduled_date = $2, scheduled_slot = $3, updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [booking.id, parsed.data.scheduledDate, parsed.data.scheduledSlot]
        );
      }
    });

    await recordAuditLog(db, {
      labId: booking.lab_id,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      action: parsed.data.action === 'cancel' ? 'BOOKING_CANCELLED' : 'BOOKING_RESCHEDULED',
      entityType: 'booking',
      entityId: booking.id,
      description: `Booking ${booking.reference} updated (${parsed.data.action})`
    });

    return NextResponse.json({ updated: true, status: parsed.data.action === 'cancel' ? 'cancelled' : booking.status });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to update booking' }, { status: 500 });
  }
}
