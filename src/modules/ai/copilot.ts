import { DBClient } from '../../db/client';
import { withTenantContext } from '../../db/rls';
import { LabPermission } from '../auth/rbac';
import { getAIProvider, getAIProviderStatus } from './index';
import { redactDirectIdentifiers } from './redaction';

export const AI_COPILOT_DISCLAIMER =
  'GOVERNANCE NOTICE: LabLink AI provides assistive operational insights grounded in authorized facility records. It does not independently diagnose patients or authorize clinical result release.';

export interface CopilotEvidenceItem {
  label: string;
  value: string;
  href: string;
}

export interface CopilotResponse {
  intent: string;
  provider: string;
  answer: string;
  evidence: CopilotEvidenceItem[];
  recommendations: string[];
  sourcesUsed: string[];
  governanceBlocked: boolean;
  disclaimer: string;
}

export interface CopilotSnapshot {
  labName: string;
  currencyCode: string;
  samples: {
    total: number;
    awaitingProcessing: number;
    registered: number;
    collected: number;
    received: number;
    processing: number;
    completed: number;
    rejectedOrRecollect: number;
  } | null;
  departments: Array<{
    code: string;
    name: string;
    activeBookings: number;
    pendingSamples: number;
  }>;
  turnaround: {
    resultsAwaitingValidation: number;
    criticalAwaitingValidation: number;
    longestTests: Array<{
      code: string;
      name: string;
      configuredSlaHours: number;
      avgActualHours: number | null;
      completedCount: number;
    }>;
  } | null;
  inventory: {
    lowStockItems: Array<{ sku: string; name: string; qty: number; min: number; unit: string }>;
    expiringOrExpired: Array<{ sku: string; name: string; expiryDate: string; isExpired: boolean }>;
  } | null;
  bookings: {
    total: number;
    pendingAcceptance: number;
    busiestDays: Array<{ date: string; count: number }>;
  } | null;
  finance: {
    netRevenueKobo: number;
    outstandingBalanceKobo: number;
    unreconciledCount: number;
  } | null;
}

