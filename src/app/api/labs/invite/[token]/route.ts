import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { ensureDemoBootstrapped } from '@/db/bootstrap';
import { withTenantContext } from '@/db/rls';
import { hashPassword, hashToken, normalizePhone, verifyPassword } from '@/modules/auth/service';
import { attachSessionCookie, createPersistedSession, getAuthenticatedUser, loadAuthUserById } from '@/modules/auth/session';
import { LAB_ROLE_MATRIX } from '@/modules/auth/rbac';
import { recordAuditLog } from '@/modules/audit/logger';
import { getClientIp } from '@/modules/security/rate-limit';
import { LabSubRole } from '@/modules/auth/types';

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return email;
  const shown = local.slice(0, 2);
  return `${shown}***@${domain}`;
}

export async function GET(
  _req: NextRequest,
  context: { params: { token: string } }
) {
  try {
    const rawToken = decodeURIComponent(context.params.token || '').trim();
    if (!rawToken) {
      return NextResponse.json({ error: 'Invitation token is required' }, { status: 400 });
    }

    const db = await getDb();
    await ensureDemoBootstrapped(db);
    const tokenHash = hashToken(rawToken);

    const invite = await withTenantContext(db, { isPlatformAdmin: true }, async (adminDb) => {
      const res = await adminDb.query<{
        id: string;
        lab_id: string;
        lab_name: string;
        lab_slug: string;
        email: string;
        full_name: string;
        sub_role: LabSubRole;
        license_number: string | null;
        status: string;
        expires_at: string;
      }>(
        `SELECT i.id, i.lab_id, l.name AS lab_name, l.slug AS lab_slug,
                i.email, i.full_name, i.sub_role, i.license_number, i.status, i.expires_at
         FROM lab_invitations i
         JOIN labs l ON l.id = i.lab_id
         WHERE i.token_hash = $1
         LIMIT 1`,
        [tokenHash]
      );
      return res.rows[0];
    });

    if (!invite) {
      return NextResponse.json({ error: 'Invitation not found' }, { status: 404 });
    }

    if (invite.status !== 'pending' || new Date(invite.expires_at).getTime() < Date.now()) {
      return NextResponse.json(
        { error: 'This invitation has expired or is no longer valid.', status: invite.status },
        { status: 410 }
      );
    }

    const existingUser = await db.query<{ id: string }>(
      'SELECT id FROM users WHERE LOWER(email) = $1 LIMIT 1',
      [invite.email.toLowerCase()]
    );

    return NextResponse.json({
      invitation: {
        labName: invite.lab_name,
        labSlug: invite.lab_slug,
        maskedEmail: maskEmail(invite.email),
        fullName: invite.full_name,
        subRole: invite.sub_role,
        roleLabel: LAB_ROLE_MATRIX[invite.sub_role]?.label || invite.sub_role,
        licenseNumber: invite.license_number,
        expiresAt: invite.expires_at,
        existingAccount: existingUser.rows.length > 0
      }
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to load invitation' }, { status: 500 });
  }
}

const AcceptInviteSchema = z.object({
  password: z.string().min(8, 'Password must be at least 8 characters').max(128).optional(),
  phone: z.string().trim().max(30).optional()
});

export async function POST(
  req: NextRequest,
  context: { params: { token: string } }
) {
  try {
    const rawToken = decodeURIComponent(context.params.token || '').trim();
    const json = await req.json().catch(() => ({}));
    const parsed = AcceptInviteSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid acceptance input' },
        { status: 400 }
      );
    }

    const db = await getDb();
    await ensureDemoBootstrapped(db);
    const tokenHash = hashToken(rawToken);
    const currentUser = await getAuthenticatedUser(req);

    const invite = await withTenantContext(db, { isPlatformAdmin: true }, async (adminDb) => {
      const res = await adminDb.query<{
        id: string;
        lab_id: string;
        lab_slug: string;
        lab_name: string;
        email: string;
        full_name: string;
        sub_role: LabSubRole;
        license_number: string | null;
        invited_by: string | null;
        status: string;
        expires_at: string;
      }>(
        `SELECT i.id, i.lab_id, l.slug AS lab_slug, l.name AS lab_name,
                i.email, i.full_name, i.sub_role, i.license_number, i.invited_by, i.status, i.expires_at
         FROM lab_invitations i
         JOIN labs l ON l.id = i.lab_id
         WHERE i.token_hash = $1
         LIMIT 1`,
        [tokenHash]
      );
      return res.rows[0];
    });

    if (!invite || invite.status !== 'pending' || new Date(invite.expires_at).getTime() < Date.now()) {
      return NextResponse.json({ error: 'Invitation is invalid or expired' }, { status: 410 });
    }

    const email = invite.email.toLowerCase();
    const existingRes = await db.query<{ id: string; password_hash: string | null; role: string }>(
      'SELECT id, password_hash, role FROM users WHERE LOWER(email) = $1 LIMIT 1',
      [email]
    );

    let userId: string;

    if (existingRes.rows[0]) {
      const existing = existingRes.rows[0];
      const matchesLoggedSession = currentUser?.id === existing.id;
      const matchesPassword =
        parsed.data.password && existing.password_hash
          ? verifyPassword(parsed.data.password, existing.password_hash)
          : false;

      if (!matchesLoggedSession && !matchesPassword) {
        return NextResponse.json(
          { error: 'An account already exists for this email. Enter your existing account password to join this laboratory.' },
          { status: 401 }
        );
      }
      userId = existing.id;
    } else {
      if (!parsed.data.password) {
        return NextResponse.json(
          { error: 'Please create a password (min 8 characters) to activate your staff account.' },
          { status: 400 }
        );
      }

      const normPhone = parsed.data.phone ? normalizePhone(parsed.data.phone) : null;
      const userRole = invite.sub_role === 'lab_owner' || invite.sub_role === 'lab_admin' ? 'lab_admin' : 'lab_staff';

      const createdRes = await db.query<{ id: string }>(
        `INSERT INTO users (email, phone, full_name, password_hash, role)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [email, normPhone || null, invite.full_name, hashPassword(parsed.data.password), userRole]
      );
      userId = createdRes.rows[0].id;
    }

    const canVal = ['lab_owner', 'lab_manager', 'qa_officer', 'approver'].includes(invite.sub_role);
    const canRel = canVal;

    await withTenantContext(db, { isPlatformAdmin: true }, async (adminDb) => {
      await adminDb.query(
        `INSERT INTO memberships (user_id, lab_id, sub_role, license_number, is_active, can_validate_results, can_release_results, invited_by)
         VALUES ($1, $2, $3, $4, true, $5, $6, $7)
         ON CONFLICT (user_id, lab_id) DO UPDATE SET
           sub_role = EXCLUDED.sub_role,
           is_active = true,
           license_number = COALESCE(EXCLUDED.license_number, memberships.license_number),
           can_validate_results = EXCLUDED.can_validate_results,
           can_release_results = EXCLUDED.can_release_results,
           updated_at = CURRENT_TIMESTAMP`,
        [userId, invite.lab_id, invite.sub_role, invite.license_number, canVal, canRel, invite.invited_by]
      );

      await adminDb.query(
        `UPDATE lab_invitations
         SET status = 'accepted', accepted_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [invite.id]
      );
    });

    const authUser = await loadAuthUserById(db, userId);
    if (!authUser) {
      return NextResponse.json({ error: 'Unable to load staff profile' }, { status: 500 });
    }

    const ip = getClientIp(req);
    const sessionToken = await createPersistedSession(db, authUser, {
      ipAddress: ip,
      userAgent: req.headers.get('user-agent') || undefined
    });

    await recordAuditLog(db, {
      labId: invite.lab_id,
      actorId: userId,
      actorRole: invite.sub_role,
      action: 'STAFF_INVITE_ACCEPTED',
      entityType: 'membership',
      entityId: invite.id,
      description: `${invite.full_name} accepted invitation as ${invite.sub_role}`,
      ipAddress: ip
    });

    const res = NextResponse.json({
      accepted: true,
      labSlug: invite.lab_slug,
      labName: invite.lab_name,
      user: authUser
    });
    attachSessionCookie(res, sessionToken);
    return res;
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to accept invitation' }, { status: 500 });
  }
}
