import { DBClient } from '../../db/client';
import { withTenantContext } from '../../db/rls';
import { getNotificationProvider } from '../notifications';

export const DEFAULT_AUTOMATION_RULES = [
  {
    ruleType: 'booking_notification',
    name: 'Pending Booking Acceptance Alert',
    description: 'Notify reception/admins when incoming bookings remain unconfirmed beyond threshold hours.',
    isActive: true,
    channels: ['in_app', 'email'],
    config: { thresholdHours: 2 }
  },
  {
    ruleType: 'sample_status_alert',
    name: 'Sample Processing Bottleneck Alert',
    description: 'Flag collected/received specimens idle past threshold hours.',
    isActive: true,
    channels: ['in_app'],
    config: { thresholdHours: 4 }
  },
  {
    ruleType: 'inventory_low_stock',
    name: 'Low Reagent & Consumable Alert',
    description: 'Alert inventory managers when stock falls at or below minimum threshold.',
    isActive: true,
    channels: ['in_app', 'email'],
    config: { includeZero: true }
  },
  {
    ruleType: 'inventory_expiry_alert',
    name: 'Reagent Lot Expiry Warning',
    description: 'Warn on expired lots or kits expiring within configured days.',
    isActive: true,
    channels: ['in_app', 'email'],
    config: { thresholdDays: 30 }
  },
  {
    ruleType: 'pending_approval_reminder',
    name: 'Pending QA Sign-Off Reminder',
    description: 'Remind QA/Approvers of entered or critical results awaiting sign-off.',
    isActive: true,
    channels: ['in_app'],
    config: { thresholdHours: 2 }
  },
  {
    ruleType: 'delayed_sample_alert',
    name: 'Turnaround SLA Delay Risk Alert',
    description: 'Alert when open bookings reach configured % of test turnaround SLA.',
    isActive: true,
    channels: ['in_app'],
    config: { thresholdPercent: 75 }
  },
  {
    ruleType: 'daily_operational_summary',
    name: 'Daily Operational Digest',
    description: 'Compile daily anonymized summary across bookings, samples, QA queue, and inventory.',
    isActive: true,
    channels: ['in_app', 'email'],
    config: { cadence: 'daily' }
  }
] as const;

export async function ensureDefaultAutomationRules(scopedDb: DBClient, labId: string) {
  for (const r of DEFAULT_AUTOMATION_RULES) {
    await scopedDb.query(
      `INSERT INTO automation_rules (lab_id, rule_type, name, description, is_active, channels, config)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb)
       ON CONFLICT (lab_id, rule_type) DO NOTHING`,
      [labId, r.ruleType, r.name, r.description, r.isActive, JSON.stringify(r.channels), JSON.stringify(r.config)]
    );
  }
}

