import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db/client';
import { ensureDemoBootstrapped } from '@/db/bootstrap';
import { withTenantContext } from '@/db/rls';
import { requireAuth } from '@/modules/auth/session';

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ['platform_admin']);
  if (auth.errorResponse || !auth.user) return auth.errorResponse!;

  try {
    const db = await getDb();
    await ensureDemoBootstrapped(db);

    const dbStart = Date.now();
    await db.query('SELECT 1');
    const dbLatencyMs = Date.now() - dbStart;

    const data = await withTenantContext(db, { isPlatformAdmin: true }, async (adminDb) => {
      const labCountsRes = await adminDb.query<{
        total_labs: number;
        verified_labs: number;
        pending_labs: number;
        suspended_labs: number;
      }>(
        `SELECT
           COUNT(*)::int AS total_labs,
           COUNT(*) FILTER (WHERE verification_status = 'verified')::int AS verified_labs,
           COUNT(*) FILTER (WHERE verification_status = 'pending')::int AS pending_labs,
           COUNT(*) FILTER (WHERE verification_status = 'suspended')::int AS suspended_labs
         FROM labs`
      );

      const platformVolumeRes = await adminDb.query<{
        total_users: number;
        total_patients: number;
        total_bookings: number;
        total_samples: number;
        released_results: number;
        open_support_tickets: number;
      }>(
        `SELECT
           (SELECT COUNT(*)::int FROM users) AS total_users,
           (SELECT COUNT(*)::int FROM patients) AS total_patients,
           (SELECT COUNT(*)::int FROM bookings) AS total_bookings,
           (SELECT COUNT(*)::int FROM samples) AS total_samples,
           (SELECT COUNT(*)::int FROM results WHERE status IN ('approved', 'amended')) AS released_results,
           (SELECT COUNT(*)::int FROM support_requests WHERE status IN ('open', 'in_progress')) AS open_support_tickets`
      );

      const defaultCommRes = await adminDb.query<{ setting_value: any }>(
        `SELECT setting_value FROM platform_settings WHERE setting_key = 'default_commission_bps' LIMIT 1`
      );
      const defaultBps = Number(defaultCommRes.rows[0]?.setting_value?.bps ?? 500);

      const gmvRes = await adminDb.query<{
        gross_gmv_kobo: number;
        estimated_commission_kobo: number;
        refunded_total_kobo: number;
      }>(
        `SELECT
           COALESCE(SUM(p.amount_kobo) FILTER (WHERE p.status = 'successful'), 0)::bigint AS gross_gmv_kobo,
           COALESCE(
             SUM(
               CASE
                 WHEN p.status = 'successful'
                 THEN ROUND((p.amount_kobo * COALESCE(ls.custom_commission_bps, sp.commission_bps, $1)) / 10000.0)
                 ELSE 0
               END
             ),
             0
           )::bigint AS estimated_commission_kobo,
           (SELECT COALESCE(SUM(amount_kobo) FILTER (WHERE status = 'processed'), 0)::bigint FROM refunds) AS refunded_total_kobo
         FROM payments p
         LEFT JOIN lab_subscriptions ls ON ls.lab_id = p.lab_id
         LEFT JOIN subscription_plans sp ON sp.id = ls.plan_id`,
        [defaultBps]
      );

      const tenantActivityRes = await adminDb.query<{
        lab_id: string;
        name: string;
        slug: string;
        verification_status: string;
        plan_code: string | null;
        effective_bps: number;
        bookings_count: number;
        samples_count: number;
        released_results: number;
        gmv_kobo: number;
        last_activity_at: string | null;
      }>(
        `SELECT
           l.id AS lab_id,
           l.name,
           l.slug,
           l.verification_status,
           COALESCE(sp.code, 'trial') AS plan_code,
           COALESCE(ls.custom_commission_bps, sp.commission_bps, $1)::int AS effective_bps,
           (SELECT COUNT(*)::int FROM bookings b WHERE b.lab_id = l.id) AS bookings_count,
           (SELECT COUNT(*)::int FROM samples s WHERE s.lab_id = l.id) AS samples_count,
           (SELECT COUNT(*)::int FROM results r WHERE r.lab_id = l.id AND r.status IN ('approved', 'amended')) AS released_results,
           (SELECT COALESCE(SUM(p.amount_kobo), 0)::bigint FROM payments p WHERE p.lab_id = l.id AND p.status = 'successful') AS gmv_kobo,
           (SELECT MAX(created_at) FROM audit_logs a WHERE a.lab_id = l.id) AS last_activity_at
         FROM labs l
         LEFT JOIN lab_subscriptions ls ON ls.lab_id = l.id
         LEFT JOIN subscription_plans sp ON sp.id = ls.plan_id
         ORDER BY gmv_kobo DESC, bookings_count DESC, l.created_at ASC`,
        [defaultBps]
      );

      const recentBookingsRes = await adminDb.query<{
        id: string;
        reference: string;
        lab_name: string;
        patient_name: string;
        status: string;
        payment_status: string;
        total_kobo: number;
        scheduled_date: string;
        created_at: string;
      }>(
        `SELECT b.id, b.reference, l.name AS lab_name, u.full_name AS patient_name,
                b.status, COALESCE(b.payment_status, 'unpaid') AS payment_status,
                b.total_kobo, b.scheduled_date::text AS scheduled_date, b.created_at
         FROM bookings b
         JOIN labs l ON l.id = b.lab_id
         JOIN patients pt ON pt.id = b.patient_id
         JOIN users u ON u.id = pt.user_id
         ORDER BY b.created_at DESC
         LIMIT 30`
      );

      const recentTxRes = await adminDb.query<{
        id: string;
        transaction_reference: string;
        booking_ref: string;
        lab_name: string;
        provider: string;
        status: string;
        amount_kobo: number;
        effective_bps: number;
        created_at: string;
      }>(
        `SELECT p.id, p.transaction_reference, b.reference AS booking_ref, l.name AS lab_name,
                p.provider, p.status, p.amount_kobo,
                COALESCE(ls.custom_commission_bps, sp.commission_bps, $1)::int AS effective_bps,
                p.created_at
         FROM payments p
         JOIN bookings b ON b.id = p.booking_id
         JOIN labs l ON l.id = p.lab_id
         LEFT JOIN lab_subscriptions ls ON ls.lab_id = p.lab_id
         LEFT JOIN subscription_plans sp ON sp.id = ls.plan_id
         ORDER BY p.created_at DESC
         LIMIT 30`,
        [defaultBps]
      );

      const healthRes = await adminDb.query<{
        migrations_count: number;
        active_signing_keys: number;
        active_sessions: number;
      }>(
        `SELECT
           (SELECT COUNT(*)::int FROM schema_migrations) AS migrations_count,
           (SELECT COUNT(*)::int FROM signing_keys WHERE is_active = true) AS active_signing_keys,
           (SELECT COUNT(*)::int FROM sessions WHERE revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP) AS active_sessions`
      );

      const lc = labCountsRes.rows[0];
      const pv = platformVolumeRes.rows[0];
      const gv = gmvRes.rows[0];
      const hr = healthRes.rows[0];

      return {
        analytics: {
          totalLabs: lc?.total_labs || 0,
          verifiedLabs: lc?.verified_labs || 0,
          pendingLabs: lc?.pending_labs || 0,
          suspendedLabs: lc?.suspended_labs || 0,
          totalUsers: pv?.total_users || 0,
          totalPatients: pv?.total_patients || 0,
          totalBookings: pv?.total_bookings || 0,
          totalSamples: pv?.total_samples || 0,
          releasedResults: pv?.released_results || 0,
          openSupportTickets: pv?.open_support_tickets || 0,
          grossGmvKobo: Number(gv?.gross_gmv_kobo || 0),
          estimatedCommissionKobo: Number(gv?.estimated_commission_kobo || 0),
          refundedTotalKobo: Number(gv?.refunded_total_kobo || 0),
          defaultCommissionBps: defaultBps
        },
        tenantActivity: tenantActivityRes.rows.map((t) => ({
          labId: t.lab_id,
          name: t.name,
          slug: t.slug,
          status: t.verification_status,
          planCode: t.plan_code,
          effectiveBps: t.effective_bps,
          bookingsCount: t.bookings_count,
          samplesCount: t.samples_count,
          releasedResults: t.released_results,
          gmvKobo: Number(t.gmv_kobo),
          estimatedCommissionKobo: Math.round((Number(t.gmv_kobo) * t.effective_bps) / 10000),
          lastActivityAt: t.last_activity_at
        })),
        recentBookings: recentBookingsRes.rows.map((b) => ({
          id: b.id,
          reference: b.reference,
          labName: b.lab_name,
          patientName: b.patient_name,
          status: b.status,
          paymentStatus: b.payment_status,
          totalKobo: b.total_kobo,
          scheduledDate: b.scheduled_date,
          createdAt: b.created_at
        })),
        recentTransactions: recentTxRes.rows.map((t) => ({
          id: t.id,
          transactionReference: t.transaction_reference,
          bookingReference: t.booking_ref,
          labName: t.lab_name,
          provider: t.provider,
          status: t.status,
          amountKobo: t.amount_kobo,
          commissionKobo: t.status === 'successful' ? Math.round((t.amount_kobo * t.effective_bps) / 10000) : 0,
          createdAt: t.created_at
        })),
        systemHealth: {
          status: 'operational',
          dbEngine: process.env.DATABASE_URL ? 'postgresql' : 'pglite-embedded',
          dbLatencyMs,
          migrationsApplied: hr?.migrations_count || 0,
          activeSigningKeys: hr?.active_signing_keys || 0,
          activeSessions: hr?.active_sessions || 0,
          storageProvider: process.env.STORAGE_PROVIDER === 's3' ? 's3-configured' : 'local-private-vault',
          paymentProvider: process.env.PAYSTACK_SECRET_KEY ? 'paystack-live-configured' : 'paystack-sandbox-mock',
          aiProvider: process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY ? 'llm-provider-configured' : 'deterministic-safety-mock',
          checkedAt: new Date().toISOString()
        }
      };
    });

    return NextResponse.json(data);
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to load platform overview' }, { status: 500 });
  }
}
