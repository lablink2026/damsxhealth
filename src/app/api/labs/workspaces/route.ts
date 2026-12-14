import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db/client';
import { ensureDemoBootstrapped } from '@/db/bootstrap';
import { requireAuth } from '@/modules/auth/session';
import { getPermissionsForRole, LAB_ROLE_MATRIX } from '@/modules/auth/rbac';
import { LabSubRole } from '@/modules/auth/types';

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req, ['lab_admin', 'lab_staff', 'platform_admin']);
    if (auth.errorResponse || !auth.user) return auth.errorResponse!;

    const db = await getDb();
    await ensureDemoBootstrapped(db);

    if (auth.user.role === 'platform_admin') {
      const labsRes = await db.query<{
        id: string;
        name: string;
        slug: string;
        verification_status: string;
        mlscn_number: string;
        state: string;
        lga: string;
      }>(
        `SELECT id, name, slug, verification_status, mlscn_number, state, lga
         FROM labs
         ORDER BY created_at ASC`
      );

      return NextResponse.json({
        workspaces: labsRes.rows.map((l) => ({
          labId: l.id,
          slug: l.slug,
          name: l.name,
          verificationStatus: l.verification_status,
          mlscnNumber: l.mlscn_number,
          location: `${l.lga}, ${l.state}`,
          subRole: 'lab_owner',
          roleLabel: 'Platform Admin Override',
          permissions: getPermissionsForRole('lab_owner')
        }))
      });
    }

    const memRes = await db.query<{
      lab_id: string;
      slug: string;
      name: string;
      verification_status: string;
      mlscn_number: string;
      state: string;
      lga: string;
      sub_role: LabSubRole;
      can_validate_results: boolean;
      can_release_results: boolean;
    }>(
      `SELECT l.id AS lab_id, l.slug, l.name, l.verification_status, l.mlscn_number,
              l.state, l.lga, m.sub_role,
              COALESCE(m.can_validate_results, false) AS can_validate_results,
              COALESCE(m.can_release_results, false) AS can_release_results
       FROM memberships m
       JOIN labs l ON l.id = m.lab_id
       WHERE m.user_id = $1 AND m.is_active = true
       ORDER BY m.created_at ASC`,
      [auth.user.id]
    );

    return NextResponse.json({
      workspaces: memRes.rows.map((w) => ({
        labId: w.lab_id,
        slug: w.slug,
        name: w.name,
        verificationStatus: w.verification_status,
        mlscnNumber: w.mlscn_number,
        location: `${w.lga}, ${w.state}`,
        subRole: w.sub_role,
        roleLabel: LAB_ROLE_MATRIX[w.sub_role]?.label || w.sub_role,
        permissions: getPermissionsForRole(w.sub_role, {
          canValidateResults: w.can_validate_results,
          canReleaseResults: w.can_release_results
        })
      }))
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to load lab workspaces' }, { status: 500 });
  }
}
