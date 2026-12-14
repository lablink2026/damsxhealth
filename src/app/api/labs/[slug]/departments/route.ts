import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withTenantContext } from '@/db/rls';
import { resolveTenantAccess } from '@/modules/tenancy/service';
import { recordAuditLog } from '@/modules/audit/logger';
import { getClientIp } from '@/modules/security/rate-limit';

export async function GET(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:catalog.read');
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, isPlatformAdmin } = access;

  const rows = await withTenantContext(
    db,
    isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
    async (scopedDb) => {
      const res = await scopedDb.query<{
        id: string;
        code: string;
        name: string;
        description: string | null;
        is_active: boolean;
        test_count: number;
      }>(
        `SELECT d.id, d.code, d.name, d.description, d.is_active, COUNT(t.id)::int AS test_count
         FROM departments d
         LEFT JOIN tests t ON t.department_id = d.id AND t.is_active = true
         WHERE d.lab_id = $1
         GROUP BY d.id
         ORDER BY d.name ASC`,
        [lab.id]
      );
      return res.rows;
    }
  );

  return NextResponse.json({
    departments: rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description,
      isActive: r.is_active,
      testCount: r.test_count
    }))
  });
}

const CreateDepartmentSchema = z.object({
  code: z.string().trim().min(2).max(30).transform((v) => v.toUpperCase().replace(/[^A-Z0-9_]/g, '')),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(400).optional()
});

export async function POST(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:catalog.manage');
  if (access.errorResponse) return access.errorResponse;

  try {
    const json = await req.json().catch(() => null);
    const parsed = CreateDepartmentSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid department details' },
        { status: 400 }
      );
    }

    const { db, lab, user, isPlatformAdmin } = access;
    const { code, name, description } = parsed.data;

    const dept = await withTenantContext(
      db,
      isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
      async (scopedDb) => {
        const res = await scopedDb.query<{ id: string; code: string; name: string; description: string | null; is_active: boolean }>(
          `INSERT INTO departments (lab_id, code, name, description, is_active)
           VALUES ($1, $2, $3, $4, true)
           RETURNING id, code, name, description, is_active`,
          [lab.id, code, name, description || null]
        );
        return res.rows[0];
      }
    );

    await recordAuditLog(db, {
      labId: lab.id,
      actorId: user.id,
      actorRole: access.membership?.subRole || user.role,
      action: 'DEPARTMENT_CREATED',
      entityType: 'department',
      entityId: dept.id,
      description: `Created department ${dept.name} (${dept.code})`,
      ipAddress: getClientIp(req)
    });

    return NextResponse.json(
      {
        department: {
          id: dept.id,
          code: dept.code,
          name: dept.name,
          description: dept.description,
          isActive: dept.is_active,
          testCount: 0
        }
      },
      { status: 201 }
    );
  } catch (err: any) {
    const isDup = String(err.message || '').toLowerCase().includes('unique');
    return NextResponse.json(
      { error: isDup ? 'A department with this code already exists' : err.message || 'Unable to create department' },
      { status: isDup ? 409 : 400 }
    );
  }
}

const UpdateDepartmentSchema = z.object({
  departmentId: z.string().uuid(),
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(400).optional(),
  isActive: z.boolean().optional()
});

export async function PATCH(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:catalog.manage');
  if (access.errorResponse) return access.errorResponse;

  try {
    const json = await req.json().catch(() => null);
    const parsed = UpdateDepartmentSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid department update payload' }, { status: 400 });
    }

    const { db, lab, user, isPlatformAdmin } = access;
    const d = parsed.data;

    const updated = await withTenantContext(
      db,
      isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
      async (scopedDb) => {
        const res = await scopedDb.query<{ id: string; code: string; name: string; description: string | null; is_active: boolean }>(
          `UPDATE departments
           SET name = COALESCE($3, name),
               description = COALESCE($4, description),
               is_active = COALESCE($5, is_active),
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1 AND lab_id = $2
           RETURNING id, code, name, description, is_active`,
          [d.departmentId, lab.id, d.name ?? null, d.description ?? null, d.isActive ?? null]
        );
        return res.rows[0];
      }
    );

    if (!updated) {
      return NextResponse.json({ error: 'Department not found' }, { status: 404 });
    }

    await recordAuditLog(db, {
      labId: lab.id,
      actorId: user.id,
      actorRole: access.membership?.subRole || user.role,
      action: 'DEPARTMENT_UPDATED',
      entityType: 'department',
      entityId: updated.id,
      description: `Updated department ${updated.name}`,
      ipAddress: getClientIp(req)
    });

    return NextResponse.json({ department: updated });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to update department' }, { status: 500 });
  }
}
