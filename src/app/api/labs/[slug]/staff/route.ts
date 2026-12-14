import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import crypto from 'crypto';
import { withTenantContext } from '@/db/rls';
import { resolveTenantAccess } from '@/modules/tenancy/service';
import { ASSIGNABLE_LAB_ROLES, LAB_ROLE_MATRIX } from '@/modules/auth/rbac';
import { hashToken } from '@/modules/auth/service';
import { getNotificationProvider } from '@/modules/notifications';
import { recordAuditLog } from '@/modules/audit/logger';
import { getClientIp } from '@/modules/security/rate-limit';
import { LabSubRole } from '@/modules/auth/types';

export async function GET(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:staff.read');
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, isPlatformAdmin } = access;

  const staffRes = await db.query<{
    membership_id: string;
    user_id: string;
    full_name: string;
    email: string | null;
    phone: string | null;
    sub_role: LabSubRole;
    license_number: string | null;
    is_active: boolean;
    can_validate_results: boolean;
    can_release_results: boolean;
    created_at: string;
  }>(
    `SELECT m.id AS membership_id, u.id AS user_id, u.full_name, u.email, u.phone,
            m.sub_role, m.license_number, m.is_active,
            COALESCE(m.can_validate_results, false) AS can_validate_results,
            COALESCE(m.can_release_results, false) AS can_release_results,
            m.created_at
     FROM memberships m
     JOIN users u ON u.id = m.user_id
     WHERE m.lab_id = $1
     ORDER BY m.is_active DESC, m.created_at ASC`,
    [lab.id]
  );

  const invitesRows = await withTenantContext(
    db,
    isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
    async (scopedDb) => {
      const res = await scopedDb.query<{
        id: string;
        email: string;
        full_name: string;
        sub_role: LabSubRole;
        license_number: string | null;
        status: string;
        expires_at: string;
        created_at: string;
      }>(
        `SELECT id, email, full_name, sub_role, license_number, status, expires_at, created_at
         FROM lab_invitations
         WHERE lab_id = $1
         ORDER BY created_at DESC
         LIMIT 50`,
        [lab.id]
      );
      return res.rows;
    }
  );

  return NextResponse.json({
    staff: staffRes.rows.map((s) => ({
      membershipId: s.membership_id,
      userId: s.user_id,
      fullName: s.full_name,
      email: s.email,
      phone: s.phone,
      subRole: s.sub_role,
      roleLabel: LAB_ROLE_MATRIX[s.sub_role]?.label || s.sub_role,
      licenseNumber: s.license_number,
      isActive: s.is_active,
      canValidateResults: s.can_validate_results,
      canReleaseResults: s.can_release_results,
      createdAt: s.created_at
    })),
    invitations: invitesRows.map((inv) => ({
      id: inv.id,
      email: inv.email,
      fullName: inv.full_name,
      subRole: inv.sub_role,
      roleLabel: LAB_ROLE_MATRIX[inv.sub_role]?.label || inv.sub_role,
      licenseNumber: inv.license_number,
      status: inv.status,
      expiresAt: inv.expires_at,
      createdAt: inv.created_at
    })),
    rolesCatalog: ASSIGNABLE_LAB_ROLES
  });
}

const InviteStaffSchema = z.object({
  email: z.string().trim().email('Valid work email is required'),
  fullName: z.string().trim().min(2, 'Full name is required').max(150),
  subRole: z.enum([
    'lab_owner',
    'lab_admin',
    'lab_manager',
    'scientist',
    'phlebotomist',
    'receptionist',
    'finance_officer',
    'qa_officer',
    'approver'
  ]),
  licenseNumber: z.string().trim().max(100).optional()
});

