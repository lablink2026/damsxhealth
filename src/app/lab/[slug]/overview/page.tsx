'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useLabOS } from '../../../../shared/components/LabOSShell';

function formatMoney(kobo: number, currency = 'NGN') {
  const symbol = currency === 'NGN' ? '₦' : `${currency} `;
  return `${symbol}${((kobo || 0) / 100).toLocaleString()}`;
}

export default function LabOverviewPage() {
  const { slug, lab, membership, permissions, hasPermission, isPlatformAdmin } = useLabOS();
  const [dashboard, setDashboard] = useState<any>(null);
  const [recentAudit, setRecentAudit] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      fetch(`/api/labs/${encodeURIComponent(slug)}/dashboard`, { cache: 'no-store' }).then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error || 'Unable to load dashboard metrics');
        return body;
      }),
      hasPermission('lab:audit.read')
        ? fetch(`/api/labs/${encodeURIComponent(slug)}/audit`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : { logs: [] }))
        : Promise.resolve({ logs: [] })
    ])
      .then(([dashData, auditData]) => {
        if (!active) return;
        setDashboard(dashData);
        setRecentAudit((auditData?.logs || []).slice(0, 5));
        setError(null);
      })
      .catch((err: any) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug]);

  const kpis = dashboard?.kpis;
  const finance = dashboard?.finance;
  const inventory = dashboard?.inventory;
  const maxTrendCount = Math.max(1, ...(dashboard?.bookingTrend || []).map((b: any) => b.count || 0));
  const maxDeptCount = Math.max(1, ...(dashboard?.departmentWorkload || []).map((d: any) => d.activeBookings || 0));

  return (
    <div className="space-y-6">
      {/* Workspace Header */}
      <div className="rounded-[28px] glass p-6 sm:p-8 border border-[var(--border)] shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <span className="eyebrow-label text-[var(--accent)]">Tenant Operations Console</span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--text)] tracking-tight">{lab.name}</h1>
          <p className="text-xs text-[var(--text-muted)] font-mono">
            {lab.address}, {lab.lga}, {lab.state} · Lic: <strong className="text-[var(--text)]">{lab.mlscnNumber}</strong> ·{' '}
            {lab.countryCode} / {lab.currencyCode} ({lab.timezone})
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {hasPermission('lab:bookings.read') && (
            <Link href={`/lab/${slug}/bookings`} className="btn-primary-pill px-4 py-2 text-xs font-bold text-white">
              Manage Bookings
            </Link>
          )}
          {hasPermission('lab:inventory.read') && (
            <Link href={`/lab/${slug}/inventory`} className="btn-secondary-pill px-4 py-2 text-xs font-semibold">
              Inventory
            </Link>
          )}
          {hasPermission('lab:finance.read') && (
            <Link href={`/lab/${slug}/finance`} className="btn-secondary-pill px-4 py-2 text-xs font-semibold">
              Finance
            </Link>
          )}
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-red-500/10 border border-[var(--critical)] text-[var(--critical)] text-xs">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="rounded-2xl glass p-5 border border-[var(--border)] h-28 animate-pulse" />
          ))}
        </div>
      ) : (
        <>
          {/* Live Clinical & Operational KPI Grid (100% DB-backed) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl glass p-5 border border-[var(--border)] space-y-1">
              <span className="eyebrow-label text-[10px] text-[var(--text-muted)]">Total Bookings</span>
              <div className="text-2xl font-serif italic text-[var(--text)]">{kpis?.totalBookings ?? 0}</div>
              <div className="text-[11px] font-mono text-[var(--accent)]">
                {kpis?.pendingBookings ?? 0} pending acceptance
              </div>
            </div>

            <div className="rounded-2xl glass p-5 border border-[var(--border)] space-y-1">
              <span className="eyebrow-label text-[10px] text-[var(--text-muted)]">Samples Awaiting / Received</span>
              <div className="text-2xl font-serif italic text-[var(--text)]">
                {kpis?.samplesAwaitingProcessing ?? 0}
              </div>
              <div className="text-[11px] font-mono text-[var(--text-muted)]">
                {kpis?.samplesReceived ?? 0} checked in · {kpis?.totalSamples ?? 0} total logged
              </div>
            </div>

            <div className="rounded-2xl glass p-5 border border-[var(--border)] space-y-1">
              <span className="eyebrow-label text-[10px] text-[var(--text-muted)]">Tests in Progress</span>
              <div className="text-2xl font-serif italic text-[var(--accent)]">{kpis?.testsInProgress ?? 0}</div>
              <div className="text-[11px] font-mono text-[var(--attention)]">
                {kpis?.resultsAwaitingValidation ?? 0} results awaiting QA sign-off
              </div>
            </div>

            <div className="rounded-2xl glass p-5 border border-[var(--border)] space-y-1">
              <span className="eyebrow-label text-[10px] text-[var(--text-muted)]">Completed &amp; Turnaround</span>
              <div className="text-2xl font-serif italic text-[var(--text)]">{kpis?.completedTests ?? 0} tests</div>
              <div className="text-[11px] font-mono text-[var(--text-muted)]">
                {kpis?.avgTurnaroundHours !== null && kpis?.avgTurnaroundHours !== undefined
                  ? `Avg TAT ${kpis.avgTurnaroundHours} hrs`
                  : 'No completed TAT yet'}
                {kpis?.withinSlaPercent !== null && kpis?.withinSlaPercent !== undefined
                  ? ` · ${kpis.withinSlaPercent}% SLA`
                  : ''}
              </div>
            </div>

            {finance !== null && (
              <>
                <div className="rounded-2xl glass p-5 border border-[var(--border)] space-y-1">
                  <span className="eyebrow-label text-[10px] text-[var(--text-muted)]">Net Revenue Collected</span>
                  <div className="text-2xl font-serif italic text-[var(--accent)]">
                    {formatMoney(finance.netRevenueKobo, lab.currencyCode)}
                  </div>
                  <div className="text-[11px] font-mono text-[var(--text-muted)]">
                    {formatMoney(finance.reconciledRevenueKobo, lab.currencyCode)} reconciled
                  </div>
                </div>

                <div className="rounded-2xl glass p-5 border border-[var(--border)] space-y-1">
                  <span className="eyebrow-label text-[10px] text-[var(--text-muted)]">Outstanding Receivables</span>
                  <div className="text-2xl font-serif italic text-[var(--gold)]">
                    {formatMoney(finance.outstandingBalanceKobo, lab.currencyCode)}
                  </div>
                  <div className="text-[11px] font-mono text-[var(--text-muted)]">
                    {finance.unpaidBookingsCount} unpaid · {finance.unreconciledCount} unreconciled tx
                  </div>
                </div>
              </>
            )}

            {inventory !== null && (
              <>
                <div className="rounded-2xl glass p-5 border border-[var(--border)] space-y-1">
                  <span className="eyebrow-label text-[10px] text-[var(--text-muted)]">Inventory Alerts</span>
                  <div
                    className={`text-2xl font-serif italic ${
                      inventory.lowStockCount + inventory.expiringSoonCount + inventory.expiredCount > 0
                        ? 'text-[var(--attention)]'
                        : 'text-[var(--text)]'
                    }`}
                  >
                    {inventory.lowStockCount + inventory.expiringSoonCount + inventory.expiredCount} alerts
                  </div>
                  <div className="text-[11px] font-mono text-[var(--text-muted)]">
                    {inventory.lowStockCount} low stock · {inventory.expiringSoonCount + inventory.expiredCount} expiring/expired
                  </div>
                </div>

                <div className="rounded-2xl glass p-5 border border-[var(--border)] space-y-1">
                  <span className="eyebrow-label text-[10px] text-[var(--text-muted)]">Confirmed Pipeline</span>
                  <div className="text-2xl font-serif italic text-[var(--text)]">{kpis?.confirmedBookings ?? 0}</div>
                  <div className="text-[11px] font-mono text-[var(--text-muted)]">
                    {kpis?.completedBookings ?? 0} ready · {kpis?.cancelledBookings ?? 0} cancelled
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Operational Charts: 7-Day Trend + Department Workload */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-3xl glass p-6 border border-[var(--border)] space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-[var(--text)]">Booking Volume by Scheduled Date</h2>
                  <p className="text-[11px] text-[var(--text-muted)]">Calculated live from facility bookings table</p>
                </div>
              </div>
              {(dashboard?.bookingTrend || []).length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-8 text-center">
                  No bookings recorded for this facility yet.
                </p>
              ) : (
                <div className="space-y-2.5 pt-2">
                  {dashboard.bookingTrend.map((point: any) => (
                    <div key={point.date} className="space-y-1">
                      <div className="flex justify-between text-[11px] font-mono">
                        <span className="text-[var(--text)]">{point.date}</span>
                        <span className="text-[var(--text-muted)]">
                          {point.count} booking{point.count === 1 ? '' : 's'}
                          {finance !== null ? ` · ${formatMoney(point.revenueKobo, lab.currencyCode)}` : ''}
                        </span>
                      </div>
                      <div className="h-2.5 rounded-full bg-[var(--surface)] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[var(--accent)]"
                          style={{ width: `${Math.max(8, Math.round((point.count / maxTrendCount) * 100))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-3xl glass p-6 border border-[var(--border)] space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-[var(--text)]">Department Workload &amp; Catalog</h2>
                  <p className="text-[11px] text-[var(--text-muted)]">Active non-cancelled bookings per diagnostic unit</p>
                </div>
                <Link href={`/lab/${slug}/catalog`} className="text-xs font-semibold text-[var(--accent)] hover:underline">
                  Manage depts →
                </Link>
              </div>
              {(dashboard?.departmentWorkload || []).length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-8 text-center">No active departments configured.</p>
              ) : (
                <div className="space-y-2.5 pt-2">
                  {dashboard.departmentWorkload.map((dept: any) => (
                    <div key={dept.id} className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="font-semibold text-[var(--text)]">
                          {dept.name} <span className="font-mono text-[var(--text-muted)]">({dept.code})</span>
                        </span>
                        <span className="font-mono text-[var(--text-muted)]">
                          {dept.activeBookings} active · {dept.totalTests} tests
                        </span>
                      </div>
                      <div className="h-2.5 rounded-full bg-[var(--surface)] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[var(--gold)]"
                          style={{
                            width: `${dept.activeBookings > 0 ? Math.max(10, Math.round((dept.activeBookings / maxDeptCount) * 100)) : 3}%`
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Pending Bookings & Inventory Attention Queues */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {hasPermission('lab:bookings.read') && (
              <div className="rounded-3xl glass p-6 border border-[var(--border)] space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-[var(--text)]">Incoming Bookings Queue</h2>
                  <Link href={`/lab/${slug}/bookings`} className="text-xs font-semibold text-[var(--accent)] hover:underline">
                    Open Bookings Desk →
                  </Link>
                </div>
                {(dashboard?.pendingQueue || []).length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] py-4">
                    Zero pending incoming requests awaiting review right now.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {dashboard.pendingQueue.map((item: any) => (
                      <Link
                        key={item.id}
                        href={`/lab/${slug}/bookings`}
                        className="p-3 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] flex items-center justify-between gap-2 text-xs hover:border-[var(--accent)] transition"
                      >
                        <div>
                          <div className="font-bold text-[var(--text)]">
                            {item.patientName} <span className="font-mono text-[var(--accent)] ml-1">{item.reference}</span>
                          </div>
                          <div className="text-[11px] font-mono text-[var(--text-muted)]">
                            {item.scheduledDate} · {item.scheduledSlot} · {item.collectionType.replace('_', ' ')}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="font-bold text-[var(--text)]">{formatMoney(item.totalKobo, lab.currencyCode)}</div>
                          <span className="text-[10px] font-mono uppercase text-[var(--attention)]">{item.paymentStatus}</span>
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            )}

            {inventory !== null && (
              <div className="rounded-3xl glass p-6 border border-[var(--border)] space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-[var(--text)]">Reagent &amp; Expiry Watchlist</h2>
                  <Link href={`/lab/${slug}/inventory`} className="text-xs font-semibold text-[var(--accent)] hover:underline">
                    Open Inventory →
                  </Link>
                </div>
                {(inventory.alerts || []).length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] py-4">
                    All stocked reagents and consumables are above minimum thresholds with healthy expiry horizons.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {inventory.alerts.map((al: any) => (
                      <div
                        key={al.id}
                        className="p-3 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] flex items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <div className="font-bold text-[var(--text)]">{al.name}</div>
                          <div className="text-[11px] font-mono text-[var(--text-muted)]">
                            SKU: {al.sku} · Qty: {al.quantityOnHand} / min {al.minimumThreshold} {al.unit}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1 justify-end">
                          {al.isLowStock && (
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/15 text-[var(--attention)] border border-[var(--attention)]/30">
                              Low Stock
                            </span>
                          )}
                          {al.expiryDate && (
                            <span
                              className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                                al.isExpired
                                  ? 'bg-red-500/15 text-[var(--critical)] border-[var(--critical)]/30'
                                  : 'bg-amber-500/15 text-[var(--attention)] border-[var(--attention)]/30'
                              }`}
                            >
                              {al.isExpired ? 'Expired' : `Exp ${al.expiryDate}`}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {/* Role Permissions Active in Current Session */}
      <div className="rounded-3xl glass p-6 border border-[var(--border)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[var(--text)]">
            Active Session Permissions ({isPlatformAdmin ? 'Platform Admin Override' : (membership?.subRole || '').replace(/_/g, ' ')})
          </h2>
          {membership?.licenseNumber && (
            <span className="text-[11px] font-mono text-[var(--accent)]">
              Practising Licence: {membership.licenseNumber}
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {permissions.map((perm) => (
            <span
              key={perm}
              className="text-[10px] font-mono px-2.5 py-1 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--text-muted)]"
            >
              {perm}
            </span>
          ))}
        </div>
      </div>

      {/* Recent Audit Activity */}
      {hasPermission('lab:audit.read') && (
        <div className="rounded-3xl glass p-6 border border-[var(--border)] space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[var(--text)]">Recent Tenant Audit Activity</h2>
            <Link href={`/lab/${slug}/audit`} className="text-xs font-semibold text-[var(--accent)] hover:underline">
              Full audit log →
            </Link>
          </div>
          {recentAudit.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">No sensitive audit events recorded for this facility yet.</p>
          ) : (
            <div className="space-y-2">
              {recentAudit.map((entry) => (
                <div
                  key={entry.id}
                  className="p-3 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-mono font-bold text-[var(--accent)] mr-2">{entry.action}</span>
                    <span className="text-[var(--text)]">{entry.description}</span>
                  </div>
                  <div className="text-[11px] font-mono text-[var(--text-muted)] whitespace-nowrap">
                    {entry.actorName} · {new Date(entry.createdAt).toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Upcoming Phases Notice */}
      <div id="roadmap" className="rounded-3xl bg-[var(--surface)] p-6 border border-[var(--border)] space-y-3">
        <div className="text-xs font-bold uppercase tracking-wider font-mono text-[var(--text-muted)]">
          Final Readiness Milestone (Phase 10)
        </div>
        <div className="p-3.5 rounded-xl bg-[var(--card)] border border-[var(--border)] text-xs">
          <strong className="text-[var(--text)]">Phase 10: Security Review, Documentation &amp; Production Deployment</strong>
          <p className="text-[var(--text-muted)] text-[11px] mt-1">
            Comprehensive security &amp; privacy audit, integration test coverage, environment documentation, and Vercel production deployment readiness.
          </p>
        </div>
      </div>
    </div>
  );
}
