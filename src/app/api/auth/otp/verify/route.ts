import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '../../../../../db/client';
import { ensureDemoBootstrapped } from '../../../../../db/bootstrap';
import { normalizePhone, verifyOtpChallenge } from '../../../../../modules/auth/service';
import {
  attachSessionCookie,
  createPersistedSession,
  loadAuthUserById
} from '../../../../../modules/auth/session';
import { checkRateLimit, getClientIp } from '../../../../../modules/security/rate-limit';
import { recordAuditLog } from '../../../../../modules/audit/logger';

const VerifyOtpSchema = z.object({
  phone: z.string().min(7).max(30),
  code: z.string().trim().length(6, 'Verification code must be 6 digits'),
  fullName: z.string().trim().min(2).max(120).optional(),
  dateOfBirth: z.string().optional(),
  sex: z.enum(['male', 'female', 'other']).optional(),
  acceptedPrivacyTerms: z.boolean().optional()
});

export async function POST(req: NextRequest) {
  try {
    const json = await req.json().catch(() => null);
    const parsed = VerifyOtpSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid verification input' },
        { status: 400 }
      );
    }

    const normalized = normalizePhone(parsed.data.phone);
    const db = await getDb();
    await ensureDemoBootstrapped(db);

    const ip = getClientIp(req);
    const rateCheck = await checkRateLimit(db, `otp_verify:${ip}:${normalized}`, 10, 600);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: `Too many attempts. Please wait ${rateCheck.retryAfterSeconds}s.` },
        { status: 429 }
      );
    }

    const check = await verifyOtpChallenge(db, normalized, parsed.data.code);
    if (!check.valid) {
      return NextResponse.json({ error: check.reason || 'Invalid verification code' }, { status: 401 });
    }

    // Look up existing user by normalized phone
    const existingRes = await db.query<{ id: string }>(
      'SELECT id FROM users WHERE phone = $1 LIMIT 1',
      [normalized]
    );

    let userId = existingRes.rows[0]?.id;

    if (!userId) {
      if (!parsed.data.fullName) {
        return NextResponse.json(
          {
            error: 'No account found for this phone number. Please complete registration first.',
            requiresRegistration: true
          },
          { status: 404 }
        );
      }

      const dob = parsed.data.dateOfBirth || '1990-01-01';
      const sex = parsed.data.sex || 'other';

      userId = await db.withTransaction(async (tx) => {
        const uRes = await tx.query<{ id: string }>(
          `INSERT INTO users (phone, full_name, role)
           VALUES ($1, $2, 'patient')
           RETURNING id`,
          [normalized, parsed.data.fullName]
        );
        const createdUserId = uRes.rows[0].id;

        await tx.query(
          `INSERT INTO patients (user_id, date_of_birth, sex)
           VALUES ($1, $2, $3)`,
          [createdUserId, dob, sex]
        );

        await tx.query(
          `INSERT INTO consents (user_id, consent_type, granted, ip_address)
           VALUES ($1, 'ndpa_patient_data_processing', $2, $3)`,
          [createdUserId, Boolean(parsed.data.acceptedPrivacyTerms ?? true), ip]
        );

        return createdUserId;
      });
    }

    const authUser = await loadAuthUserById(db, userId);
    if (!authUser) {
      return NextResponse.json({ error: 'Unable to load user profile' }, { status: 500 });
    }

    const token = await createPersistedSession(db, authUser, {
      ipAddress: ip,
      userAgent: req.headers.get('user-agent') || undefined
    });

    await recordAuditLog(db, {
      actorId: authUser.id,
      actorRole: authUser.role,
      labId: authUser.labId,
      action: 'AUTH_OTP_LOGIN',
      entityType: 'user',
      entityId: authUser.id,
      description: `User signed in via OTP verification (${normalized})`,
      ipAddress: ip
    });

    const res = NextResponse.json({ user: authUser });
    attachSessionCookie(res, token);
    return res;
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Verification failed' }, { status: 500 });
  }
}
