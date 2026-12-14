import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '../../../../db/client';
import { ensureDemoBootstrapped } from '../../../../db/bootstrap';
import { normalizePhone, verifyPassword } from '../../../../modules/auth/service';
import {
  attachSessionCookie,
  createPersistedSession,
  loadAuthUserById
} from '../../../../modules/auth/session';
import { checkRateLimit, getClientIp } from '../../../../modules/security/rate-limit';
import { recordAuditLog } from '../../../../modules/audit/logger';

const LoginSchema = z.object({
  identifier: z.string().trim().min(3, 'Email or phone is required').max(150),
  password: z.string().min(1, 'Password is required').max(128)
});

export async function POST(req: NextRequest) {
  try {
    const json = await req.json().catch(() => null);
    const parsed = LoginSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid credentials' },
        { status: 400 }
      );
    }

    const db = await getDb();
    await ensureDemoBootstrapped(db);

    const ip = getClientIp(req);
    const rateCheck = await checkRateLimit(db, `auth_login:${ip}`, 15, 300);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: `Too many login attempts. Try again in ${rateCheck.retryAfterSeconds}s.` },
        { status: 429 }
      );
    }

    const rawId = parsed.data.identifier.trim();
    const isEmail = rawId.includes('@');
    const normalizedEmail = isEmail ? rawId.toLowerCase() : null;
    const normalizedPhone = !isEmail ? normalizePhone(rawId) : null;

    const userRes = await db.query<{ id: string; password_hash: string | null }>(
      isEmail
        ? 'SELECT id, password_hash FROM users WHERE LOWER(email) = $1 LIMIT 1'
        : 'SELECT id, password_hash FROM users WHERE phone = $1 LIMIT 1',
      [isEmail ? normalizedEmail : normalizedPhone]
    );

    const userRow = userRes.rows[0];
    if (!userRow || !userRow.password_hash || !verifyPassword(parsed.data.password, userRow.password_hash)) {
      return NextResponse.json({ error: 'Invalid email/phone or password' }, { status: 401 });
    }

    const authUser = await loadAuthUserById(db, userRow.id);
    if (!authUser) {
      return NextResponse.json({ error: 'Account unavailable' }, { status: 401 });
    }

    const token = await createPersistedSession(db, authUser, {
      ipAddress: ip,
      userAgent: req.headers.get('user-agent') || undefined
    });

    await recordAuditLog(db, {
      actorId: authUser.id,
      actorRole: authUser.role,
      labId: authUser.labId,
      action: 'AUTH_PASSWORD_LOGIN',
      entityType: 'user',
      entityId: authUser.id,
      description: `Authenticated sign-in for role ${authUser.role}`,
      ipAddress: ip
    });

    const res = NextResponse.json({ user: authUser });
    attachSessionCookie(res, token);
    return res;
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Sign-in failed' }, { status: 500 });
  }
}