export async function gatherAuthorizedCopilotSnapshot(params: {
  db: DBClient;
  labId: string;
  labName: string;
  currencyCode: string;
  permissions: LabPermission[];
  isPlatformAdmin: boolean;
}): Promise<CopilotSnapshot> {
  const { db, labId, labName, currencyCode, permissions, isPlatformAdmin } = params;
  const hasPerm = (p: LabPermission) => isPlatformAdmin || permissions.includes(p);

  const canSamples = hasPerm('lab:samples.read');
  const canBookings = hasPerm('lab:bookings.read');
  const canResults = hasPerm('lab:results.read') || hasPerm('lab:overview.read');
  const canInventory = hasPerm('lab:inventory.read');
  const canFinance = hasPerm('lab:finance.read');

  return await withTenantContext(
    db,
    isPlatformAdmin ? { isPlatformAdmin: true } : { labId },
    async (scopedDb) => {
      let samples: CopilotSnapshot['samples'] = null;
      if (canSamples || hasPerm('lab:overview.read')) {
        const sRes = await scopedDb.query<{
          total: number;
          registered: number;
          collected: number;
          received: number;
          processing: number;
          completed: number;
          rejected_or_rec: number;
        }>(
          `SELECT
             COUNT(*)::int AS total,
             COUNT(*) FILTER (WHERE current_stage = 'registered')::int AS registered,
             COUNT(*) FILTER (WHERE current_stage = 'collected')::int AS collected,
             COUNT(*) FILTER (WHERE current_stage IN ('received', 'received_at_lab'))::int AS received,
             COUNT(*) FILTER (WHERE current_stage = 'processing')::int AS processing,
             COUNT(*) FILTER (WHERE current_stage = 'completed')::int AS completed,
             COUNT(*) FILTER (WHERE current_stage IN ('rejected', 'recollection_requested'))::int AS rejected_or_rec
           FROM samples WHERE lab_id = $1`,
          [labId]
        );
        const s = sRes.rows[0];
        samples = {
          total: s?.total || 0,
          registered: s?.registered || 0,
          collected: s?.collected || 0,
          received: s?.received || 0,
          processing: s?.processing || 0,
          completed: s?.completed || 0,
          rejectedOrRecollect: s?.rejected_or_rec || 0,
          awaitingProcessing: (s?.registered || 0) + (s?.collected || 0) + (s?.received || 0)
        };
      }

      const deptRes = await scopedDb.query<{
        code: string;
        name: string;
        active_bookings: number;
        pending_samples: number;
      }>(
        `SELECT
           d.code,
           d.name,
           COUNT(DISTINCT b.id) FILTER (WHERE b.status NOT IN ('cancelled', 'results_ready'))::int AS active_bookings,
           COUNT(DISTINCT s.id) FILTER (WHERE s.current_stage IN ('registered', 'collected', 'received', 'received_at_lab', 'processing'))::int AS pending_samples
         FROM departments d
         LEFT JOIN bookings b ON b.assigned_department_id = d.id
         LEFT JOIN samples s ON s.department_id = d.id
         WHERE d.lab_id = $1 AND d.is_active = true
         GROUP BY d.id
         ORDER BY (COUNT(DISTINCT b.id) FILTER (WHERE b.status NOT IN ('cancelled', 'results_ready')) + COUNT(DISTINCT s.id) FILTER (WHERE s.current_stage IN ('registered', 'collected', 'received', 'received_at_lab', 'processing'))) DESC, d.name ASC`,
        [labId]
      );

      let turnaround: CopilotSnapshot['turnaround'] = null;
      if (canResults) {
        const resCounts = await scopedDb.query<{ awaiting_val: number; crit_awaiting: number }>(
          `SELECT
             COUNT(*) FILTER (WHERE status IN ('draft', 'reviewed'))::int AS awaiting_val,
             COUNT(*) FILTER (WHERE status IN ('draft', 'reviewed') AND COALESCE(critical_flag, false) = true)::int AS crit_awaiting
           FROM results WHERE lab_id = $1`,
          [labId]
        );
        const tatTests = await scopedDb.query<{
          code: string;
          name: string;
          sla_hours: number;
          avg_actual: number | null;
          completed_count: number;
        }>(
          `SELECT
             t.code,
             t.name,
             t.turnaround_hours::int AS sla_hours,
             ROUND(
               AVG(
                 CASE
                   WHEN r.status IN ('approved', 'amended') AND COALESCE(r.released_at, r.signed_at) IS NOT NULL
                   THEN GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(r.released_at, r.signed_at) - b.created_at)) / 3600.0)
                 END
               )::numeric,
               1
             )::float AS avg_actual,
             COUNT(r.id) FILTER (WHERE r.status IN ('approved', 'amended'))::int AS completed_count
           FROM tests t
           LEFT JOIN results r ON r.test_id = t.id AND r.lab_id = $1
           LEFT JOIN bookings b ON b.id = r.booking_id
           WHERE t.lab_id = $1 AND t.is_active = true
           GROUP BY t.id
           ORDER BY COALESCE(
             AVG(
               CASE
                 WHEN r.status IN ('approved', 'amended') AND COALESCE(r.released_at, r.signed_at) IS NOT NULL
                 THEN GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(r.released_at, r.signed_at) - b.created_at)) / 3600.0)
               END
             ),
             0
           ) DESC, t.turnaround_hours DESC
           LIMIT 5`,
          [labId]
        );
        turnaround = {
          resultsAwaitingValidation: resCounts.rows[0]?.awaiting_val || 0,
          criticalAwaitingValidation: resCounts.rows[0]?.crit_awaiting || 0,
          longestTests: tatTests.rows.map((r) => ({
            code: r.code,
            name: r.name,
            configuredSlaHours: r.sla_hours,
            avgActualHours: r.avg_actual,
            completedCount: r.completed_count
          }))
        };
      }

      let inventory: CopilotSnapshot['inventory'] = null;
      if (canInventory) {
        const lowRes = await scopedDb.query<{
          sku: string;
          name: string;
          qty: string;
          min: string;
          unit: string;
        }>(
          `SELECT sku, name, quantity_on_hand::text AS qty, minimum_threshold::text AS min, unit
           FROM inventory_items
           WHERE lab_id = $1 AND is_active = true AND quantity_on_hand <= minimum_threshold
           ORDER BY quantity_on_hand ASC LIMIT 8`,
          [labId]
        );
        const expRes = await scopedDb.query<{
          sku: string;
          name: string;
          expiry_date: string;
          is_expired: boolean;
        }>(
          `SELECT sku, name, expiry_date::text AS expiry_date, (expiry_date < CURRENT_DATE) AS is_expired
           FROM inventory_items
           WHERE lab_id = $1 AND is_active = true AND expiry_date IS NOT NULL AND expiry_date <= CURRENT_DATE + INTERVAL '30 days'
           ORDER BY expiry_date ASC LIMIT 8`,
          [labId]
        );
        inventory = {
          lowStockItems: lowRes.rows.map((i) => ({
            sku: i.sku,
            name: i.name,
            qty: Number(i.qty),
            min: Number(i.min),
            unit: i.unit
          })),
          expiringOrExpired: expRes.rows.map((e) => ({
            sku: e.sku,
            name: e.name,
            expiryDate: e.expiry_date,
            isExpired: Boolean(e.is_expired)
          }))
        };
      }

      let bookings: CopilotSnapshot['bookings'] = null;
      if (canBookings || hasPerm('lab:overview.read')) {
        const bRes = await scopedDb.query<{ total: number; pending: number }>(
          `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status = 'booked')::int AS pending
           FROM bookings WHERE lab_id = $1`,
          [labId]
        );
        const busyRes = await scopedDb.query<{ day: string; cnt: number }>(
          `SELECT scheduled_date::text AS day, COUNT(*)::int AS cnt
           FROM bookings
           WHERE lab_id = $1 AND status != 'cancelled'
           GROUP BY scheduled_date
           ORDER BY cnt DESC, scheduled_date DESC
           LIMIT 5`,
          [labId]
        );
        bookings = {
          total: bRes.rows[0]?.total || 0,
          pendingAcceptance: bRes.rows[0]?.pending || 0,
          busiestDays: busyRes.rows.map((d) => ({ date: d.day, count: d.cnt }))
        };
      }

      let finance: CopilotSnapshot['finance'] = null;
      if (canFinance) {
        const pRes = await scopedDb.query<{ gross: number; unrec: number }>(
          `SELECT
             COALESCE(SUM(amount_kobo) FILTER (WHERE status = 'successful'), 0)::bigint AS gross,
             COUNT(*) FILTER (WHERE status = 'successful' AND reconciled_at IS NULL)::int AS unrec
           FROM payments WHERE lab_id = $1`,
          [labId]
        );
        const rRes = await scopedDb.query<{ ref_total: number }>(
          `SELECT COALESCE(SUM(amount_kobo) FILTER (WHERE status = 'processed'), 0)::bigint AS ref_total
           FROM refunds WHERE lab_id = $1`,
          [labId]
        );
        const oRes = await scopedDb.query<{ out_kobo: number }>(
          `SELECT COALESCE(SUM(total_kobo), 0)::bigint AS out_kobo
           FROM bookings WHERE lab_id = $1 AND status != 'cancelled' AND COALESCE(payment_status, 'unpaid') NOT IN ('paid', 'refunded')`,
          [labId]
        );
        finance = {
          netRevenueKobo: Math.max(0, Number(pRes.rows[0]?.gross || 0) - Number(rRes.rows[0]?.ref_total || 0)),
          outstandingBalanceKobo: Number(oRes.rows[0]?.out_kobo || 0),
          unreconciledCount: pRes.rows[0]?.unrec || 0
        };
      }

      return {
        labName,
        currencyCode,
        samples,
        departments: deptRes.rows.map((d) => ({
          code: d.code,
          name: d.name,
          activeBookings: d.active_bookings,
          pendingSamples: d.pending_samples
        })),
        turnaround,
        inventory,
        bookings,
        finance
      };
    }
  );
}

