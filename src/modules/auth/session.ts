import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { DBClient, getDb } from '../../db/client';
import { ensureDemoBootstrapped } from '../../db/bootstrap';
import { createToken, hashToken, verifyToken } from './service';
import { AuthUser, LabMembershipSummary, LabSubRole, UserRole } from './types';

export const SESSION_COOKIE_NAME = 'lablinks_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export async function loadAuthUserById(db: DBClient, userId: string): Promise<AuthUser | null> {
  const userRes = await db.query<{
    id: string;
    email: string | null;
    phone: string | null;
    full_name: string;
    role: UserRole;
  }>(
    'SELECT id, email, phone, full_name, role FROM users WHERE id = $1',
    [userId]
  );

  const userRow = userRes.rows[0];
  if (!userRow) return null;

  const membershipsRes = await db.query<{
    lab_id: string;
    slug: string;
    name: string;
    sub_role: LabSubRole;
    license_number: string | null;
    verification_status: string;
  }>(
    `SELECT m.lab_id, l.slug, l.name, m.sub_role, m.license_number, l.verification_status
     FROM memberships m
     JOIN labs l ON l.id = m.lab_id
     WHERE m.user_id = $1 AND m.is_active = true
     ORDER BY m.created_at ASC`,
    [userId]
  );

  const memberships: LabMembershipSummary[] = membershipsRes.rows.map((r) => ({
    labId: r.lab_id,
    labSlug: r.slug,
    labName: r.name,
    subRole: r.sub_role,
    licenseNumber: r.license_number,
    verificationStatus: r.verification_status
  }));

  let patientId: string | null = null;
  if (userRow.role === 'patient') {
    const pRes = await db.query<{ id: string }>('SELECT id FROM patients WHERE user_id = $1', [userId]);
    patientId = pRes.rows[0]?.id ?? null;
  }

  return {
    id: userRow.id,
    email: userRow.email,
    phone: userRow.phone,
    fullName: userRow.full_name,
    role: userRow.role,
    labId: memberships[0]?.labId ?? null,
    subRole: memberships[0]?.subRole ?? null,
    licenseNumber: memberships[0]?.licenseNumber ?? null,
    patientId,
    memberships
  };
}

export async function createPersistedSession(
  db: DBClient,
  user: AuthUser,
  meta?: { ipAddress?: string; userAgent?: string }
): Promise<string> {
  const sessionId = crypto.randomUUID();
  const token = createToken(user, SESSION_TTL_SECONDS, sessionId);
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);

  await db.query(
    `INSERT INTO sessions (id, user_id, token_hash, active_lab_id, ip_address, user_agent, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      sessionId,
      user.id,
      tokenHash,
      user.labId ?? null,
      meta?.ipAddress ?? null,
      meta?.userAgent ?? null,
      expiresAt.toISOString()
    ]
  );

  return token;
}

export function attachSessionCookie(res: NextResponse, token: string): void {
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_TTL_SECONDS
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0
  });
}

export async function revokeSessionToken(db: DBClient, token: string): Promise<void> {
  const tokenHash = hashToken(token);
  await db.query(
    'UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP WHERE token_hash = $1 AND revoked_at IS NULL',
    [tokenHash]
  );
}

export async function getAuthenticatedUser(req?: NextRequest): Promise<AuthUser | null> {
  let rawToken: string | undefined;
  if (req) {
    rawToken = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    if (!rawToken) {
      const authHeader = req.headers.get('authorization');
      if (authHeader?.startsWith('Bearer ')) {
        rawToken = authHeader.slice(7).trim();
      }
    }
  } else {
    const cookieStore = cookies();
    rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  }

  if (!rawToken) return null;

  const payload = verifyToken(rawToken);
  if (!payload || !payload.userId) return null;

  const db = await getDb();
  await ensureDemoBootstrapped(db);

  // Verify token is backed by an active non-revoked session row
  const tokenHash = hashToken(rawToken);
  const sessRes = await db.query<{ id: string }>(
    `SELECT id FROM sessions
     WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP
     LIMIT 1`,
    [tokenHash]
  );

  if (sessRes.rows.length === 0) {
    return null;
  }

  return await loadAuthUserById(db, payload.userId);
}

export async function requireAuth(
  req: NextRequest,
  allowedRoles?: UserRole[]
): Promise<{ user: AuthUser | null; errorResponse: NextResponse | null }> {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    return {
      user: null,
      errorResponse: NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    };
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return {
      user: null,
      errorResponse: NextResponse.json({ error: 'Forbidden: insufficient role permissions' }, { status: 403 })
    };
  }

  return { user, errorResponse: null };
}
