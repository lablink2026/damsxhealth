import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withTenantContext } from '@/db/rls';
import { resolveTenantAccess } from '@/modules/tenancy/service';
import { buildOperationalAndPredictiveIntelligence } from '@/modules/analytics/intelligence';
import { recordAuditLog } from '@/modules/audit/logger';
import { getClientIp } from '@/modules/security/rate-limit';

export async function GET(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:overview.read');
  if (access.errorResponse) return access.errorResponse;

  try {
    const data = await buildOperationalAndPredictiveIntelligence({
      db: access.db,
      labId: access.lab.id,
      permissions: access.permissions,
      isPlatformAdmin: access.isPlatformAdmin
    });

    return NextResponse.json(data);
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to generate analytics' }, { status: 500 });
  }
}

const EquipmentActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create_equipment'),
    name: z.string().trim().min(2).max(200),
    model: z.string().trim().max(150).optional(),
    serialNumber: z.string().trim().min(2).max(120),
    departmentId: z.string().uuid().optional().nullable(),
    maintenanceIntervalDays: z.number().int().min(1).max(1095).default(90),
    lastServiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    notes: z.string().trim().max(400).optional()
  }),
  z.object({
    action: z.literal('mark_serviced'),
    equipmentId: z.string().uuid(),
    notes: z.string().trim().max(400).optional()
  })
]);

export async function POST(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug);
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, user, membership, permissions, isPlatformAdmin } = access;
  const canManage =
    isPlatformAdmin || permissions.includes('lab:inventory.manage') || permissions.includes('lab:settings.manage');
  if (!canManage) {
    return NextResponse.json({ error: 'Permission denied: inventory or settings privilege required' }, { status: 403 });
  }

  try {
    const json = await req.json().catch(() => null);
    const parsed = EquipmentActionSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid equipment maintenance payload' },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const ip = getClientIp(req);

    const outcome = await withTenantContext(
      db,
      isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
      async (scopedDb) => {
        if (d.action === 'create_equipment') {
          if (d.departmentId) {
            const dc = await scopedDb.query('SELECT id FROM departments WHERE id = $1 AND lab_id = $2', [d.departmentId, lab.id]);
            if (!dc.rows[0]) return { errorStatus: 400, error: 'Department does not belong to this laboratory' } as const;
          }

          const lastDate = d.lastServiceDate || new Date().toISOString().slice(0, 10);
          const nextDue = new Date(new Date(lastDate).getTime() + d.maintenanceIntervalDays * 86400000)
            .toISOString()
            .slice(0, 10);

          const ins = await scopedDb.query<{ id: string; name: string }>(
            `INSERT INTO equipment_assets (
               lab_id, department_id, name, model, serial_number,
               last_service_date, maintenance_interval_days, next_due_date, status, notes
             )
             VALUES ($1, $2, $3, $4, $5, $6::date, $7, $8::date, 'operational', $9)
             RETURNING id, name`,
            [lab.id, d.departmentId ?? null, d.name, d.model || null, d.serialNumber, lastDate, d.maintenanceIntervalDays, nextDue, d.notes || null]
          );

          return {
            errorStatus: null,
            status: 201,
            payload: { equipment: ins.rows[0] },
            audit: {
              action: 'EQUIPMENT_CREATED',
              entityId: ins.rows[0].id,
              description: `Registered equipment ${ins.rows[0].name} (SN: ${d.serialNumber})`
            }
          } as const;
        }

        // mark_serviced
        const eqCheck = await scopedDb.query<{ id: string; name: string; maintenance_interval_days: number }>(
          'SELECT id, name, maintenance_interval_days FROM equipment_assets WHERE id = $1 AND lab_id = $2 FOR UPDATE',
          [d.equipmentId, lab.id]
        );
        const eq = eqCheck.rows[0];
        if (!eq) return { errorStatus: 404, error: 'Equipment asset not found' } as const;

        const today = new Date().toISOString().slice(0, 10);
        const nextDue = new Date(Date.now() + eq.maintenance_interval_days * 86400000).toISOString().slice(0, 10);

        await scopedDb.query(
          `UPDATE equipment_assets
           SET last_service_date = $2::date,
               next_due_date = $3::date,
               status = 'operational',
               notes = COALESCE($4, notes),
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [eq.id, today, nextDue, d.notes || `Serviced by ${user.fullName} on ${today}`]
        );

        return {
          errorStatus: null,
          status: 200,
          payload: { serviced: true, nextDueDate: nextDue },
          audit: {
            action: 'EQUIPMENT_SERVICED',
            entityId: eq.id,
            description: `Serviced equipment ${eq.name}; next due ${nextDue}`
          }
        } as const;
      }
    );

    if (outcome.errorStatus) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.errorStatus });
    }

    await recordAuditLog(db, {
      labId: lab.id,
      actorId: user.id,
      actorRole: membership?.subRole || user.role,
      action: outcome.audit.action,
      entityType: 'equipment_asset',
      entityId: outcome.audit.entityId,
      description: outcome.audit.description,
      ipAddress: ip
    });

    return NextResponse.json(outcome.payload, { status: outcome.status });
  } catch (err: any) {
    const isDup = String(err.message || '').toLowerCase().includes('unique');
    return NextResponse.json(
      { error: isDup ? 'An analyzer with this serial number is already registered.' : err.message || 'Equipment update failed' },
      { status: isDup ? 409 : 500 }
    );
  }
}