export async function POST(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:staff.manage');
  if (access.errorResponse) return access.errorResponse;

  try {
    const json = await req.json().catch(() => null);
    const parsed = InviteStaffSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid invitation input' },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const { db, lab, user, membership, isPlatformAdmin } = access;

    // Only lab_owner or platform_admin can grant lab_owner role
    if (d.subRole === 'lab_owner' && !isPlatformAdmin && membership?.subRole !== 'lab_owner') {
      return NextResponse.json(
        { error: 'Only a Laboratory Owner can invite another Laboratory Owner.' },
        { status: 403 }
      );
    }

    const normalizedEmail = d.email.toLowerCase();

    // Reject duplicate active membership in same lab
    const existingMember = await db.query<{ id: string }>(
      `SELECT m.id
       FROM memberships m
       JOIN users u ON u.id = m.user_id
       WHERE m.lab_id = $1 AND LOWER(u.email) = $2 AND m.is_active = true
       LIMIT 1`,
      [lab.id, normalizedEmail]
    );
    if (existingMember.rows.length > 0) {
      return NextResponse.json({ error: 'This user is already an active member of this laboratory.' }, { status: 409 });
    }

    const rawToken = 'inv_' + crypto.randomBytes(24).toString('base64url');
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const createdInvite = await withTenantContext(
      db,
      isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
      async (scopedDb) => {
        // Expire any previous pending invite for same email & lab
        await scopedDb.query(
          `UPDATE lab_invitations
           SET status = 'revoked'
           WHERE lab_id = $1 AND LOWER(email) = $2 AND status = 'pending'`,
          [lab.id, normalizedEmail]
        );

        const res = await scopedDb.query<{ id: string }>(
          `INSERT INTO lab_invitations (lab_id, email, full_name, sub_role, license_number, token_hash, invited_by, expires_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING id`,
          [lab.id, normalizedEmail, d.fullName, d.subRole, d.licenseNumber || null, tokenHash, user.id, expiresAt.toISOString()]
        );
        return res.rows[0];
      }
    );

    const inviteUrl = `${req.nextUrl.origin}/lab/invite/${rawToken}`;
    await getNotificationProvider().send({
      recipient: { name: d.fullName, email: normalizedEmail },
      event: 'booking_confirmed',
      title: `Invitation to join ${lab.name} on DamsX`,
      message: `${user.fullName} invited you as ${LAB_ROLE_MATRIX[d.subRole].label} at ${lab.name}. Accept here: ${inviteUrl}`,
      channels: ['email']
    });

    await recordAuditLog(db, {
      labId: lab.id,
      actorId: user.id,
      actorRole: membership?.subRole || user.role,
      action: 'STAFF_INVITED',
      entityType: 'lab_invitation',
      entityId: createdInvite.id,
      description: `Invited ${normalizedEmail} as ${d.subRole}`,
      ipAddress: getClientIp(req)
    });

    return NextResponse.json(
      {
        invitation: {
          id: createdInvite.id,
          email: normalizedEmail,
          fullName: d.fullName,
          subRole: d.subRole,
          status: 'pending',
          expiresAt: expiresAt.toISOString()
        },
        // Include direct invite link in non-production for easy sandbox testing
        ...(process.env.NODE_ENV !== 'production' ? { devInviteUrl: `/lab/invite/${rawToken}` } : {})
      },
      { status: 201 }
    );
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to send staff invitation' }, { status: 500 });
  }
}

const UpdateStaffSchema = z.object({
  action: z.enum(['update_member', 'revoke_invitation']),
  membershipId: z.string().uuid().optional(),
  invitationId: z.string().uuid().optional(),
  subRole: z
    .enum([
      'lab_owner',
      'lab_admin',
      'lab_manager',
      'scientist',
      'phlebotomist',
      'receptionist',
      'finance_officer',
      'qa_officer',
      'approver'
    ])
    .optional(),
  licenseNumber: z.string().trim().max(100).optional().nullable(),
  isActive: z.boolean().optional(),
  canValidateResults: z.boolean().optional(),
  canReleaseResults: z.boolean().optional()
});

