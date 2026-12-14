import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withTenantContext } from '@/db/rls';
import { resolveTenantAccess } from '@/modules/tenancy/service';
import { ensureDefaultAutomationRules, executeAutomationRule } from '@/modules/automation/runner';
import { recordAuditLog } from '@/modules/audit/logger';
import { getClientIp } from '@/modules/security/rate-limit';

export async function GET(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug);
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, permissions, isPlatformAdmin } = access;
  const canView =
    isPlatformAdmin || permissions.includes('lab:settings.read') || permissions.includes('lab:ai.use');
  if (!canView) {
    return NextResponse.json({ error: 'Permission denied: automation visibility requires AI or Settings privileges' }, { status: 403 });
  }

  try {
    const data = await withTenantContext(
      db,
      isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
      async (scopedDb) => {
        await ensureDefaultAutomationRules(scopedDb, lab.id);

        const rulesRes = await scopedDb.query<{
          id: string;
          rule_type: string;
          name: string;
          description: string | null;
          is_active: boolean;
          channels: string[];
          config: Record<string, any>;
          last_run_at: string | null;
        }>(
          `SELECT id, rule_type, name, description, is_active, channels, config, last_run_at
           FROM automation_rules
           WHERE lab_id = $1
           ORDER BY created_at ASC`,
          [lab.id]
        );

        const runsRes = await scopedDb.query<{
          id: string;
          rule_type: string;
          status: string;
          alerts_dispatched: number;
          summary: string;
          details: Record<string, any>;
          actor_name: string | null;
          created_at: string;
        }>(
          `SELECT ar.id, ar.rule_type, ar.status, ar.alerts_dispatched, ar.summary, ar.details,
                  u.full_name AS actor_name, ar.created_at
           FROM automation_runs ar
           LEFT JOIN users u ON u.id = ar.triggered_by
           WHERE ar.lab_id = $1
           ORDER BY ar.created_at DESC
           LIMIT 40`,
          [lab.id]
        );

        return {
          rules: rulesRes.rows.map((r) => ({
            id: r.id,
            ruleType: r.rule_type,
            name: r.name,
            description: r.description,
            isActive: r.is_active,
            channels: r.channels || ['in_app'],
            config: r.config || {},
            lastRunAt: r.last_run_at
          })),
          runs: runsRes.rows.map((run) => ({
            id: run.id,
            ruleType: run.rule_type,
            status: run.status,
            alertsDispatched: run.alerts_dispatched,
            summary: run.summary,
            details: run.details || {},
            triggeredByName: run.actor_name || 'Scheduler',
            createdAt: run.created_at
          }))
        };
      }
    );

    return NextResponse.json(data);
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to load workflow automation' }, { status: 500 });
  }
}

const RunAutomationSchema = z.object({
  ruleId: z.string().uuid().optional(),
  runAll: z.boolean().optional()
});

export async function POST(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:settings.manage');
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, user, membership, isPlatformAdmin } = access;
  const ip = getClientIp(req);

  try {
    const json = await req.json().catch(() => ({}));
    const parsed = RunAutomationSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid automation execution request' }, { status: 400 });
    }

    const rules = await withTenantContext(
      db,
      isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
      async (scopedDb) => {
        await ensureDefaultAutomationRules(scopedDb, lab.id);
        if (parsed.data.ruleId) {
          const r = await scopedDb.query<{
            id: string;
            rule_type: string;
            name: string;
            channels: string[];
            config: Record<string, any>;
          }>(
            'SELECT id, rule_type, name, channels, config FROM automation_rules WHERE id = $1 AND lab_id = $2 LIMIT 1',
            [parsed.data.ruleId, lab.id]
          );
          return r.rows;
        }
        const active = await scopedDb.query<{
          id: string;
          rule_type: string;
          name: string;
          channels: string[];
          config: Record<string, any>;
        }>(
          'SELECT id, rule_type, name, channels, config FROM automation_rules WHERE lab_id = $1 AND is_active = true',
          [lab.id]
        );
        return active.rows;
      }
    );

    if (rules.length === 0) {
      return NextResponse.json({ error: 'No matching active automation rules found' }, { status: 404 });
    }

    const results: any[] = [];
    for (const r of rules) {
      const outcome = await executeAutomationRule({
        db,
        labId: lab.id,
        labName: lab.name,
        actorUserId: user.id,
        isPlatformAdmin,
        rule: {
          id: r.id,
          ruleType: r.rule_type,
          name: r.name,
          channels: r.channels || ['in_app'],
          config: r.config || {}
        }
      });
      results.push({ ruleType: r.rule_type, ...outcome });
    }

    await recordAuditLog(db, {
      labId: lab.id,
      actorId: user.id,
      actorRole: membership?.subRole || user.role,
      action: 'AUTOMATION_EXECUTED',
      entityType: 'automation_rule',
      entityId: parsed.data.ruleId || lab.id,
      description: `Executed ${results.length} workflow automation rule(s); total alerts=${results.reduce(
        (sum, it) => sum + it.alertsDispatched,
        0
      )}`,
      ipAddress: ip
    });

    return NextResponse.json({ executed: results.length, results });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Automation execution failed' }, { status: 500 });
  }
}

const UpdateRuleSchema = z.object({
  ruleId: z.string().uuid(),
  isActive: z.boolean().optional(),
  channels: z.array(z.enum(['in_app', 'email', 'sms'])).min(1).optional(),
  config: z.record(z.any()).optional()
});

export async function PATCH(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:settings.manage');
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, user, membership, isPlatformAdmin } = access;

  try {
    const json = await req.json().catch(() => null);
    const parsed = UpdateRuleSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid automation rule update payload' }, { status: 400 });
    }

    const d = parsed.data;
    const upd = await withTenantContext(
      db,
      isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
      async (scopedDb) => {
        const res = await scopedDb.query<{ id: string; rule_type: string; is_active: boolean }>(
          `UPDATE automation_rules
           SET is_active = COALESCE($3, is_active),
               channels = COALESCE($4::jsonb, channels),
               config = COALESCE($5::jsonb, config),
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1 AND lab_id = $2
           RETURNING id, rule_type, is_active`,
          [
            d.ruleId,
            lab.id,
            d.isActive ?? null,
            d.channels ? JSON.stringify(d.channels) : null,
            d.config ? JSON.stringify(d.config) : null
          ]
        );
        return res.rows[0];
      }
    );

    if (!upd) {
      return NextResponse.json({ error: 'Automation rule not found' }, { status: 404 });
    }

    await recordAuditLog(db, {
      labId: lab.id,
      actorId: user.id,
      actorRole: membership?.subRole || user.role,
      action: 'AUTOMATION_RULE_UPDATED',
      entityType: 'automation_rule',
      entityId: upd.id,
      description: `Configured automation rule ${upd.rule_type} (active=${upd.is_active})`,
      ipAddress: getClientIp(req)
    });

    return NextResponse.json({ updated: true, rule: upd });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to update rule' }, { status: 500 });
  }
}
