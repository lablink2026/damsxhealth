import { DBClient } from '../../db/client';
import { withTenantContext } from '../../db/rls';
import { LabPermission } from '../auth/rbac';

export async function buildOperationalAndPredictiveIntelligence(params: {
  db: DBClient;
  labId: string;
  permissions: LabPermission[];
  isPlatformAdmin: boolean;
}) {
  const { db, labId, permissions, isPlatformAdmin } = params;
  const hasPerm = (p: LabPermission) => isPlatformAdmin || permissions.includes(p);
  const canFinance = hasPerm('lab:finance.read');
  const canInventory = hasPerm('lab:inventory.read');

  return await withTenantContext(
    db,
    isPlatformAdmin ? { isPlatformAdmin: true } : { labId },
    async (scopedDb) => {
      // 1. Turnaround-Time Analysis per Test
      const tatRes = await scopedDb.query<{
        code: string;
        name: string;
        sla_hours: number;
        completed_count: number;
        avg_hours: number | null;
        min_hours: number | null;
        max_hours: number | null;
        within_sla_count: number;
      }>(
        `SELECT
           t.code,
           t.name,
           t.turnaround_hours::int AS sla_hours,
           COUNT(r.id) FILTER (WHERE r.status IN ('approved', 'amended'))::int AS completed_count,
           ROUND(
             AVG(
               CASE
                 WHEN r.status IN ('approved', 'amended') AND COALESCE(r.released_at, r.signed_at) IS NOT NULL
                 THEN GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(r.released_at, r.signed_at) - b.created_at)) / 3600.0)
               END
             )::numeric,
             1
           )::float AS avg_hours,
           ROUND(
             MIN(
               CASE
                 WHEN r.status IN ('approved', 'amended') AND COALESCE(r.released_at, r.signed_at) IS NOT NULL
                 THEN GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(r.released_at, r.signed_at) - b.created_at)) / 3600.0)
               END
             )::numeric,
             1
           )::float AS min_hours,
           ROUND(
             MAX(
               CASE
                 WHEN r.status IN ('approved', 'amended') AND COALESCE(r.released_at, r.signed_at) IS NOT NULL
                 THEN GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(r.released_at, r.signed_at) - b.created_at)) / 3600.0)
               END
             )::numeric,
             1
           )::float AS max_hours,
           COUNT(r.id) FILTER (
             WHERE r.status IN ('approved', 'amended')
               AND COALESCE(r.released_at, r.signed_at) IS NOT NULL
               AND (EXTRACT(EPOCH FROM (COALESCE(r.released_at, r.signed_at) - b.created_at)) / 3600.0) <= t.turnaround_hours
           )::int AS within_sla_count
         FROM tests t
         LEFT JOIN results r ON r.test_id = t.id AND r.lab_id = $1
         LEFT JOIN bookings b ON b.id = r.booking_id
         WHERE t.lab_id = $1 AND t.is_active = true
         GROUP BY t.id
         HAVING COUNT(r.id) FILTER (WHERE r.status IN ('approved', 'amended')) > 0
         ORDER BY avg_hours DESC NULLS LAST
         LIMIT 12`,
        [labId]
      );

      // 2. Department Performance & Workload Distribution
      const deptPerfRes = await scopedDb.query<{
        id: string;
        code: string;
        name: string;
        total_bookings: number;
        completed_bookings: number;
        active_backlog: number;
        samples_total: number;
        rejected_samples: number;
      }>(
        `SELECT
           d.id,
           d.code,
           d.name,
           COUNT(DISTINCT b.id) FILTER (WHERE b.status != 'cancelled')::int AS total_bookings,
           COUNT(DISTINCT b.id) FILTER (WHERE b.status = 'results_ready')::int AS completed_bookings,
           COUNT(DISTINCT b.id) FILTER (WHERE b.status NOT IN ('cancelled', 'results_ready'))::int AS active_backlog,
           COUNT(DISTINCT s.id)::int AS samples_total,
           COUNT(DISTINCT s.id) FILTER (WHERE s.current_stage IN ('rejected', 'recollection_requested'))::int AS rejected_samples
         FROM departments d
         LEFT JOIN bookings b ON b.assigned_department_id = d.id
         LEFT JOIN samples s ON s.department_id = d.id
         WHERE d.lab_id = $1 AND d.is_active = true
         GROUP BY d.id
         ORDER BY total_bookings DESC, d.name ASC`,
        [labId]
      );

      // 3. Booking & Revenue Trend Analysis (by scheduled date)
      const trendRes = await scopedDb.query<{
        day: string;
        bookings_count: number;
        walk_in_count: number;
        home_count: number;
        revenue_kobo: number;
      }>(
        `SELECT
           b.scheduled_date::text AS day,
           COUNT(*)::int AS bookings_count,
           COUNT(*) FILTER (WHERE b.collection_type = 'walk_in')::int AS walk_in_count,
           COUNT(*) FILTER (WHERE b.collection_type = 'home_collection')::int AS home_count,
           COALESCE(SUM(b.total_kobo) FILTER (WHERE b.status != 'cancelled'), 0)::bigint AS revenue_kobo
         FROM bookings b
         WHERE b.lab_id = $1
         GROUP BY b.scheduled_date
         ORDER BY b.scheduled_date DESC
         LIMIT 14`,
        [labId]
      );

      // 4. Sample Rejection Patterns
      const rejRes = await scopedDb.query<{
        total_samples: number;
        rejected_count: number;
        recollection_count: number;
      }>(
        `SELECT
           COUNT(*)::int AS total_samples,
           COUNT(*) FILTER (WHERE current_stage = 'rejected')::int AS rejected_count,
           COUNT(*) FILTER (WHERE current_stage = 'recollection_requested' OR COALESCE(recollection_count, 0) > 0)::int AS recollection_count
         FROM samples WHERE lab_id = $1`,
        [labId]
      );

      const rejReasonsRes = await scopedDb.query<{
        reason: string;
        dept_name: string | null;
        occurrences: number;
      }>(
        `SELECT
           COALESCE(s.rejection_reason, 'Unspecified specimen exception') AS reason,
           d.name AS dept_name,
           COUNT(*)::int AS occurrences
         FROM samples s
         LEFT JOIN departments d ON d.id = s.department_id
         WHERE s.lab_id = $1 AND (s.current_stage IN ('rejected', 'recollection_requested') OR s.rejection_reason IS NOT NULL)
         GROUP BY s.rejection_reason, d.name
         ORDER BY occurrences DESC
         LIMIT 10`,
        [labId]
      );

      // 5. Operational Bottleneck Stage Lags (computed from real timestamps)
      const lagRes = await scopedDb.query<{
        avg_accept_hours: number | null;
        avg_accession_hours: number | null;
        avg_qa_release_hours: number | null;
      }>(
        `SELECT
           ROUND(
             AVG(CASE WHEN accepted_at IS NOT NULL THEN GREATEST(0, EXTRACT(EPOCH FROM (accepted_at - created_at)) / 3600.0) END)::numeric,
             1
           )::float AS avg_accept_hours,
           ROUND(
             AVG(CASE WHEN received_at IS NOT NULL AND collected_at IS NOT NULL THEN GREATEST(0, EXTRACT(EPOCH FROM (received_at - collected_at)) / 3600.0) END)::numeric,
             1
           )::float AS avg_accession_hours,
           ROUND(
             AVG(CASE WHEN released_at IS NOT NULL AND entered_at IS NOT NULL THEN GREATEST(0, EXTRACT(EPOCH FROM (released_at - entered_at)) / 3600.0) END)::numeric,
             1
           )::float AS avg_qa_release_hours
         FROM (
           SELECT b.created_at, b.accepted_at, NULL::timestamptz AS collected_at, NULL::timestamptz AS received_at, NULL::timestamptz AS entered_at, NULL::timestamptz AS released_at
           FROM bookings b WHERE b.lab_id = $1
           UNION ALL
           SELECT NULL, NULL, s.collected_at, s.received_at, NULL, NULL
           FROM samples s WHERE s.lab_id = $1
           UNION ALL
           SELECT NULL, NULL, NULL, NULL, r.entered_at, r.released_at
           FROM results r WHERE r.lab_id = $1
         ) combined`,
        [labId]
      );

      // 6. Delayed TAT Risk Watchlist (open orders >= 75% of SLA)
      const delayRiskRes = await scopedDb.query<{
        booking_id: string;
        reference: string;
        status: string;
        test_code: string;
        test_name: string;
        sla_hours: number;
        elapsed_hours: number;
      }>(
        `SELECT
           b.id AS booking_id,
           b.reference,
           b.status,
           t.code AS test_code,
           t.name AS test_name,
           t.turnaround_hours::int AS sla_hours,
           ROUND((EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - b.created_at)) / 3600.0)::numeric, 1)::float AS elapsed_hours
         FROM bookings b
         JOIN booking_items bi ON bi.booking_id = b.id
         JOIN tests t ON t.id = bi.test_id
         WHERE b.lab_id = $1
           AND b.status NOT IN ('cancelled', 'results_ready')
           AND (EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - b.created_at)) / 3600.0) >= (t.turnaround_hours * 0.75)
         ORDER BY (EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - b.created_at)) / 3600.0) / GREATEST(1, t.turnaround_hours) DESC
         LIMIT 10`,
        [labId]
      );

      // 7. Inventory Consumption & Statistical Depletion Forecast (strictly gated by lab:inventory.read)
      let inventoryIntelligence: Record<string, any> | null = null;
      if (canInventory) {
        const itemsRes = await scopedDb.query<{
          id: string;
          sku: string;
          name: string;
          unit: string;
          quantity_on_hand: string;
          minimum_threshold: string;
          reorder_quantity: string;
          lead_time_days: number | null;
          linked_test_code: string | null;
        }>(
          `SELECT i.id, i.sku, i.name, i.unit, i.quantity_on_hand::text,
                  i.minimum_threshold::text, i.reorder_quantity::text,
                  sup.lead_time_days, i.linked_test_code
           FROM inventory_items i
           LEFT JOIN suppliers sup ON sup.id = i.supplier_id
           WHERE i.lab_id = $1 AND i.is_active = true
           ORDER BY i.name ASC`,
          [labId]
        );

        const consRes = await scopedDb.query<{
          item_id: string;
          consumption_events: number;
          total_consumed: string;
          first_consumption_at: string | null;
          last_consumption_at: string | null;
        }>(
          `SELECT
             item_id,
             COUNT(*)::int AS consumption_events,
             COALESCE(SUM(ABS(quantity_delta)), 0)::text AS total_consumed,
             MIN(created_at)::text AS first_consumption_at,
             MAX(created_at)::text AS last_consumption_at
           FROM stock_movements
           WHERE lab_id = $1
             AND movement_type IN ('consumption', 'expired_writeoff')
             AND created_at >= CURRENT_TIMESTAMP - INTERVAL '30 days'
           GROUP BY item_id`,
          [labId]
        );

        const consMap = new Map(consRes.rows.map((c) => [c.item_id, c]));

        const forecasts = itemsRes.rows.map((item) => {
          const onHand = Number(item.quantity_on_hand);
          const min = Number(item.minimum_threshold);
          const leadDays = item.lead_time_days ?? 5;
          const cons = consMap.get(item.id);
          const events = cons?.consumption_events || 0;
          const totalConsumed = Number(cons?.total_consumed || 0);

          if (events < 2 || totalConsumed <= 0 || !cons?.first_consumption_at) {
            return {
              itemId: item.id,
              sku: item.sku,
              name: item.name,
              unit: item.unit,
              quantityOnHand: onHand,
              minimumThreshold: min,
              leadTimeDays: leadDays,
              consumptionEvents30d: events,
              totalConsumed30d: totalConsumed,
              dailyBurnRate: null,
              estimatedDaysRemaining: null,
              predictedDepletionDate: null,
              reorderUrgency: onHand <= min ? 'below_minimum' : 'insufficient_history',
              confidence: 'insufficient_data' as const,
              explanation:
                'Insufficient historical consumption logs (requires >= 2 usage movements) to project reliable statistical depletion.'
            };
          }

          const spanMs = Math.max(86400000, Date.now() - new Date(cons.first_consumption_at).getTime());
          const spanDays = Math.max(1, spanMs / 86400000);
          const dailyBurnRate = Number((totalConsumed / spanDays).toFixed(3));
          const estimatedDaysRemaining = Math.max(0, Math.round(onHand / dailyBurnRate));
          const depDate = new Date(Date.now() + estimatedDaysRemaining * 86400000).toISOString().slice(0, 10);

          let reorderUrgency = 'healthy';
          if (onHand <= min || estimatedDaysRemaining <= leadDays) {
            reorderUrgency = 'reorder_now';
          } else if (estimatedDaysRemaining <= leadDays + 14) {
            reorderUrgency = 'plan_restock';
          }

          return {
            itemId: item.id,
            sku: item.sku,
            name: item.name,
            unit: item.unit,
            quantityOnHand: onHand,
            minimumThreshold: min,
            leadTimeDays: leadDays,
            consumptionEvents30d: events,
            totalConsumed30d: totalConsumed,
            dailyBurnRate,
            estimatedDaysRemaining,
            predictedDepletionDate: depDate,
            reorderUrgency,
            confidence: events >= 3 ? ('statistical_moving_avg' as const) : ('early_trend' as const),
            explanation: `Moving average: ~${dailyBurnRate} ${item.unit}/day across ${events} logged movements over ${Math.round(spanDays)} day(s).`
          };
        });

        inventoryIntelligence = {
          forecasts,
          adequateForecastCount: forecasts.filter((f) => f.confidence !== 'insufficient_data').length,
          insufficientDataCount: forecasts.filter((f) => f.confidence === 'insufficient_data').length
        };
      }

      // 8. Equipment Maintenance Schedule
      const equipRes = await scopedDb.query<{
        id: string;
        name: string;
        model: string | null;
        serial_number: string;
        department_id: string | null;
        department_name: string | null;
        last_service_date: string | null;
        maintenance_interval_days: number;
        next_due_date: string | null;
        status: string;
        notes: string | null;
      }>(
        `SELECT e.id, e.name, e.model, e.serial_number, e.department_id, d.name AS department_name,
                e.last_service_date::text, e.maintenance_interval_days, e.next_due_date::text,
                e.status, e.notes
         FROM equipment_assets e
         LEFT JOIN departments d ON d.id = e.department_id
         WHERE e.lab_id = $1
         ORDER BY e.next_due_date ASC NULLS LAST`,
        [labId]
      );

      const todayIso = new Date().toISOString().slice(0, 10);
      const soonIso = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);

      const equipment = equipRes.rows.map((e) => {
        let computedStatus = e.status;
        if (e.status !== 'maintenance' && e.next_due_date) {
          if (e.next_due_date < todayIso) computedStatus = 'overdue';
          else if (e.next_due_date <= soonIso) computedStatus = 'due_soon';
          else computedStatus = 'operational';
        }
        return {
          id: e.id,
          name: e.name,
          model: e.model,
          serialNumber: e.serial_number,
          departmentId: e.department_id,
          departmentName: e.department_name,
          lastServiceDate: e.last_service_date,
          maintenanceIntervalDays: e.maintenance_interval_days,
          nextDueDate: e.next_due_date,
          status: computedStatus,
          notes: e.notes
        };
      });

      // 9. Expected Workload Forecasting (Honest Historical Sufficiency Check)
      const distinctDays = trendRes.rows.length;
      const avgDailyVolume =
        distinctDays > 0
          ? Number(
              (trendRes.rows.reduce((sum, r) => sum + r.bookings_count, 0) / distinctDays).toFixed(1)
            )
          : 0;

      const upcomingScheduledRes = await scopedDb.query<{ day: string; scheduled_count: number }>(
        `SELECT scheduled_date::text AS day, COUNT(*)::int AS scheduled_count
         FROM bookings
         WHERE lab_id = $1 AND status != 'cancelled' AND scheduled_date >= CURRENT_DATE
         GROUP BY scheduled_date
         ORDER BY scheduled_date ASC
         LIMIT 7`,
        [labId]
      );

      const rej = rejRes.rows[0];
      const totalSmp = rej?.total_samples || 0;
      const totalRejEvents = (rej?.rejected_count || 0) + (rej?.recollection_count || 0);

      return {
        operational: {
          turnaroundByTest: tatRes.rows.map((t) => ({
            code: t.code,
            name: t.name,
            configuredSlaHours: t.sla_hours,
            completedCount: t.completed_count,
            avgHours: t.avg_hours,
            minHours: t.min_hours,
            maxHours: t.max_hours,
            withinSlaPct: t.completed_count > 0 ? Math.round((t.within_sla_count / t.completed_count) * 100) : null
          })),
          departmentPerformance: deptPerfRes.rows.map((d) => ({
            id: d.id,
            code: d.code,
            name: d.name,
            totalBookings: d.total_bookings,
            completedBookings: d.completed_bookings,
            activeBacklog: d.active_backlog,
            samplesTotal: d.samples_total,
            rejectedSamples: d.rejected_samples,
            completionRatePct:
              d.total_bookings > 0 ? Math.round((d.completed_bookings / d.total_bookings) * 100) : null
          })),
          trends: [...trendRes.rows].reverse().map((r) => ({
            date: r.day,
            bookings: r.bookings_count,
            walkIn: r.walk_in_count,
            homeCollection: r.home_count,
            revenueKobo: canFinance ? Number(r.revenue_kobo) : null
          })),
          rejectionAnalytics: {
            totalSamples: totalSmp,
            rejectedCount: rej?.rejected_count || 0,
            recollectionCount: rej?.recollection_count || 0,
            rejectionRatePct: totalSmp > 0 ? Number(((totalRejEvents / totalSmp) * 100).toFixed(1)) : 0,
            topReasons: rejReasonsRes.rows.map((r) => ({
              reason: r.reason,
              departmentName: r.dept_name,
              count: r.occurrences
            }))
          },
          bottleneckLags: {
            avgAcceptanceHours: lagRes.rows[0]?.avg_accept_hours ?? null,
            avgAccessionHours: lagRes.rows[0]?.avg_accession_hours ?? null,
            avgQaReleaseHours: lagRes.rows[0]?.avg_qa_release_hours ?? null
          }
        },
        predictive: {
          inventoryForecasts: inventoryIntelligence,
          workloadForecast: {
            historicalDaysObserved: distinctDays,
            avgDailyVolume,
            dataSufficiency: distinctDays >= 7 ? 'adequate' : distinctDays >= 3 ? 'emerging' : 'insufficient',
            note:
              distinctDays >= 7
                ? `Statistical daily baseline (${avgDailyVolume} bookings/day) derived from ${distinctDays} recorded operating days.`
                : `Limited multi-day history (${distinctDays} day(s) recorded). Showing confirmed upcoming schedule without seasonal extrapolation.`,
            upcomingScheduled: upcomingScheduledRes.rows.map((u) => ({
              date: u.day,
              confirmedCount: u.scheduled_count
            }))
          },
          delayedTurnaroundRisks: delayRiskRes.rows.map((d) => ({
            bookingId: d.booking_id,
            reference: d.reference,
            status: d.status,
            testCode: d.test_code,
            testName: d.test_name,
            slaHours: d.sla_hours,
            elapsedHours: d.elapsed_hours,
            riskLevel: d.elapsed_hours >= d.sla_hours ? 'sla_breached' : 'at_risk'
          })),
          equipmentMaintenance: equipment
        }
      };
    }
  );
}