export async function PATCH(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:staff.manage');
  if (access.errorResponse) return access.errorResponse;

  try {
    const json = await req.json().catch(() => null);
    const parsed = UpdateStaffSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid staff update payload' }, { status: 400 });
    }

    const d = parsed.data;
    const { db, lab, user, membership, isPlatformAdmin } = access;

    if (d.action === 'revoke_invitation' && d.invitationId) {
      await withTenantContext(
        db,
        isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
        async (scopedDb) => {
          await scopedDb.query(
            `UPDATE lab_invitations SET status = 'revoked' WHERE id = $1 AND lab_id = $2`,
            [d.invitationId, lab.id]
          );
        }
      );

      await recordAuditLog(db, {
        labId: lab.id,
        actorId: user.id,
        actorRole: membership?.subRole || user.role,
        action: 'STAFF_INVITE_REVOKED',
        entityType: 'lab_invitation',
        entityId: d.invitationId,
        description: `Revoked pending staff invitation ${d.invitationId}`,
        ipAddress: getClientIp(req)
      });

      return NextResponse.json({ revoked: true });
    }

    if (!d.membershipId) {
      return NextResponse.json({ error: 'membershipId is required' }, { status: 400 });
    }

    const targetRes = await db.query<{
      id: string;
      user_id: string;
      sub_role: LabSubRole;
      is_active: boolean;
    }>(
      'SELECT id, user_id, sub_role, is_active FROM memberships WHERE id = $1 AND lab_id = $2 LIMIT 1',
      [d.membershipId, lab.id]
    );

    const target = targetRes.rows[0];
    if (!target) {
      return NextResponse.json({ error: 'Staff membership not found in this laboratory' }, { status: 404 });
    }

    if (
      (d.subRole === 'lab_owner' || target.sub_role === 'lab_owner') &&
      !isPlatformAdmin &&
      membership?.subRole !== 'lab_owner'
    ) {
      return NextResponse.json(
        { error: 'Only a Laboratory Owner can modify or assign Laboratory Owner privileges.' },
        { status: 403 }
      );
    }

    // Protect last active lab_owner from deactivation or downgrade
    const isRemovingOwner =
      target.sub_role === 'lab_owner' &&
      target.is_active &&
      ((d.subRole && d.subRole !== 'lab_owner') || d.isActive === false);

    if (isRemovingOwner) {
      const ownerCountRes = await db.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM memberships WHERE lab_id = $1 AND sub_role = 'lab_owner' AND is_active = true`,
        [lab.id]
      );
      if ((ownerCountRes.rows[0]?.cnt ?? 0) <= 1) {
        return NextResponse.json(
          { error: 'Cannot deactivate or downgrade the sole active Laboratory Owner.' },
          { status: 400 }
        );
      }
    }

    await db.query(
      `UPDATE memberships
       SET sub_role = COALESCE($3, sub_role),
           license_number = CASE WHEN $4::text IS NOT NULL THEN $4 ELSE license_number END,
           is_active = COALESCE($5, is_active),
           can_validate_results = COALESCE($6, can_validate_results),
           can_release_results = COALESCE($7, can_release_results),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND lab_id = $2`,
      [
        target.id,
        lab.id,
        d.subRole ?? null,
        d.licenseNumber !== undefined ? d.licenseNumber : null,
        d.isActive ?? null,
        d.canValidateResults ?? null,
        d.canReleaseResults ?? null
      ]
    );

    await recordAuditLog(db, {
      labId: lab.id,
      actorId: user.id,
      actorRole: membership?.subRole || user.role,
      action: 'STAFF_ROLE_UPDATED',
      entityType: 'membership',
      entityId: target.id,
      description: `Updated staff membership ${target.id} (role=${d.subRole || target.sub_role}, active=${d.isActive ?? target.is_active})`,
      ipAddress: getClientIp(req)
    });

    return NextResponse.json({ updated: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to update staff member' }, { status: 500 });
  }
}