export async function runOperationsCopilot(params: {
  db: DBClient;
  labId: string;
  labSlug: string;
  labName: string;
  currencyCode: string;
  permissions: LabPermission[];
  isPlatformAdmin: boolean;
  question: string;
}): Promise<CopilotResponse> {
  const cleanQ = redactDirectIdentifiers(params.question);
  const lower = cleanQ.toLowerCase();
  const status = getAIProviderStatus();

  // 1. Governance guard: forbid PHI leakage or autonomous medical decisions
  if (
    /(patient name|phone number|email address|patient.*address|diagnose|prescribe|auto.?approve|authorize.*result|sign.?off.*for me)/i.test(
      cleanQ
    )
  ) {
    return {
      intent: 'governance_blocked',
      provider: status.modelName,
      answer:
        'Access blocked by LabLink AI Governance: Operations Copilot aggregates anonymized operational metrics only. It never exposes individual patient identifiers (PHI), diagnoses patients, or authorizes clinical result release.',
      evidence: [],
      recommendations: [
        'Use authorized Booking or Result screens for patient-level records.',
        'Clinical result release must be executed by a licensed signatory.'
      ],
      sourcesUsed: ['ai_governance_policy'],
      governanceBlocked: true,
      disclaimer: AI_COPILOT_DISCLAIMER
    };
  }

  const snapshot = await gatherAuthorizedCopilotSnapshot(params);
  const slug = params.labSlug;

  // 2. Role-permission enforcement before answering restricted domains
  if (/(reagent|inventory|stock|expir|supplier|consumable|kit)/i.test(lower) && snapshot.inventory === null) {
    return {
      intent: 'permission_restricted_inventory',
      provider: status.modelName,
      answer:
        'Restricted: Your current LabOS role does not grant `lab:inventory.read` access, so reagent stock levels and expiry watchlists cannot be surfaced in this session.',
      evidence: [],
      recommendations: ['Request Inventory Read access from your Laboratory Owner or Administrator if required for your role.'],
      sourcesUsed: ['rbac_policy'],
      governanceBlocked: true,
      disclaimer: AI_COPILOT_DISCLAIMER
    };
  }

  if (/(revenue|finance|money|payout|refund|outstanding|balance|reconcil|ngn)/i.test(lower) && snapshot.finance === null) {
    return {
      intent: 'permission_restricted_finance',
      provider: status.modelName,
      answer:
        'Restricted: Your current LabOS role does not grant `lab:finance.read` access, so revenue summaries and receivables are strictly withheld.',
      evidence: [],
      recommendations: ['Contact your Finance Officer or Laboratory Owner for financial reporting.'],
      sourcesUsed: ['rbac_policy'],
      governanceBlocked: true,
      disclaimer: AI_COPILOT_DISCLAIMER
    };
  }

  // 3. Deterministic SQL-grounded intent routing & response synthesis
  let intent = 'general_operations';
  let answer = '';
  const evidence: CopilotEvidenceItem[] = [];
  const recommendations: string[] = [];
  const sourcesUsed: string[] = [];

  if (/(sample|awaiting|processing|specimen|backlog)/i.test(lower) && snapshot.samples) {
    intent = 'samples_backlog';
    sourcesUsed.push('samples');
    const s = snapshot.samples;
    answer = `${snapshot.labName} currently has ${s.awaitingProcessing} specimen(s) awaiting bench processing (${s.registered} registered, ${s.collected} collected, ${s.received} received at lab), plus ${s.processing} actively processing and ${s.completed} completed awaiting QA/release.`;
    evidence.push(
      { label: 'Awaiting Processing', value: String(s.awaitingProcessing), href: `/lab/${slug}/samples` },
      { label: 'In Processing', value: String(s.processing), href: `/lab/${slug}/samples` },
      { label: 'Completed Bench', value: String(s.completed), href: `/lab/${slug}/samples` }
    );
    if (s.rejectedOrRecollect > 0) {
      recommendations.push(`Follow up on ${s.rejectedOrRecollect} rejected or recollection-requested specimen(s).`);
    }
    if (s.awaitingProcessing > 0) {
      recommendations.push('Prioritize check-in and accessioning for registered/collected specimens in the Samples workbench.');
    }
  } else if (/(department|workload|busiest.*dept|pending.*workload|unit)/i.test(lower)) {
    intent = 'department_workload';
    sourcesUsed.push('departments', 'bookings', 'samples');
    const top = snapshot.departments[0];
    if (!top) {
      answer = 'No active diagnostic departments are configured yet for this facility.';
    } else {
      const topScore = top.activeBookings + top.pendingSamples;
      answer =
        topScore === 0
          ? `All ${snapshot.departments.length} active departments currently show 0 pending workload items.`
          : `${top.name} (${top.code}) currently has the highest pending workload with ${top.activeBookings} active booking(s) and ${top.pendingSamples} open specimen(s).`;
      snapshot.departments.slice(0, 4).forEach((d) => {
        evidence.push({
          label: `${d.name} (${d.code})`,
          value: `${d.activeBookings} bookings · ${d.pendingSamples} samples`,
          href: `/lab/${slug}/bookings`
        });
      });
      if (topScore > 0) {
        recommendations.push(`Allocate bench scientist coverage to ${top.name} to clear open workload.`);
      }
    }
  } else if (/(turnaround|tat|slowest|longest.*test|sla)/i.test(lower) && snapshot.turnaround) {
    intent = 'turnaround_analysis';
    sourcesUsed.push('tests', 'results', 'bookings');
    const longest = snapshot.turnaround.longestTests;
    if (longest.length === 0) {
      answer = 'No active tests found in the laboratory catalog yet.';
    } else {
      const leader = longest[0];
      answer =
        leader.avgActualHours !== null
          ? `Based on completed reports, ${leader.name} (${leader.code}) shows the longest actual turnaround averaging ${leader.avgActualHours} hrs (configured SLA: ${leader.configuredSlaHours} hrs across ${leader.completedCount} completed test(s)).`
          : `No completed timestamped reports exist yet to compute actual historical turnaround; by configured SLA, ${leader.name} (${leader.code}) has the longest window at ${leader.configuredSlaHours} hrs.`;
      longest.slice(0, 4).forEach((t) => {
        evidence.push({
          label: `${t.code} · ${t.name}`,
          value: t.avgActualHours !== null ? `${t.avgActualHours}h actual (SLA ${t.configuredSlaHours}h)` : `${t.configuredSlaHours}h SLA`,
          href: `/lab/${slug}/catalog`
        });
      });
      recommendations.push('Review batch scheduling or analyzer throughput for high-SLA panels.');
    }
  } else if (/(reagent|inventory|expir|low.?stock|consumable|supply|kit)/i.test(lower) && snapshot.inventory) {
    intent = 'inventory_expiry';
    sourcesUsed.push('inventory_items');
    const inv = snapshot.inventory;
    answer = `Inventory check for ${snapshot.labName}: ${inv.lowStockItems.length} SKU(s) are at or below minimum stock thresholds, and ${inv.expiringOrExpired.length} lot(s) are expired or expiring within 30 days.`;
    inv.lowStockItems.slice(0, 3).forEach((i) => {
      evidence.push({
        label: `Low Stock: ${i.name}`,
        value: `${i.qty} / min ${i.min} ${i.unit}`,
        href: `/lab/${slug}/inventory`
      });
    });
    inv.expiringOrExpired.slice(0, 3).forEach((e) => {
      evidence.push({
        label: `${e.isExpired ? 'EXPIRED' : 'Expiring'}: ${e.name}`,
        value: e.expiryDate,
        href: `/lab/${slug}/inventory`
      });
    });
    if (inv.lowStockItems.length > 0) recommendations.push('Issue purchase restock orders for low-stock SKUs immediately.');
    if (inv.expiringOrExpired.length > 0) recommendations.push('Quarantine expired lots via Expired Write-off and prioritize near-expiry kits.');
  } else if (/(busiest|busy day|peak|volume|month|booking.*trend)/i.test(lower) && snapshot.bookings) {
    intent = 'busiest_days';
    sourcesUsed.push('bookings');
    const busy = snapshot.bookings.busiestDays;
    answer =
      busy.length === 0
        ? `No non-cancelled bookings have been scheduled yet (${snapshot.bookings.total} total bookings).`
        : `Across ${snapshot.bookings.total} total bookings, the peak scheduled date was ${busy[0].date} with ${busy[0].count} booking(s).`;
    busy.slice(0, 4).forEach((b) => {
      evidence.push({
        label: `Date ${b.date}`,
        value: `${b.count} booking${b.count === 1 ? '' : 's'}`,
        href: `/lab/${slug}/bookings`
      });
    });
    recommendations.push('Align phlebotomy dispatch slots with peak scheduled mornings.');
  } else if (/(finance|revenue|outstanding|unreconcil|money|balance|cash)/i.test(lower) && snapshot.finance) {
    intent = 'finance_summary';
    sourcesUsed.push('payments', 'bookings', 'refunds');
    const f = snapshot.finance;
    const sym = snapshot.currencyCode === 'NGN' ? '₦' : `${snapshot.currencyCode} `;
    answer = `Financial snapshot: Net collected revenue is ${sym}${(f.netRevenueKobo / 100).toLocaleString()}, with ${sym}${(
      f.outstandingBalanceKobo / 100
    ).toLocaleString()} in outstanding unpaid bookings and ${f.unreconciledCount} successful transaction(s) awaiting reconciliation.`;
    evidence.push(
      { label: 'Net Revenue', value: `${sym}${(f.netRevenueKobo / 100).toLocaleString()}`, href: `/lab/${slug}/finance` },
      { label: 'Outstanding Receivables', value: `${sym}${(f.outstandingBalanceKobo / 100).toLocaleString()}`, href: `/lab/${slug}/finance` },
      { label: 'Unreconciled Settlements', value: String(f.unreconciledCount), href: `/lab/${slug}/finance` }
    );
    if (f.unreconciledCount > 0) recommendations.push('Reconcile pending Paystack and POS settlement batches in Finance.');
  } else {
    intent = 'attention_areas';
    sourcesUsed.push('bookings', 'samples', 'results');
    if (snapshot.inventory) sourcesUsed.push('inventory_items');
    if (snapshot.finance) sourcesUsed.push('payments');

    const pendingBk = snapshot.bookings?.pendingAcceptance ?? 0;
    const awaitingSamples = snapshot.samples?.awaitingProcessing ?? 0;
    const awaitingVal = snapshot.turnaround?.resultsAwaitingValidation ?? 0;
    const critVal = snapshot.turnaround?.criticalAwaitingValidation ?? 0;
    const invAlerts = snapshot.inventory
      ? snapshot.inventory.lowStockItems.length + snapshot.inventory.expiringOrExpired.length
      : null;

    const highlights: string[] = [];
    if (critVal > 0) highlights.push(`${critVal} critical result(s) awaiting urgent QA validation`);
    if (pendingBk > 0) highlights.push(`${pendingBk} incoming booking(s) pending acceptance`);
    if (awaitingSamples > 0) highlights.push(`${awaitingSamples} specimen(s) awaiting bench processing`);
    if (awaitingVal > 0) highlights.push(`${awaitingVal} total result(s) awaiting QA sign-off`);
    if (invAlerts && invAlerts > 0) highlights.push(`${invAlerts} inventory low-stock/expiry warning(s)`);

    answer =
      highlights.length === 0
        ? `${snapshot.labName} operational queues are currently clear with zero urgent bottlenecks detected.`
        : `Priority operational areas for ${snapshot.labName}: ${highlights.join('; ')}.`;

    evidence.push(
      { label: 'Pending Bookings', value: String(pendingBk), href: `/lab/${slug}/bookings` },
      { label: 'Samples Awaiting Bench', value: String(awaitingSamples), href: `/lab/${slug}/samples` },
      { label: 'Results Awaiting Sign-Off', value: String(awaitingVal), href: `/lab/${slug}/results` }
    );
    if (invAlerts !== null) {
      evidence.push({ label: 'Inventory Alerts', value: String(invAlerts), href: `/lab/${slug}/inventory` });
    }
    if (critVal > 0) recommendations.push('Immediately review critical-flagged results with an authorized QA officer or clinical approver.');
    if (pendingBk > 0) recommendations.push('Accept pending bookings and assign departments in the Bookings Desk.');
  }

  // 4. Optional live LLM enrichment when OpenAI / Gemini key is configured in environment
  if (status.isLiveExternal) {
    try {
      const llm = getAIProvider();
      const groundedPrompt =
        `Answer the laboratory operator's question concisely in 2-4 sentences using ONLY the exact anonymized JSON metrics below.\n` +
        `NEVER mention patient names or invent metrics not present.\n` +
        `Question: ${cleanQ}\n` +
        `Metrics JSON: ${JSON.stringify(snapshot)}`;
      const llmReply = (await llm.complete(groundedPrompt, { temperature: 0.1, maxTokens: 350 })).trim();
      if (llmReply && llmReply.length > 15) {
        answer = redactDirectIdentifiers(llmReply);
      }
    } catch {
      // Safe fallback to deterministic SQL-grounded summary
    }
  }

  return {
    intent,
    provider: status.modelName,
    answer,
    evidence,
    recommendations,
    sourcesUsed: Array.from(new Set(sourcesUsed)),
    governanceBlocked: false,
    disclaimer: AI_COPILOT_DISCLAIMER
  };
}
