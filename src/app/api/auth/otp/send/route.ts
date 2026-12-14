import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '../../../../../db/client';
import { ensureDemoBootstrapped } from '../../../../../db/bootstrap';
import { createOtpChallenge, normalizePhone } from '../../../../../modules/auth/service';
import { getNotificationProvider } from '../../../../../modules/notifications';
import { checkRateLimit, getClientIp } from '../../../../../modules/security/rate-limit';

const SendOtpSchema = z.object({
  phone: z.string().min(7, 'Valid phone number is required').max(30)
});

export async function POST(req: NextRequest) {
  try {
    const json = await req.json().catch(() => null);
    const parsed = SendOtpSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid phone number' },
        { status: 400 }
      );
    }

    const normalized = normalizePhone(parsed.data.phone);
    if (normalized.length < 10) {
      return NextResponse.json({ error: 'Invalid phone number format' }, { status: 400 });
    }

    const db = await getDb();
    await ensureDemoBootstrapped(db);

    const ip = getClientIp(req);
    const rateCheck = await checkRateLimit(db, `otp_send:${ip}:${normalized}`, 5, 600);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: `Too many code requests. Try again in ${rateCheck.retryAfterSeconds}s.` },
        { status: 429 }
      );
    }

    const { code, expiresAt } = await createOtpChallenge(db, normalized, 'sms', 300);

    const notificationProvider = getNotificationProvider();
    await notificationProvider.send({
      recipient: {
        name: 'DamsX User',
        phone: normalized
      },
      event: 'booking_confirmed',
      title: 'Verification Code',
      message: `Your DamsX sign-in verification code is ${code}. It expires in 5 minutes.`,
      channels: ['sms']
    });

    const isDevOrTest = process.env.NODE_ENV !== 'production';

    return NextResponse.json({
      sent: true,
      identifier: normalized,
      expiresAt: expiresAt.toISOString(),
      provider: notificationProvider.name,
      // Only expose code preview in non-production environments when using mock SMS
      ...(isDevOrTest && notificationProvider.name === 'console-mock' ? { devPreviewCode: code } : {})
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to send verification code' }, { status: 500 });
  }
}
