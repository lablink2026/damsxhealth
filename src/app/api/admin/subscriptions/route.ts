import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { ensureDemoBootstrapped } from '@/db/bootstrap';
import { withTenantContext } from '@/db/rls';
import { requireAuth } from '@/modules/auth/session';
import { recordAuditLog } from '@/modules/audit/logger';
import { getClientIp } from '@/modules/security/rate-limit';

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ['platform_admin']);
  if (auth.errorResponse || !auth.user) return auth.errorResponse!;

  try {
    const db = await getDb();
    await ensureDemoBootstrapped(db);

    const data = await withTenantContext(db, { isPlatformAdmin: true }, async (adminDb) => {
      const plansRes = await adminDb.query<{
        id: string;
        code: string;
        name: string;
        description: string | null;
        monthly_price_kobo: number;
        annual_price_kobo: number;
        currency_code: string;
        commission_bps: number;
        entitlements: Record<string, any>;
        is_active: boolean;
        sort_order: number;
      }>(
        `SELECT id, code, name, description, monthly_price_kobo, annual_price_kobo,
                currency_code, commission_bps, entitlements, is_active, sort_order
         FROM subscription_plans
         ORDER BY sort_order ASC, created_at ASC`
      );

      const subsRes = await adminDb.query<{
        id: string | null;
        lab_id: string;
        lab_name: string;
        lab_slug: string;
        lab_status: string;
        plan_id: string | null;
        plan_code: string | null;
        plan_name: string | null;
        status: string | null;
        billing_cycle: string | null;
        plan_commission_bps: number | null;
        custom_commission_bps: number | null;
        entitlement_overrides: Record<string, any> | null;
        trial_ends_at: string | null;
        current_period_end: string | null;
        notes: string | null;
      }>(
        `SELECT
           ls.id, l.id AS lab_id, l.name AS lab_name, l.slug AS lab_slug, l.verification_status AS lab_status,
           ls.plan_id, sp.code AS plan_code, sp.name AS plan_name,
           ls.status, ls.billing_cycle, sp.commission_bps AS plan_commission_bps,
           ls.custom_commission_bps, ls.entitlement_overrides,
           ls.trial_ends_at, ls.current_period_end, ls.notes
         FROM labs l
         LEFT JOIN lab_subscriptions ls ON ls.lab_id = l.id
         LEFT JOIN subscription_plans sp ON sp.id = ls.plan_id
         ORDER BY l.created_at DESC`
      );

      const settingsRes = await adminDb.query<{
        setting_key: string;
        setting_value: any;
        description: string | null;
      }>('SELECT setting_key, setting_value, description FROM platform_settings');

      const settingsMap: Record<string, any> = {};
      for (const s of settingsRes.rows) {
        settingsMap[s.setting_key] = s.setting_value;
      }

      return {
        plans: plansRes.rows.map((p) => ({
          id: p.id,
          code: p.code,
          name: p.name,
          description: p.description,
          monthlyPriceKobo: p.monthly_price_kobo,
          annualPriceKobo: p.annual_price_kobo,
          currencyCode: p.currency_code,
          commissionBps: p.commission_bps,
          entitlements: p.entitlements || {},
          isActive: p.is_active,
          sortOrder: p.sort_order
        })),
        tenantSubscriptions: subsRes.rows.map((s) => ({
          id: s.id,
          labId: s.lab_id,
          labName: s.lab_name,
          labSlug: s.lab_slug,
          labStatus: s.lab_status,
          planId: s.plan_id,
          planCode: s.plan_code || 'trial',
          planName: s.plan_name || 'Unassigned',
          status: s.status || 'trialing',
          billingCycle: s.billing_cycle || 'monthly',
          planCommissionBps: s.plan_commission_bps ?? 500,
          customCommissionBps: s.custom_commission_bps,
          effectiveCommissionBps: s.custom_commission_bps ?? s.plan_commission_bps ?? 500,
          entitlementOverrides: s.entitlement_overrides || {},
          trialEndsAt: s.trial_ends_at,
          currentPeriodEnd: s.current_period_end,
          notes: s.notes
        })),
        settings: settingsMap
      };
    });

    return NextResponse.json(data);
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to load subscriptions' }, { status: 500 });
  }
}

const AdminSubPostSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('upsert_plan'),
    code: z.string().trim().min(2).max(40).transform((s) => s.toLowerCase().replace(/[^a-z0-9_-]/g, '')),
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(400).optional(),
    monthlyPriceKobo: z.number().int().min(0).max(500000000),
    annualPriceKobo: z.number().int().min(0).max(5000000000),
    commissionBps: z.number().int().min(0).max(5000),
    entitlements: z.record(z.union([z.number(), z.boolean(), z.string()])),
    isActive: z.boolean().default(true)
  }),
  z.object({
    action: z.literal('update_default_commission'),
    bps: z.number().int().min(0).max(5000)
  })
]);

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req, ['platform_admin']);
  if (auth.errorResponse || !auth.user) return auth.errorResponse!;

  try {
    const json = await req.json().catch(() => null);
    const parsed = AdminSubPostSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid subscription configuration payload' },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const db = await getDb();
    await ensureDemoBootstrapped(db);

    if (d.action === 'update_default_commission') {
      await db.query(
        `INSERT INTO platform_settings (setting_key, setting_value, description, updated_by, updated_at)
         VALUES ('default_commission_bps', $1::jsonb, 'Default marketplace booking commission', $2, CURRENT_TIMESTAMP)
         ON CONFLICT (setting_key) DO UPDATE SET
           setting_value = EXCLUDED.setting_value,
           updated_by = EXCLUDED.updated_by,
           updated_at = CURRENT_TIMESTAMP`,
        [JSON.stringify({ bps: d.bps }), auth.user.id]
      );

      await recordAuditLog(db, {
        actorId: auth.user.id,
        actorRole: auth.user.role,
        action: 'ADMIN_COMMISSION_UPDATED',
        entityType: 'platform_settings',
        entityId: 'default_commission_bps',
        description: `Updated platform default commission to ${(d.bps / 100).toFixed(2)}% (${d.bps} bps)`,
        ipAddress: getClientIp(req)
      });

      return NextResponse.json({ updated: true, bps: d.bps });
    }

    const planRes = await db.query<{ id: string; code: string; name: string }>(
      `INSERT INTO subscription_plans (
         code, name, description, monthly_price_kobo, annual_price_kobo,
         commission_bps, entitlements, is_active, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, CURRENT_TIMESTAMP)
       ON CONFLICT (code) DO UPDATE SET
         name = EXCLUDED.name,
         description = COALESCE(EXCLUDED.description, subscription_plans.description),
         monthly_price_kobo = EXCLUDED.monthly_price_kobo,
         annual_price_kobo = EXCLUDED.annual_price_kobo,
         commission_bps = EXCLUDED.commission_bps,
         entitlements = EXCLUDED.entitlements,
         is_active = EXCLUDED.is_active,
         updated_at = CURRENT_TIMESTAMP
       RETURNING id, code, name`,
      [
        d.code,
        d.name,
        d.description || null,
        d.monthlyPriceKobo,
        d.annualPriceKobo,
        d.commissionBps,
        JSON.stringify(d.entitlements),
        d.isActive
      ]
    );

    await recordAuditLog(db, {
      actorId: auth.user.id,
      actorRole: auth.user.role,
      action: 'ADMIN_PLAN_UPDATED',
      entityType: 'subscription_plan',
      entityId: planRes.rows[0].id,
      description: `Configured subscription plan ${planRes.rows[0].name} (${d.code}) comm=${d.commissionBps} bps`,
      ipAddress: getClientIp(req)
    });

    return NextResponse.json({ plan: planRes.rows[0] }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to configure plan' }, { status: 500 });
  }
}

const AssignSubSchema = z.object({
  labId: z.string().uuid(),
  planId: z.string().uuid(),
  status: z.enum(['trialing', 'active', 'past_due', 'suspended', 'cancelled']),
  billingCycle: z.enum(['monthly', 'annual']).default('monthly'),
  customCommissionBps: z.number().int().min(0).max(5000).nullable().optional(),
  entitlementOverrides: z.record(z.union([z.number(), z.boolean(), z.string()])).optional(),
  notes: z.string().trim().max(400).optional().nullable()
});

export async function PATCH(req: NextRequest) {
  const auth = await requireAuth(req, ['platform_admin']);
  if (auth.errorResponse || !auth.user) return auth.errorResponse!;

  try {
    const json = await req.json().catch(() => null);
    const parsed = AssignSubSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid tenant subscription assignment' },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const db = await getDb();
    await ensureDemoBootstrapped(db);

    const planCheck = await db.query<{ id: string; code: string; name: string }>(
      'SELECT id, code, name FROM subscription_plans WHERE id = $1 LIMIT 1',
      [d.planId]
    );
    if (!planCheck.rows[0]) {
      return NextResponse.json({ error: 'Subscription plan not found' }, { status: 404 });
    }

    await withTenantContext(db, { isPlatformAdmin: true }, async (adminDb) => {
      await adminDb.query(
        `INSERT INTO lab_subscriptions (
           lab_id, plan_id, status, billing_cycle, custom_commission_bps,
           entitlement_overrides, assigned_by, notes, current_period_start,
           current_period_end, updated_at
         )
         VALUES (
           $1, $2, $3, $4, $5, $6::jsonb, $7, $8,
           CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + INTERVAL '30 days', CURRENT_TIMESTAMP
         )
         ON CONFLICT (lab_id) DO UPDATE SET
           plan_id = EXCLUDED.plan_id,
           status = EXCLUDED.status,
           billing_cycle = EXCLUDED.billing_cycle,
           custom_commission_bps = $5,
           entitlement_overrides = COALESCE(EXCLUDED.entitlement_overrides, lab_subscriptions.entitlement_overrides),
           assigned_by = EXCLUDED.assigned_by,
           notes = COALESCE(EXCLUDED.notes, lab_subscriptions.notes),
           updated_at = CURRENT_TIMESTAMP`,
        [
          d.labId,
          d.planId,
          d.status,
          d.billingCycle,
          d.customCommissionBps !== undefined ? d.customCommissionBps : null,
          JSON.stringify(d.entitlementOverrides || {}),
          auth.user!.id,
          d.notes ?? null
        ]
      );
    });

    await recordAuditLog(db, {
      labId: d.labId,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      action: 'ADMIN_SUBSCRIPTION_UPDATED',
      entityType: 'lab_subscription',
      entityId: d.labId,
      description: `Assigned plan ${planCheck.rows[0].name} (${d.status}, customComm=${d.customCommissionBps ?? 'plan default'})`,
      ipAddress: getClientIp(req)
    });

    return NextResponse.json({ updated: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to assign tenant subscription' }, { status: 500 });
  }
}
