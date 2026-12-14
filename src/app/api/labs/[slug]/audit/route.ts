import { NextRequest, NextResponse } from 'next/server';
import { resolveTenantAccess } from '@/modules/tenancy/service';

export async function GET(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:audit.read');
  if (access.errorResponse) return access.errorResponse;

  const { db, lab } = access;
  const { searchParams } = new URL(req.url);
  const action = searchParams.get('action')?.trim();
  const entityType = searchParams.get('entityType')?.trim();

  const params: any[] = [lab.id];
  const filters: string[] = ['a.lab_id = $1'];

  if (action && action !== 'ALL') {
    params.push(action);
    filters.push(`a.action = $${params.length}`);
  }
  if (entityType && entityType !== 'ALL') {
    params.push(entityType);
    filters.push(`a.entity_type = $${params.length}`);
  }

  const res = await db.query<{
    id: string;
    actor_id: string | null;
    actor_name: string | null;
    actor_role: string;
    action: string;
    entity_type: string;
    entity_id: string;
    description: string;
    ip_address: string | null;
    created_at: string;
  }>(
    `SELECT a.id, a.actor_id, u.full_name AS actor_name, a.actor_role, a.action,
            a.entity_type, a.entity_id, a.description, a.ip_address, a.created_at
     FROM audit_logs a
     LEFT JOIN users u ON u.id = a.actor_id
     WHERE ${filters.join(' AND ')}
     ORDER BY a.created_at DESC
     LIMIT 100`,
    params
  );

  return NextResponse.json({
    logs: res.rows.map((r) => ({
      id: r.id,
      actorId: r.actor_id,
      actorName: r.actor_name || 'System',
      actorRole: r.actor_role,
      action: r.action,
      entityType: r.entity_type,
      entityId: r.entity_id,
      description: r.description,
      ipAddress: r.ip_address,
      createdAt: r.created_at
    }))
  });
}
