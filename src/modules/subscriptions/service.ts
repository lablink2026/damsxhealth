import { DBClient } from '../../db/client';

export interface PlanEntitlements {
  maxStaff: number;
  maxDepartments: number;
  maxMonthlyBookings: number;
  customCatalog: boolean;
  inventoryModule: boolean;
  aiCopilot: boolean;
  predictiveAnalytics: boolean;
  automatedAlerts: boolean;
  apiAccess: boolean;
  multiBranch: boolean;
  [key: string]: number | boolean | string;
}

export interface ResolvedLabSubscription {
  planCode: string;
  planName: string;
  status: string;
  billingCycle: string;
  effectiveCommissionBps: number;
  entitlements: PlanEntitlements;
  trialEndsAt: string | null;
}

export const DEFAULT_TRIAL_ENTITLEMENTS: PlanEntitlements = {
  maxStaff: 5,
  maxDepartments: 4,
  maxMonthlyBookings: 100,
  customCatalog: true,
  inventoryModule: true,
  aiCopilot: false,
  predictiveAnalytics: false,
  automatedAlerts: false,
  apiAccess: false,
  multiBranch: false
};

/**
 * Resolves a laboratory's configurable subscription entitlements and effective commission rate.
 * Combines base subscription_plans JSONB entitlements with per-tenant overrides cleanly.
 */
export async function getLabEntitlements(
  db: DBClient,
  labId: string
): Promise<ResolvedLabSubscription> {
  const res = await db.query<{
    plan_code: string;
    plan_name: string;
    status: string;
    billing_cycle: string;
    commission_bps: number;
    custom_commission_bps: number | null;
    plan_entitlements: Record<string, any>;
    entitlement_overrides: Record<string, any>;
    trial_ends_at: string | null;
  }>(
    `SELECT
       sp.code AS plan_code,
       sp.name AS plan_name,
       ls.status,
       ls.billing_cycle,
       sp.commission_bps,
       ls.custom_commission_bps,
       sp.entitlements AS plan_entitlements,
       ls.entitlement_overrides,
       ls.trial_ends_at
     FROM lab_subscriptions ls
     JOIN subscription_plans sp ON sp.id = ls.plan_id
     WHERE ls.lab_id = $1
     LIMIT 1`,
    [labId]
  );

  const row = res.rows[0];
  if (!row) {
    const defaultCommRes = await db.query<{ setting_value: any }>(
      `SELECT setting_value FROM platform_settings WHERE setting_key = 'default_commission_bps' LIMIT 1`
    );
    const defaultBps = Number(defaultCommRes.rows[0]?.setting_value?.bps ?? 500);
    return {
      planCode: 'trial',
      planName: 'Free Trial',
      status: 'trialing',
      billingCycle: 'monthly',
      effectiveCommissionBps: defaultBps,
      entitlements: { ...DEFAULT_TRIAL_ENTITLEMENTS },
      trialEndsAt: null
    };
  }

  return {
    planCode: row.plan_code,
    planName: row.plan_name,
    status: row.status,
    billingCycle: row.billing_cycle,
    effectiveCommissionBps: row.custom_commission_bps ?? row.commission_bps,
    entitlements: {
      ...DEFAULT_TRIAL_ENTITLEMENTS,
      ...(row.plan_entitlements || {}),
      ...(row.entitlement_overrides || {})
    },
    trialEndsAt: row.trial_ends_at
  };
}
