import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { ensureDemoBootstrapped } from '@/db/bootstrap';
import { requireAuth } from '@/modules/auth/session';
import { recordAuditLog } from '@/modules/audit/logger';
import { getClientIp } from '@/modules/security/rate-limit';

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ['platform_admin']);
  if (auth.errorResponse || !auth.user) return auth.errorResponse!;

  try {
    const db = await getDb();
    await ensureDemoBootstrapped(db);

    const res = await db.query<{
      id: string;
      code: string;
      name: string;
      description: string | null;
      display_order: number;
      is_active: boolean;
    }>(
      `SELECT id, code, name, description, display_order, is_active
       FROM platform_test_categories
       ORDER BY display_order ASC, name ASC`
    );

    return NextResponse.json({
      categories: res.rows.map((c) => ({
        id: c.id,
        code: c.code,
        name: c.name,
        description: c.description,
        displayOrder: c.display_order,
        isActive: c.is_active
      }))
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to load platform categories' }, { status: 500 });
  }
}

const CreateCategorySchema = z.object({
  code: z.string().trim().min(2).max(40).transform((v) => v.toUpperCase().replace(/[^A-Z0-9_-]/g, '')),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(400).optional(),
  displayOrder: z.number().int().min(0).max(999).default(10)
});

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req, ['platform_admin']);
  if (auth.errorResponse || !auth.user) return auth.errorResponse!;

  try {
    const json = await req.json().catch(() => null);
    const parsed = CreateCategorySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid category details' },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const db = await getDb();
    await ensureDemoBootstrapped(db);

    const ins = await db.query<{ id: string; code: string; name: string; is_active: boolean }>(
      `INSERT INTO platform_test_categories (code, name, description, display_order, is_active)
       VALUES ($1, $2, $3, $4, true)
       RETURNING id, code, name, is_active`,
      [d.code, d.name, d.description || null, d.displayOrder]
    );

    await recordAuditLog(db, {
      actorId: auth.user.id,
      actorRole: auth.user.role,
      action: 'ADMIN_CATEGORY_CREATED',
      entityType: 'platform_test_category',
      entityId: ins.rows[0].id,
      description: `Added platform test category ${ins.rows[0].name} (${ins.rows[0].code})`,
      ipAddress: getClientIp(req)
    });

    return NextResponse.json({ category: ins.rows[0] }, { status: 201 });
  } catch (err: any) {
    const isDup = String(err.message || '').toLowerCase().includes('unique');
    return NextResponse.json(
      { error: isDup ? 'A category with this code already exists' : err.message || 'Unable to create category' },
      { status: isDup ? 409 : 500 }
    );
  }
}

const UpdateCategorySchema = z.object({
  categoryId: z.string().uuid(),
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(400).optional().nullable(),
  displayOrder: z.number().int().min(0).max(999).optional(),
  isActive: z.boolean().optional()
});

export async function PATCH(req: NextRequest) {
  const auth = await requireAuth(req, ['platform_admin']);
  if (auth.errorResponse || !auth.user) return auth.errorResponse!;

  try {
    const json = await req.json().catch(() => null);
    const parsed = UpdateCategorySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid category update payload' }, { status: 400 });
    }

    const d = parsed.data;
    const db = await getDb();

    const upd = await db.query<{ id: string; code: string; name: string }>(
      `UPDATE platform_test_categories
       SET name = COALESCE($2, name),
           description = CASE WHEN $3::text IS NOT NULL THEN $3 ELSE description END,
           display_order = COALESCE($4, display_order),
           is_active = COALESCE($5, is_active),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING id, code, name`,
      [d.categoryId, d.name ?? null, d.description !== undefined ? d.description : null, d.displayOrder ?? null, d.isActive ?? null]
    );

    if (!upd.rows[0]) {
      return NextResponse.json({ error: 'Category not found' }, { status: 404 });
    }

    await recordAuditLog(db, {
      actorId: auth.user.id,
      actorRole: auth.user.role,
      action: 'ADMIN_CATEGORY_UPDATED',
      entityType: 'platform_test_category',
      entityId: upd.rows[0].id,
      description: `Updated platform test category ${upd.rows[0].name}`,
      ipAddress: getClientIp(req)
    });

    return NextResponse.json({ updated: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to update category' }, { status: 500 });
  }
}
