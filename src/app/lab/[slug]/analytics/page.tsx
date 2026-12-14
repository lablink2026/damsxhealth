'use client';

import React, { useEffect, useState } from 'react';
import { useLabOS } from '../../../../shared/components/LabOSShell';

export default function LabAnalyticsAndForecastsPage() {
  const { slug, lab, hasPermission } = useLabOS();
  const canManageEquip = hasPermission('lab:inventory.manage') || hasPermission('lab:settings.manage');
  const currencySymbol = lab.currencyCode === 'NGN' ? '₦' : `${lab.currencyCode} `;

  const [tab, setTab] = useState<'operational' | 'predictive' | 'equipment'>('operational');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [showAddEq, setShowAddEq] = useState(false);
  const [eqForm, setEqForm] = useState({
    name: '',
    model: '',
    serialNumber: '',
    maintenanceIntervalDays: '90',
    notes: ''
  });

  const loadAnalytics = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/analytics`, { cache: 'no-store' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Unable to load analytics');
      setData(body);
      setError(null);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAnalytics();
  }, [slug]);

  const handleAddEquipment = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/analytics`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_equipment',
          name: eqForm.name,
          model: eqForm.model || undefined,
          serialNumber: eqForm.serialNumber,
          maintenanceIntervalDays: Number(eqForm.maintenanceIntervalDays || 90),
          notes: eqForm.notes || undefined
        })
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to register equipment');
      setFeedback(`Registered equipment ${body.equipment.name}.`);
      setShowAddEq(false);
      setEqForm({ name: '', model: '', serialNumber: '', maintenanceIntervalDays: '90', notes: '' });
      await loadAnalytics();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleMarkServiced = async (equipmentId: string) => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/analytics`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'mark_serviced', equipmentId })
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Service logging failed');
      setFeedback(`Maintenance recorded. Next due date: ${body.nextDueDate}`);
      await loadAnalytics();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const op = data?.operational;
  const pred = data?.predictive;

  return (
    <div className="space-y-6">
      <div className="rounded-[28px] glass p-6 sm:p-8 border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <span className="eyebrow-label text-[var(--accent)]">Operational &amp; Predictive Intelligence</span>
          <h1 className="text-2xl font-extrabold text-[var(--text)]">Analytics, Forecasting &amp; Equipment</h1>
          <p className="text-xs text-[var(--text-muted)]">
            Turnaround bottleneck analysis, rejection rates, transparent reagent depletion forecasts, and analyzer maintenance schedules.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            { id: 'operational', label: 'Operational Intelligence' },
            { id: 'predictive', label: 'Predictive Forecasts' },
            { id: 'equipment', label: 'Equipment Maintenance' }
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as any)}
              className={`px-4 py-2 rounded-full text-xs font-bold border transition ${
                tab === t.id
                  ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                  : 'bg-[var(--bg-raised)] text-[var(--text-muted)] border-[var(--border)] hover:text-[var(--text)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-red-500/10 border border-[var(--critical)] text-[var(--critical)] text-xs">
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-4 rounded-2xl bg-[var(--accent)]/10 border border-[var(--accent)]/30 text-[var(--accent)] text-xs font-semibold">
          {feedback}
        </div>
      )}

      {loading ? (
        <div className="rounded-3xl glass p-8 border border-[var(--border)] text-xs font-mono text-[var(--text-muted)]">
          Computing statistical analytics &amp; forecasts...
        </div>
      ) : tab === 'operational' && op ? (
        <div className="space-y-6">
          {/* Bottleneck Lags */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl glass p-5 border border-[var(--border)] space-y-1">
              <span className="eyebrow-label text-[10px] text-[var(--text-muted)]">Acceptance Lag</span>
              <div className="text-2xl font-serif italic text-[var(--text)]">
                {op.bottleneckLags.avgAcceptanceHours !== null ? `${op.bottleneckLags.avgAcceptanceHours}h` : 'No data'}
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">Booking created → Confirmed</div>
            </div>
            <div className="rounded-2xl glass p-5 border border-[var(--border)] space-y-1">
              <span className="eyebrow-label text-[10px] text-[var(--text-muted)]">Accession Lag</span>
              <div className="text-2xl font-serif italic text-[var(--accent)]">
                {op.bottleneckLags.avgAccessionHours !== null ? `${op.bottleneckLags.avgAccessionHours}h` : 'No data'}
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">Collected → Lab Received</div>
            </div>
            <div className="rounded-2xl glass p-5 border border-[var(--border)] space-y-1">
              <span className="eyebrow-label text-[10px] text-[var(--text-muted)]">QA Sign-off Lag</span>
              <div className="text-2xl font-serif italic text-[var(--gold)]">
                {op.bottleneckLags.avgQaReleaseHours !== null ? `${op.bottleneckLags.avgQaReleaseHours}h` : 'No data'}
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">Draft Entered → Released</div>
            </div>
            <div className="rounded-2xl glass p-5 border border-[var(--border)] space-y-1">
              <span className="eyebrow-label text-[10px] text-[var(--text-muted)]">Specimen Rejection Rate</span>
              <div className="text-2xl font-serif italic text-[var(--critical)]">
                {op.rejectionAnalytics.rejectionRatePct}%
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                {op.rejectionAnalytics.rejectedCount} rejected · {op.rejectionAnalytics.recollectionCount} recollect
              </div>
            </div>
          </div>

          {/* Turnaround-Time Table */}
          <div className="rounded-3xl glass p-6 border border-[var(--border)] overflow-x-auto space-y-3">
            <h2 className="text-base font-bold text-[var(--text)]">Turnaround Time (TAT) Performance by Test</h2>
            {(op.turnaroundByTest || []).length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-6 text-center">No completed &amp; signed reports yet to measure TAT.</p>
            ) : (
              <table className="w-full text-left text-xs border-collapse min-w-[640px]">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[var(--text-muted)] font-mono text-[11px] uppercase">
                    <th className="py-3 px-3">Test</th>
                    <th className="py-3 px-3">Completed</th>
                    <th className="py-3 px-3">Configured SLA</th>
                    <th className="py-3 px-3">Avg Actual</th>
                    <th className="py-3 px-3">Min / Max</th>
                    <th className="py-3 px-3">Within SLA</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)] font-mono">
                  {op.turnaroundByTest.map((t: any) => (
                    <tr key={t.code}>
                      <td className="py-3 px-3 font-sans font-semibold text-[var(--text)]">
                        {t.name} <span className="font-mono text-[var(--accent)]">({t.code})</span>
                      </td>
                      <td className="py-3 px-3">{t.completedCount}</td>
                      <td className="py-3 px-3">{t.configuredSlaHours}h</td>
                      <td className="py-3 px-3 font-bold text-[var(--accent)]">{t.avgHours ?? '—'}h</td>
                      <td className="py-3 px-3 text-[var(--text-muted)]">
                        {t.minHours ?? '—'}h / {t.maxHours ?? '—'}h
                      </td>
                      <td className="py-3 px-3">{t.withinSlaPct !== null ? `${t.withinSlaPct}%` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Department Performance & Revenue/Booking Trends */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-3xl glass p-6 border border-[var(--border)] space-y-3">
              <h2 className="text-base font-bold text-[var(--text)]">Department Performance</h2>
              <div className="space-y-2 text-xs">
                {(op.departmentPerformance || []).map((d: any) => (
                  <div key={d.id} className="p-3 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] flex justify-between items-center">
                    <div>
                      <div className="font-bold text-[var(--text)]">{d.name}</div>
                      <div className="text-[10px] font-mono text-[var(--text-muted)]">
                        {d.activeBacklog} active · {d.samplesTotal} samples · {d.rejectedSamples} rejected
                      </div>
                    </div>
                    <div className="text-right font-mono">
                      <div className="font-bold text-[var(--accent)]">{d.totalBookings} orders</div>
                      <div className="text-[10px] text-[var(--text-muted)]">
                        {d.completionRatePct !== null ? `${d.completionRatePct}% completed` : '0 orders'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-3xl glass p-6 border border-[var(--border)] space-y-3">
              <h2 className="text-base font-bold text-[var(--text)]">Booking &amp; Collection Trends</h2>
              {(op.trends || []).length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-6 text-center">No booking history recorded yet.</p>
              ) : (
                <div className="space-y-2 text-xs font-mono">
                  {op.trends.map((r: any) => (
                    <div key={r.date} className="p-3 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] flex justify-between">
                      <div>
                        <span className="font-bold text-[var(--text)]">{r.date}</span>
                        <span className="text-[10px] text-[var(--text-muted)] ml-2">
                          ({r.walkIn} walk-in · {r.homeCollection} home)
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-[var(--accent)] font-bold">{r.bookings}</span>
                        {r.revenueKobo !== null && (
                          <span className="text-[var(--text-muted)] ml-2">{currencySymbol}{(r.revenueKobo / 100).toLocaleString()}</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : tab === 'predictive' && pred ? (
        <div className="space-y-6">
          {/* Workload Sufficiency & Delayed Risk */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-3xl glass p-6 border border-[var(--border)] space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-[var(--text)]">Expected Workload Forecast</h2>
                <span className="text-[10px] font-mono uppercase px-2.5 py-0.5 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--accent)]">
                  Data: {pred.workloadForecast.dataSufficiency}
                </span>
              </div>
              <p className="text-xs text-[var(--text-muted)]">{pred.workloadForecast.note}</p>
              {(pred.workloadForecast.upcomingScheduled || []).length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-4">No upcoming future appointments scheduled yet.</p>
              ) : (
                <div className="space-y-2 text-xs font-mono">
                  {pred.workloadForecast.upcomingScheduled.map((u: any) => (
                    <div key={u.date} className="p-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] flex justify-between">
                      <span>{u.date}</span>
                      <strong className="text-[var(--accent)]">{u.confirmedCount} scheduled</strong>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-3xl glass p-6 border border-[var(--border)] space-y-3">
              <h2 className="text-base font-bold text-[var(--text)]">Potential Turnaround Delay Risks (&ge;75% SLA)</h2>
              {(pred.delayedTurnaroundRisks || []).length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-6 text-center">All active orders are within safe SLA targets.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {pred.delayedTurnaroundRisks.map((d: any) => (
                    <div
                      key={`${d.bookingId}-${d.testCode}`}
                      className="p-3 rounded-xl bg-[var(--bg-raised)] border border-[var(--critical)]/30 flex justify-between items-center"
                    >
                      <div>
                        <div className="font-bold text-[var(--text)]">
                          {d.reference} · {d.testCode}
                        </div>
                        <div className="text-[11px] font-mono text-[var(--text-muted)]">
                          Elapsed {d.elapsedHours}h / SLA {d.slaHours}h ({d.status})
                        </div>
                      </div>
                      <span className="text-[10px] font-mono uppercase px-2.5 py-0.5 rounded-full bg-red-500/15 text-[var(--critical)] font-bold">
                        {d.riskLevel.replace('_', ' ')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Reagent Demand & Stock Depletion Forecast */}
          <div className="rounded-3xl glass p-6 border border-[var(--border)] space-y-4 overflow-x-auto">
            <div>
              <h2 className="text-base font-bold text-[var(--text)]">Reagent Demand &amp; Stock Depletion Predictions</h2>
              <p className="text-xs text-[var(--text-muted)]">
                Calculated transparently from real 30-day stock consumption logs. Items without sufficient consumption history explicitly display &ldquo;Insufficient Data&rdquo;.
              </p>
            </div>
            {!pred.inventoryForecasts ? (
              <p className="text-xs text-[var(--text-muted)]">Inventory read permission required to view reagent depletion predictions.</p>
            ) : (
              <table className="w-full text-left text-xs border-collapse min-w-[780px]">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[var(--text-muted)] font-mono text-[11px] uppercase">
                    <th className="py-3 px-3">Reagent / SKU</th>
                    <th className="py-3 px-3">On Hand</th>
                    <th className="py-3 px-3">Burn Rate (30d)</th>
                    <th className="py-3 px-3">Est. Depletion</th>
                    <th className="py-3 px-3">Model Confidence</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {pred.inventoryForecasts.forecasts.map((f: any) => (
                    <tr key={f.itemId}>
                      <td className="py-3.5 px-3">
                        <div className="font-bold text-[var(--text)]">{f.name}</div>
                        <div className="text-[10px] font-mono text-[var(--text-muted)]">{f.sku} · {f.explanation}</div>
                      </td>
                      <td className="py-3.5 px-3 font-mono font-bold">
                        {f.quantityOnHand} {f.unit}
                      </td>
                      <td className="py-3.5 px-3 font-mono">
                        {f.dailyBurnRate !== null ? `${f.dailyBurnRate} ${f.unit}/day` : '—'}
                      </td>
                      <td className="py-3.5 px-3 font-mono">
                        {f.estimatedDaysRemaining !== null ? (
                          <span className={f.reorderUrgency === 'reorder_now' ? 'text-[var(--critical)] font-bold' : 'text-[var(--accent)] font-bold'}>
                            ~{f.estimatedDaysRemaining}d ({f.predictedDepletionDate})
                          </span>
                        ) : (
                          <span className="text-[var(--text-muted)]">N/A</span>
                        )}
                      </td>
                      <td className="py-3.5 px-3 font-mono text-[10px] uppercase">
                        <span className="px-2.5 py-0.5 rounded-full bg-[var(--surface)] border border-[var(--border)]">
                          {f.confidence.replace(/_/g, ' ')}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="rounded-3xl glass p-6 border border-[var(--border)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[var(--text)]">Analyzer &amp; Equipment Maintenance Schedule</h2>
              {canManageEquip && (
                <button onClick={() => setShowAddEq((s) => !s)} className="btn-primary-pill px-4 py-2 text-xs font-bold text-white">
                  {showAddEq ? 'Close Form' : '+ Register Analyzer'}
                </button>
              )}
            </div>

            {showAddEq && canManageEquip && (
              <form onSubmit={handleAddEquipment} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs pt-2">
                <input
                  required
                  placeholder="Equipment Name"
                  value={eqForm.name}
                  onChange={(e) => setEqForm({ ...eqForm, name: e.target.value })}
                  className="px-3 py-2 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)] sm:col-span-2"
                />
                <input
                  placeholder="Model"
                  value={eqForm.model}
                  onChange={(e) => setEqForm({ ...eqForm, model: e.target.value })}
                  className="px-3 py-2 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
                />
                <input
                  required
                  placeholder="Serial Number"
                  value={eqForm.serialNumber}
                  onChange={(e) => setEqForm({ ...eqForm, serialNumber: e.target.value })}
                  className="px-3 py-2 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] font-mono text-[var(--text)]"
                />
                <input
                  required
                  type="number"
                  min="1"
                  placeholder="Interval (days)"
                  value={eqForm.maintenanceIntervalDays}
                  onChange={(e) => setEqForm({ ...eqForm, maintenanceIntervalDays: e.target.value })}
                  className="px-3 py-2 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
                />
                <button type="submit" disabled={busy} className="btn-primary-pill px-4 py-2 font-bold text-white">
                  Save Asset
                </button>
              </form>
            )}

            <div className="space-y-3">
              {(pred?.equipmentMaintenance || []).map((eq: any) => (
                <div
                  key={eq.id}
                  className="p-4 rounded-2xl bg-[var(--bg-raised)] border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-sm text-[var(--text)]">{eq.name}</span>
                      <span className="font-mono text-[11px] text-[var(--text-muted)]">SN: {eq.serialNumber}</span>
                      <span
                        className={`text-[10px] font-mono uppercase px-2.5 py-0.5 rounded-full border ${
                          eq.status === 'overdue'
                            ? 'bg-red-500/15 text-[var(--critical)] border-[var(--critical)]/30'
                            : eq.status === 'due_soon'
                              ? 'bg-amber-500/15 text-[var(--attention)] border-[var(--attention)]/30'
                              : 'bg-emerald-500/15 text-emerald-600 border-emerald-500/30'
                        }`}
                      >
                        {eq.status.replace('_', ' ')}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-[var(--text-muted)]">
                      Last Serviced: {eq.lastServiceDate || '—'} · Next Due: {eq.nextDueDate || '—'} (every {eq.maintenanceIntervalDays}d)
                    </div>
                    {eq.notes && <div className="text-[var(--text-muted)]">{eq.notes}</div>}
                  </div>
                  {canManageEquip && (
                    <button
                      disabled={busy}
                      onClick={() => handleMarkServiced(eq.id)}
                      className="btn-secondary-pill px-4 py-2 text-xs font-semibold whitespace-nowrap"
                    >
                      Log Service Completed
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
