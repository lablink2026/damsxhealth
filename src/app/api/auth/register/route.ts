import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '../../../../db/client';
import { ensureDemoBootstrapped } from '../../../../db/bootstrap';
import { hashPassword, normalizePhone } from '../../../../modules/auth/service';
import {
  attachSessionCookie,
  createPersistedSession,
  loadAuthUserById
} from '../../../../modules/auth/session';
import { checkRateLimit, getClientIp } from '../../../../modules/security/rate-limit';
import { recordAuditLog } from '../../../../modules/audit/logger';

const RegisterSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  email: z.string().trim().email('Valid email address is required'),
  phone: z.string().trim().min(7, 'Valid phone number is required').max(30),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date of birth must be YYYY-MM-DD'),
  sex: z.enum(['male', 'female', 'other']),
  state: z.string().trim().max(100).optional(),
  lga: z.string().trim().max(100).optional(),
  acceptedPrivacyTerms: z.literal(true, {
    errorMap: () => ({ message: 'Consent to health data processing and privacy terms is required' })
  })
});

export async function POST(req: NextRequest) {
  try {
    const json = await req.json().catch(() => null);
    const parsed = RegisterSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid registration data' },
        { status: 400 }
      );
    }

    const normalizedEmail = parsed.data.email.toLowerCase();
    const normalizedPhone = normalizePhone(parsed.data.phone);
    if (normalizedPhone.length < 10) {
      return NextResponse.json({ error: 'Invalid phone number format' }, { status: 400 });
    }

    const db = await getDb();
    await ensureDemoBootstrapped(db);

    const ip = getClientIp(req);
    const rateCheck = await checkRateLimit(db, `auth_register:${ip}`, 10, 600);
    if (!rateCheck.allowed) {
      return NextResponse.json({ error: 'Too many registration attempts. Please try again later.' }, { status: 429 });
    }

    const dupCheck = await db.query<{ id: string }>(
      'SELECT id FROM users WHERE LOWER(email) = $1 OR phone = $2 LIMIT 1',
      [normalizedEmail, normalizedPhone]
    );
    if (dupCheck.rows.length > 0) {
      return NextResponse.json(
        { error: 'An account with this email or phone number already exists.' },
        { status: 409 }
      );
    }

    const passwordHash = hashPassword(parsed.data.password);

    const newUserId = await db.withTransaction(async (tx) => {
      const uRes = await tx.query<{ id: string }>(
        `INSERT INTO users (email, phone, full_name, password_hash, role)
         VALUES ($1, $2, $3, $4, 'patient')
         RETURNING id`,
        [normalizedEmail, normalizedPhone, parsed.data.fullName, passwordHash]
      );
      const userId = uRes.rows[0].id;

      await tx.query(
        `INSERT INTO patients (user_id, date_of_birth, sex, state, lga)
         VALUES ($1, $2, $3, $4, $5)`,
        [userId, parsed.data.dateOfBirth, parsed.data.sex, parsed.data.state || null, parsed.data.lga || null]
      );

      await tx.query(
        `INSERT INTO consents (user_id, consent_type, granted, ip_address)
         VALUES ($1, 'ndpa_patient_data_processing', true, $2)`,
        [userId, ip]
      );

      return userId;
    });

    const authUser = await loadAuthUserById(db, newUserId);
    if (!authUser) {
      return NextResponse.json({ error: 'Registration succeeded but user load failed' }, { status: 500 });
    }

    const token = await createPersistedSession(db, authUser, {
      ipAddress: ip,
      userAgent: req.headers.get('user-agent') || undefined
    });

    await recordAuditLog(db, {
      actorId: authUser.id,
      actorRole: authUser.role,
      action: 'PATIENT_REGISTERED',
      entityType: 'user',
      entityId: authUser.id,
      description: 'New patient account registered with consent recorded',
      ipAddress: ip
    });

    const res = NextResponse.json({ user: authUser }, { status: 201 });
    attachSessionCookie(res, token);
    return res;
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Registration failed' }, { status: 500 });
  }
}
