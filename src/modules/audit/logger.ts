import { DBClient } from '../../db/client';

export interface AuditEntry {
  labId?: string | null;
  actorId?: string | null;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  description: string;
  ipAddress?: string | null;
}

export async function recordAuditLog(db: DBClient, entry: AuditEntry): Promise<void> {
  try {
    await db.query(
      `INSERT INTO audit_logs (lab_id, actor_id, actor_role, action, entity_type, entity_id, description, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        entry.labId ?? null,
        entry.actorId ?? null,
        entry.actorRole,
        entry.action,
        entry.entityType,
        entry.entityId,
        entry.description,
        entry.ipAddress ?? null
      ]
    );
  } catch (err) {
    console.error('[AuditLogger] Failed to write audit log:', err);
  }
}