export async function executeAutomationRule(params: {
  db: DBClient;
  labId: string;
  labName: string;
  actorUserId: string;
  isPlatformAdmin: boolean;
  rule: {
    id: string;
    ruleType: string;
    name: string;
    channels: string[];
    config: Record<string, any>;
  };
}) {
  const { db, labId, labName, actorUserId, isPlatformAdmin, rule } = params;

  const evalResult = await withTenantContext(
    db,
    isPlatformAdmin ? { isPlatformAdmin: true } : { labId },
    async (scopedDb) => {
      let alertsCount = 0;
      let summary = '';
      let details: Record<string, any> = {};

      if (rule.ruleType === 'booking_notification') {
        const hrs = Number(rule.config?.thresholdHours ?? 2);
        const res = await scopedDb.query<{ cnt: number; refs: string[] }>(
          `SELECT COUNT(*)::int AS cnt, COALESCE(ARRAY_AGG(reference), ARRAY[]::text[]) AS refs
           FROM bookings
           WHERE lab_id = $1 AND status = 'booked'
             AND created_at <= CURRENT_TIMESTAMP - ($2::text || ' hours')::interval`,
          [labId, String(hrs)]
        );
        const oldCnt = res.rows[0]?.cnt || 0;
        const allPend = await scopedDb.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt FROM bookings WHERE lab_id = $1 AND status = 'booked'`,
          [labId]
        );
        const totalPend = allPend.rows[0]?.cnt || 0;
        alertsCount = oldCnt > 0 ? oldCnt : totalPend > 0 ? 1 : 0;
        summary =
          oldCnt > 0
            ? `${oldCnt} incoming booking(s) unaccepted >${hrs}h (${(res.rows[0]?.refs || []).slice(0, 5).join(', ')}).`
            : `${totalPend} pending booking(s) in queue; 0 overdue past ${hrs}h.`;
        details = { overdueCount: oldCnt, totalPending: totalPend, references: res.rows[0]?.refs || [] };
      } else if (rule.ruleType === 'sample_status_alert') {
        const hrs = Number(rule.config?.thresholdHours ?? 4);
        const res = await scopedDb.query<{ cnt: number; barcodes: string[] }>(
          `SELECT COUNT(*)::int AS cnt, COALESCE(ARRAY_AGG(sample_barcode), ARRAY[]::text[]) AS barcodes
           FROM samples
           WHERE lab_id = $1
             AND current_stage IN ('registered', 'collected', 'received', 'received_at_lab')
             AND created_at <= CURRENT_TIMESTAMP - ($2::text || ' hours')::interval`,
          [labId, String(hrs)]
        );
        alertsCount = res.rows[0]?.cnt || 0;
        summary =
          alertsCount > 0
            ? `${alertsCount} specimen(s) idle before processing >${hrs}h (${(res.rows[0]?.barcodes || []).slice(0, 5).join(', ')}).`
            : `All collected/received specimens within ${hrs}h intake threshold.`;
        details = { delayedSamples: alertsCount, barcodes: res.rows[0]?.barcodes || [] };
      } else if (rule.ruleType === 'inventory_low_stock') {
        const res = await scopedDb.query<{ sku: string; name: string; qty: string; min: string }>(
          `SELECT sku, name, quantity_on_hand::text AS qty, minimum_threshold::text AS min
           FROM inventory_items
           WHERE lab_id = $1 AND is_active = true AND quantity_on_hand <= minimum_threshold
           ORDER BY quantity_on_hand ASC`,
          [labId]
        );
        alertsCount = res.rows.length;
        summary =
          alertsCount > 0
            ? `${alertsCount} reagent/consumable SKU(s) at or below reorder threshold: ${res.rows.map((i) => `${i.sku} (${i.qty}/${i.min})`).join(', ')}.`
            : 'All active inventory SKUs are above minimum stock levels.';
        details = { items: res.rows };
      } else if (rule.ruleType === 'inventory_expiry_alert') {
        const days = Number(rule.config?.thresholdDays ?? 30);
        const horizon = new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
        const res = await scopedDb.query<{ sku: string; name: string; expiry_date: string }>(
          `SELECT sku, name, expiry_date::text AS expiry_date
           FROM inventory_items
           WHERE lab_id = $1 AND is_active = true AND expiry_date IS NOT NULL AND expiry_date <= $2::date
           ORDER BY expiry_date ASC`,
          [labId, horizon]
        );
        alertsCount = res.rows.length;
        summary =
          alertsCount > 0
            ? `${alertsCount} lot(s) expired or expiring within ${days} days: ${res.rows.map((i) => `${i.sku} (${i.expiry_date})`).join(', ')}.`
            : `No reagent lots expiring within the next ${days} days.`;
        details = { expiringItems: res.rows };
      } else if (rule.ruleType === 'pending_approval_reminder') {
        const res = await scopedDb.query<{ total_pend: number; critical_pend: number }>(
          `SELECT
             COUNT(*) FILTER (WHERE status IN ('draft', 'reviewed'))::int AS total_pend,
             COUNT(*) FILTER (WHERE status IN ('draft', 'reviewed') AND COALESCE(critical_flag, false) = true)::int AS critical_pend
           FROM results WHERE lab_id = $1`,
          [labId]
        );
        const tot = res.rows[0]?.total_pend || 0;
        const crit = res.rows[0]?.critical_pend || 0;
        alertsCount = tot;
        summary =
          tot > 0
            ? `${tot} entered result(s) awaiting QA validation/sign-off (${crit} flagged CRITICAL).`
            : 'Zero pending results awaiting QA validation.';
        details = { pendingValidation: tot, criticalPending: crit };
      } else if (rule.ruleType === 'delayed_sample_alert') {
        const pct = Number(rule.config?.thresholdPercent ?? 75) / 100;
        const res = await scopedDb.query<{ cnt: number; refs: string[] }>(
          `SELECT COUNT(DISTINCT b.id)::int AS cnt, COALESCE(ARRAY_AGG(DISTINCT b.reference), ARRAY[]::text[]) AS refs
           FROM bookings b
           JOIN booking_items bi ON bi.booking_id = b.id
           JOIN tests t ON t.id = bi.test_id
           WHERE b.lab_id = $1
             AND b.status NOT IN ('cancelled', 'results_ready')
             AND (EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - b.created_at)) / 3600.0) >= (t.turnaround_hours * $2::double precision)`,
          [labId, pct]
        );
        alertsCount = res.rows[0]?.cnt || 0;
        summary =
          alertsCount > 0
            ? `${alertsCount} active order(s) approaching or breaching configured test turnaround SLA (${(res.rows[0]?.refs || []).slice(0, 5).join(', ')}).`
            : 'All active orders are within turnaround SLA targets.';
        details = { atRiskOrders: alertsCount, references: res.rows[0]?.refs || [] };
      } else {
        // daily_operational_summary
        const sRes = await scopedDb.query<{
          bookings_total: number;
          pending_bookings: number;
          samples_open: number;
          results_pending: number;
        }>(
          `SELECT
             (SELECT COUNT(*)::int FROM bookings WHERE lab_id = $1) AS bookings_total,
             (SELECT COUNT(*)::int FROM bookings WHERE lab_id = $1 AND status = 'booked') AS pending_bookings,
             (SELECT COUNT(*)::int FROM samples WHERE lab_id = $1 AND current_stage IN ('registered', 'collected', 'received', 'received_at_lab', 'processing')) AS samples_open,
             (SELECT COUNT(*)::int FROM results WHERE lab_id = $1 AND status IN ('draft', 'reviewed')) AS results_pending`,
          [labId]
        );
        const st = sRes.rows[0];
        alertsCount = 1;
        summary = `Daily Summary for ${labName}: ${st?.bookings_total || 0} total bookings (${st?.pending_bookings || 0} pending), ${st?.samples_open || 0} open specimens, ${st?.results_pending || 0} results awaiting QA sign-off.`;
        details = st || {};
      }

      const runRes = await scopedDb.query<{ id: string; created_at: string }>(
        `INSERT INTO automation_runs (lab_id, rule_id, rule_type, triggered_by, status, alerts_dispatched, summary, details)
         VALUES ($1, $2, $3, $4, 'completed', $5, $6, $7::jsonb)
         RETURNING id, created_at`,
        [labId, rule.id, rule.ruleType, actorUserId, alertsCount, summary, JSON.stringify(details)]
      );

      await scopedDb.query(
        `UPDATE automation_rules SET last_run_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [rule.id]
      );

      return {
        runId: runRes.rows[0].id,
        createdAt: runRes.rows[0].created_at,
        alertsDispatched: alertsCount,
        summary,
        details
      };
    }
  );

  // Dispatch notification to lead operators when actionable alerts are generated
  if (evalResult.alertsDispatched > 0) {
    const leadsRes = await db.query<{ user_id: string; full_name: string; email: string | null }>(
      `SELECT u.id AS user_id, u.full_name, u.email
       FROM memberships m
       JOIN users u ON u.id = m.user_id
       WHERE m.lab_id = $1 AND m.is_active = true AND m.sub_role IN ('lab_owner', 'lab_admin', 'lab_manager', 'qa_officer')
       LIMIT 3`,
      [labId]
    );
    for (const lead of leadsRes.rows) {
      await db.query(
        `INSERT INTO notifications (user_id, lab_id, event, title, message, channel, status)
         VALUES ($1, $2, 'booking_confirmed', $3, $4, 'in_app', 'sent')`,
        [lead.user_id, labId, `LabOS Alert: ${rule.name}`, evalResult.summary]
      );
      if (rule.channels.includes('email') && lead.email) {
        await getNotificationProvider().send({
          recipient: { userId: lead.user_id, name: lead.full_name, email: lead.email },
          event: 'booking_confirmed',
          title: `[${labName}] ${rule.name}`,
          message: evalResult.summary,
          channels: ['email']
        });
      }
    }
  }

  return evalResult;
}
