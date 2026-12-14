import { NextRequest, NextResponse } from 'next/server';
import { withTenantContext } from '@/db/rls';
import { resolveTenantAccess } from '@/modules/tenancy/service';

export async function GET(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:overview.read');
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, permissions, isPlatformAdmin } = access;
  const canReadFinance = isPlatformAdmin || permissions.includes('lab:finance.read');
  const canReadInventory = isPlatformAdmin || permissions.includes('lab:inventory.read');
  const canReadBookings = isPlatformAdmin || permissions.includes('lab:bookings.read');

  try {
    const data = await withTenantContext(
      db,
      isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
      async (scopedDb) => {
        // 1. Booking metrics from real DB records
        const bookingStatsRes = await scopedDb.query<{
          total_bookings: number;
          pending_bookings: number;
          confirmed_bookings: number;
          collector_assigned_bookings: number;
          sample_collected_bookings: number;
          processing_bookings: number;
          results_ready_bookings: number;
          cancelled_bookings: number;
        }>(
          `SELECT
             COUNT(*)::int AS total_bookings,
             COUNT(*) FILTER (WHERE status = 'booked')::int AS pending_bookings,
             COUNT(*) FILTER (WHERE status = 'confirmed')::int AS confirmed_bookings,
             COUNT(*) FILTER (WHERE status = 'collector_assigned')::int AS collector_assigned_bookings,
             COUNT(*) FILTER (WHERE status = 'sample_collected')::int AS sample_collected_bookings,
             COUNT(*) FILTER (WHERE status = 'processing')::int AS processing_bookings,
             COUNT(*) FILTER (WHERE status = 'results_ready')::int AS results_ready_bookings,
             COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled_bookings
           FROM bookings
           WHERE lab_id = $1`,
          [lab.id]
        );

        // 2. Sample metrics from real DB records
        const sampleStatsRes = await scopedDb.query<{
          total_samples: number;
          samples_collected: number;
          samples_received: number;
          samples_processing: number;
          samples_stored: number;
        }>(
          `SELECT
             COUNT(*)::int AS total_samples,
             COUNT(*) FILTER (WHERE current_stage IN ('registered', 'collected'))::int AS samples_collected,
             COUNT(*) FILTER (WHERE current_stage IN ('received', 'received_at_lab'))::int AS samples_received,
             COUNT(*) FILTER (WHERE current_stage = 'processing')::int AS samples_processing,
             COUNT(*) FILTER (WHERE current_stage IN ('completed', 'validated', 'released', 'stored'))::int AS samples_stored
           FROM samples
           WHERE lab_id = $1`,
          [lab.id]
        );

        // 3. Results & real Turnaround Time (TAT) statistics
        const resultStatsRes = await scopedDb.query<{
          results_awaiting_validation: number;
          completed_tests: number;
          avg_tat_hours: number | null;
          within_sla_count: number;
        }>(
          `SELECT
             COUNT(*) FILTER (WHERE r.status IN ('draft', 'reviewed'))::int AS results_awaiting_validation,
             COUNT(*) FILTER (WHERE r.status IN ('approved', 'amended'))::int AS completed_tests,
             ROUND(
               AVG(
                 CASE
                   WHEN r.status IN ('approved', 'amended') AND COALESCE(r.released_at, r.signed_at) IS NOT NULL
                   THEN GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(r.released_at, r.signed_at) - b.created_at)) / 3600.0)
                 END
               )::numeric,
               1
             )::float AS avg_tat_hours,
             COUNT(*) FILTER (
               WHERE r.status IN ('approved', 'amended')
                 AND COALESCE(r.released_at, r.signed_at) IS NOT NULL
                 AND (EXTRACT(EPOCH FROM (COALESCE(r.released_at, r.signed_at) - b.created_at)) / 3600.0) <= COALESCE(t.turnaround_hours, 24)
             )::int AS within_sla_count
           FROM results r
           JOIN bookings b ON b.id = r.booking_id
           LEFT JOIN tests t ON t.id = r.test_id
           WHERE r.lab_id = $1`,
          [lab.id]
        );

        // 4. Financial & payment summary (scoped strictly to finance-authorized roles)
        let financeSummary: Record<string, any> | null = null;
        if (canReadFinance) {
          const payRes = await scopedDb.query<{
            gross_revenue_kobo: number;
            reconciled_revenue_kobo: number;
            successful_count: number;
            unreconciled_count: number;
          }>(
            `SELECT
               COALESCE(SUM(amount_kobo) FILTER (WHERE status IN ('successful', 'refunded')), 0)::bigint AS gross_revenue_kobo,
               COALESCE(SUM(amount_kobo) FILTER (WHERE status = 'successful' AND reconciled_at IS NOT NULL), 0)::bigint AS reconciled_revenue_kobo,
               COUNT(*) FILTER (WHERE status = 'successful')::int AS successful_count,
               COUNT(*) FILTER (WHERE status = 'successful' AND reconciled_at IS NULL)::int AS unreconciled_count
             FROM payments
             WHERE lab_id = $1`,
            [lab.id]
          );

          const outRes = await scopedDb.query<{
            outstanding_kobo: number;
            unpaid_bookings_count: number;
          }>(
            `SELECT
               COALESCE(SUM(total_kobo), 0)::bigint AS outstanding_kobo,
               COUNT(*)::int AS unpaid_bookings_count
             FROM bookings
             WHERE lab_id = $1 AND status != 'cancelled' AND COALESCE(payment_status, 'unpaid') != 'paid' AND COALESCE(payment_status, 'unpaid') != 'refunded'`,
            [lab.id]
          );

          const refRes = await scopedDb.query<{ refunded_kobo: number }>(
            `SELECT COALESCE(SUM(amount_kobo) FILTER (WHERE status = 'processed'), 0)::bigint AS refunded_kobo
             FROM refunds
             WHERE lab_id = $1`,
            [lab.id]
          );

          const gross = Number(payRes.rows[0]?.gross_revenue_kobo || 0);
          const refunded = Number(refRes.rows[0]?.refunded_kobo || 0);

          financeSummary = {
            grossRevenueKobo: gross,
            reconciledRevenueKobo: Number(payRes.rows[0]?.reconciled_revenue_kobo || 0),
            outstandingBalanceKobo: Number(outRes.rows[0]?.outstanding_kobo || 0),
            refundedTotalKobo: refunded,
            netRevenueKobo: Math.max(0, gross - refunded),
            successfulPaymentsCount: payRes.rows[0]?.successful_count || 0,
            unreconciledCount: payRes.rows[0]?.unreconciled_count || 0,
            unpaidBookingsCount: outRes.rows[0]?.unpaid_bookings_count || 0
          };
        }

        // 5. Inventory alerts (scoped strictly to inventory-authorized roles)
        let inventorySummary: Record<string, any> | null = null;
        if (canReadInventory) {
          const invStatsRes = await scopedDb.query<{
            total_items: number;
            low_stock_count: number;
            expiring_soon_count: number;
            expired_count: number;
          }>(
            `SELECT
               COUNT(*) FILTER (WHERE is_active = true)::int AS total_items,
               COUNT(*) FILTER (WHERE is_active = true AND quantity_on_hand <= minimum_threshold)::int AS low_stock_count,
               COUNT(*) FILTER (WHERE is_active = true AND expiry_date IS NOT NULL AND expiry_date >= CURRENT_DATE AND expiry_date <= CURRENT_DATE + INTERVAL '30 days')::int AS expiring_soon_count,
               COUNT(*) FILTER (WHERE is_active = true AND expiry_date IS NOT NULL AND expiry_date < CURRENT_DATE)::int AS expired_count
             FROM inventory_items
             WHERE lab_id = $1`,
            [lab.id]
          );

          const invAlertsRes = await scopedDb.query<{
            id: string;
            sku: string;
            name: string;
            quantity_on_hand: string;
            minimum_threshold: string;
            unit: string;
            expiry_date: string | null;
          }>(
            `SELECT id, sku, name, quantity_on_hand::text, minimum_threshold::text, unit, expiry_date::text
             FROM inventory_items
             WHERE lab_id = $1
               AND is_active = true
               AND (
                 quantity_on_hand <= minimum_threshold
                 OR (expiry_date IS NOT NULL AND expiry_date <= CURRENT_DATE + INTERVAL '30 days')
               )
             ORDER BY expiry_date ASC NULLS LAST, quantity_on_hand ASC
             LIMIT 6`,
            [lab.id]
          );

          const invStats = invStatsRes.rows[0];
          inventorySummary = {
            totalItems: invStats?.total_items || 0,
            lowStockCount: invStats?.low_stock_count || 0,
            expiringSoonCount: invStats?.expiring_soon_count || 0,
            expiredCount: invStats?.expired_count || 0,
            alerts: invAlertsRes.rows.map((a) => ({
              id: a.id,
              sku: a.sku,
              name: a.name,
              quantityOnHand: Number(a.quantity_on_hand),
              minimumThreshold: Number(a.minimum_threshold),
              unit: a.unit,
              expiryDate: a.expiry_date,
              isLowStock: Number(a.quantity_on_hand) <= Number(a.minimum_threshold),
              isExpired: a.expiry_date ? new Date(a.expiry_date) < new Date(new Date().toISOString().slice(0, 10)) : false
            }))
          };
        }

        // 6. Department workload distribution (real active counts per department)
        const deptWorkloadRes = await scopedDb.query<{
          id: string;
          code: string;
          name: string;
          active_bookings: number;
          total_tests: number;
        }>(
          `SELECT
             d.id,
             d.code,
             d.name,
             COUNT(DISTINCT b.id) FILTER (WHERE b.status NOT IN ('cancelled', 'results_ready'))::int AS active_bookings,
             COUNT(DISTINCT t.id) FILTER (WHERE t.is_active = true)::int AS total_tests
           FROM departments d
           LEFT JOIN tests t ON t.department_id = d.id
           LEFT JOIN bookings b ON b.assigned_department_id = d.id
           WHERE d.lab_id = $1 AND d.is_active = true
           GROUP BY d.id
           ORDER BY active_bookings DESC, d.name ASC`,
          [lab.id]
        );

        // 7. Booking trend by date (real DB dates, last 7 active booking dates)
        const trendRes = await scopedDb.query<{
          day: string;
          bookings_count: number;
          revenue_kobo: number;
        }>(
          `SELECT
             scheduled_date::text AS day,
             COUNT(*)::int AS bookings_count,
             COALESCE(SUM(total_kobo) FILTER (WHERE status != 'cancelled'), 0)::bigint AS revenue_kobo
           FROM bookings
           WHERE lab_id = $1
           GROUP BY scheduled_date
           ORDER BY scheduled_date DESC
           LIMIT 7`,
          [lab.id]
        );

        // 8. Urgent pending bookings queue (scoped to bookings.read)
        let pendingQueue: any[] = [];
        if (canReadBookings) {
          const pqRes = await scopedDb.query<{
            id: string;
            reference: string;
            patient_name: string;
            collection_type: string;
            scheduled_date: string;
            scheduled_slot: string;
            payment_status: string;
            total_kobo: number;
          }>(
            `SELECT b.id, b.reference, u.full_name AS patient_name, b.collection_type,
                    b.scheduled_date::text AS scheduled_date, b.scheduled_slot,
                    COALESCE(b.payment_status, 'unpaid') AS payment_status, b.total_kobo
             FROM bookings b
             JOIN patients pt ON pt.id = b.patient_id
             JOIN users u ON u.id = pt.user_id
             WHERE b.lab_id = $1 AND b.status = 'booked'
             ORDER BY b.scheduled_date ASC, b.created_at ASC
             LIMIT 5`,
            [lab.id]
          );
          pendingQueue = pqRes.rows.map((p) => ({
            id: p.id,
            reference: p.reference,
            patientName: p.patient_name,
            collectionType: p.collection_type,
            scheduledDate: p.scheduled_date,
            scheduledSlot: p.scheduled_slot,
            paymentStatus: p.payment_status,
            totalKobo: p.total_kobo
          }));
        }

        const bs = bookingStatsRes.rows[0];
        const ss = sampleStatsRes.rows[0];
        const rs = resultStatsRes.rows[0];

        return {
          kpis: {
            totalBookings: bs?.total_bookings || 0,
            pendingBookings: bs?.pending_bookings || 0,
            confirmedBookings: (bs?.confirmed_bookings || 0) + (bs?.collector_assigned_bookings || 0),
            samplesReceived: ss?.samples_received || 0,
            samplesAwaitingProcessing: (ss?.samples_collected || 0) + (ss?.samples_received || 0),
            testsInProgress: Math.max(ss?.samples_processing || 0, bs?.processing_bookings || 0),
            resultsAwaitingValidation: rs?.results_awaiting_validation || 0,
            completedTests: rs?.completed_tests || 0,
            completedBookings: bs?.results_ready_bookings || 0,
            cancelledBookings: bs?.cancelled_bookings || 0,
            totalSamples: ss?.total_samples || 0,
            avgTurnaroundHours: rs?.avg_tat_hours ?? null,
            withinSlaPercent:
              (rs?.completed_tests || 0) > 0
                ? Math.round(((rs?.within_sla_count || 0) / rs.completed_tests) * 100)
                : null
          },
          finance: financeSummary,
          inventory: inventorySummary,
          departmentWorkload: deptWorkloadRes.rows.map((d) => ({
            id: d.id,
            code: d.code,
            name: d.name,
            activeBookings: d.active_bookings,
            totalTests: d.total_tests
          })),
          bookingTrend: [...trendRes.rows].reverse().map((r) => ({
            date: r.day,
            count: r.bookings_count,
            revenueKobo: Number(r.revenue_kobo)
          })),
          pendingQueue
        };
      }
    );

    return NextResponse.json(data);
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to load dashboard metrics' }, { status: 500 });
  }
}
