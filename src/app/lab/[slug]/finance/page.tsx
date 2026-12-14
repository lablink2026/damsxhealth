'use client';

import React, { useEffect, useState } from 'react';
import { useLabOS } from '../../../../shared/components/LabOSShell';

export default function LabFinancePage() {
  const { slug, lab, hasPermission } = useLabOS();
  const canManage = hasPermission('lab:finance.manage');
  const canRefund = hasPermission('lab:finance.refund');
  const canRecordIntake = canManage || hasPermission('lab:bookings.manage');

  const [tab, setTab] = useState<'transactions' | 'outstanding' | 'refunds'>('transactions');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [statusFilter, setStatusFilter] = useState('ALL');
  const [providerFilter, setProviderFilter] = useState('ALL');
  const [reconciledFilter, setReconciledFilter] = useState('all');

  const [refundTarget, setRefundTarget] = useState<any>(null);
  const [refundNgn, setRefundNgn] = useState('');
  const [refundReason, setRefundReason] = useState('');

  const currencySymbol = lab.currencyCode === 'NGN' ? '₦' : `${lab.currencyCode} `;

  const loadFinance = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'ALL') qs.set('status', statusFilter);
      if (providerFilter !== 'ALL') qs.set('provider', providerFilter);
      if (reconciledFilter !== 'all') qs.set('reconciled', reconciledFilter);

      const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/finance?${qs.toString()}`, { cache: 'no-store' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to load financial ledger');
      setData(body);
      setError(null);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFinance();
  }, [slug, statusFilter, providerFilter, reconciledFilter]);

  const runFinanceAction = async (payload: Record<string, any>, successMsg: string) => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/finance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Financial operation failed');
      setFeedback(successMsg);
      await loadFinance();
      return true;
    } catch (err: any) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleExportCsv = () => {
    if (!data?.transactions?.length) return;
    const headers = ['Date', 'TransactionRef', 'BookingRef', 'Patient', 'Provider', 'Status', 'Amount', 'Refunded', 'ReconciledAt'];
    const rows = data.transactions.map((t: any) => [
      t.createdAt,
      t.transactionReference,
      t.bookingReference,
      `"${String(t.patientName || '').replace(/"/g, '""')}"`,
      t.provider,
      t.status,
      (t.amountKobo / 100).toFixed(2),
      (t.refundedKobo / 100).toFixed(2),
      t.reconciledAt || ''
    ]);
    const csv = [headers.join(','), ...rows.map((r: string[]) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}-finance-ledger.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRefundSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTarget) return;
    const amountKobo = Math.round(Number(refundNgn || 0) * 100);
    const ok = await runFinanceAction(
      { action: 'refund', paymentId: refundTarget.id, amountKobo, reason: refundReason },
      `Refund processed for ${refundTarget.bookingReference}.`
    );
    if (ok) {
      setRefundTarget(null);
      setRefundReason('');
      setRefundNgn('');
    }
  };

  const summary = data?.summary;

  return (
    <div className="space-y-6">
      <div className="rounded-[28px] glass p-6 sm:p-8 border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <span className="eyebrow-label text-[var(--accent)]">Revenue, Reconciliation &amp; Refunds</span>
          <h1 className="text-2xl font-extrabold text-[var(--text)]">Financial Management</h1>
          <p className="text-xs text-[var(--text-muted)]">
            Track online Paystack settlements and reception POS/cash collections, reconcile payouts, monitor unpaid receivables, and issue audited refunds.
          </p>
        </div>

        <button
          onClick={handleExportCsv}
          disabled={!data?.transactions?.length}
          className="btn-secondary-pill px-4 py-2 text-xs font-semibold disabled:opacity-40"
        >
          Export CSV Report
        </button>
      </div>

      {summary && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-2xl glass p-5 border border-[var(--border)] space-y-1">
            <span className="eyebrow-label text-[10px] text-[var(--text-muted)]">Net Collected Revenue</span>
            <div className="text-2xl font-serif italic text-[var(--accent)]">
              {currencySymbol}{(summary.netRevenueKobo / 100).toLocaleString()}
            </div>
            <div className="text-[11px] font-mono text-[var(--text-muted)]">
              Gross {currencySymbol}{(summary.grossRevenueKobo / 100).toLocaleString()}
            </div>
          </div>

          <div className="rounded-2xl glass p-5 border border-[var(--border)] space-y-1">
            <span className="eyebrow-label text-[10px] text-[var(--text-muted)]">Reconciled Settlements</span>
            <div className="text-2xl font-serif italic text-[var(--text)]">
              {currencySymbol}{(summary.reconciledRevenueKobo / 100).toLocaleString()}
            </div>
            <div className="text-[11px] font-mono text-[var(--attention)]">
              {summary.unreconciledCount} pending reconciliation
            </div>
          </div>

          <div className="rounded-2xl glass p-5 border border-[var(--border)] space-y-1">
            <span className="eyebrow-label text-[10px] text-[var(--text-muted)]">Outstanding Balances</span>
            <div className="text-2xl font-serif italic text-[var(--gold)]">
              {currencySymbol}{(summary.outstandingBalanceKobo / 100).toLocaleString()}
            </div>
            <div className="text-[11px] font-mono text-[var(--text-muted)]">
              {summary.outstandingCount} active unpaid bookings
            </div>
          </div>

          <div className="rounded-2xl glass p-5 border border-[var(--border)] space-y-1">
            <span className="eyebrow-label text-[10px] text-[var(--text-muted)]">Refunds Issued</span>
            <div className="text-2xl font-serif italic text-[var(--critical)]">
              {currencySymbol}{(summary.refundedTotalKobo / 100).toLocaleString()}
            </div>
            <div className="text-[11px] font-mono text-[var(--text-muted)]">
              {summary.refundsCount} processed refunds
            </div>
          </div>
        </div>
      )}

      {/* Channel Breakdown */}
      {(data?.providerBreakdown || []).length > 0 && (
        <div className="rounded-3xl glass p-5 border border-[var(--border)] flex flex-wrap gap-4 items-center justify-between text-xs">
          <div className="font-bold text-[var(--text)]">Channel Breakdown</div>
          <div className="flex flex-wrap gap-3">
            {data.providerBreakdown.map((pb: any) => (
              <div key={pb.provider} className="px-3.5 py-2 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] font-mono">
                <span className="uppercase font-bold text-[var(--accent)] mr-2">{pb.provider.replace('_', ' ')}</span>
                <span className="text-[var(--text)]">{currencySymbol}{(pb.totalKobo / 100).toLocaleString()}</span>{' '}
                <span className="text-[var(--text-muted)]">({pb.count} tx)</span>
              </div>
            ))}
          </div>
        </div>
      )}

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

      {/* Tabs & Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'transactions', label: 'Transactions & Reconciliation' },
            { id: 'outstanding', label: `Outstanding Balances (${summary?.outstandingCount ?? 0})` },
            { id: 'refunds', label: `Refunds Ledger (${summary?.refundsCount ?? 0})` }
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

        {tab === 'transactions' && (
          <div className="flex flex-wrap gap-2 text-xs">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-1.5 rounded-full bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
            >
              <option value="ALL">All statuses</option>
              <option value="successful">Successful</option>
              <option value="pending">Pending</option>
              <option value="refunded">Refunded</option>
              <option value="failed">Failed</option>
            </select>
            <select
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value)}
              className="px-3 py-1.5 rounded-full bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
            >
              <option value="ALL">All providers</option>
              <option value="paystack">Paystack</option>
              <option value="cash_pos">Cash / POS</option>
              <option value="bank_transfer">Bank Transfer</option>
            </select>
            <select
              value={reconciledFilter}
              onChange={(e) => setReconciledFilter(e.target.value)}
              className="px-3 py-1.5 rounded-full bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
            >
              <option value="all">All reconciliation states</option>
              <option value="unreconciled">Unreconciled only</option>
              <option value="reconciled">Reconciled only</option>
            </select>
          </div>
        )}
      </div>

      {/* Tab Views */}
      {loading ? (
        <div className="rounded-3xl glass p-8 border border-[var(--border)] text-xs font-mono text-[var(--text-muted)]">
          Loading financial ledger...
        </div>
      ) : tab === 'transactions' ? (
        <div className="rounded-3xl glass p-6 border border-[var(--border)] overflow-x-auto">
          {(data?.transactions || []).length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-8 text-center">No transactions matched your filters.</p>
          ) : (
            <table className="w-full text-left text-xs border-collapse min-w-[820px]">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--text-muted)] font-mono text-[11px] uppercase">
                  <th className="py-3 px-3">Ref &amp; Booking</th>
                  <th className="py-3 px-3">Patient</th>
                  <th className="py-3 px-3">Channel</th>
                  <th className="py-3 px-3">Amount</th>
                  <th className="py-3 px-3">Status &amp; Reconciliation</th>
                  <th className="py-3 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {data.transactions.map((t: any) => (
                  <tr key={t.id} className="hover:bg-[var(--surface)]/40">
                    <td className="py-3.5 px-3 font-mono">
                      <div className="font-bold text-[var(--accent)]">{t.transactionReference}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">Booking: {t.bookingReference}</div>
                    </td>
                    <td className="py-3.5 px-3">
                      <div className="font-semibold text-[var(--text)]">{t.patientName}</div>
                      <div className="text-[10px] font-mono text-[var(--text-muted)]">
                        {new Date(t.createdAt).toLocaleString()}
                      </div>
                    </td>
                    <td className="py-3.5 px-3 font-mono uppercase text-[11px]">{t.provider.replace('_', ' ')}</td>
                    <td className="py-3.5 px-3 font-mono font-bold text-[var(--text)]">
                      {currencySymbol}{(t.amountKobo / 100).toLocaleString()}
                      {t.refundedKobo > 0 && (
                        <div className="text-[10px] text-[var(--critical)]">
                          Refunded: {currencySymbol}{(t.refundedKobo / 100).toLocaleString()}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-3">
                      <div className="font-mono uppercase text-[11px] font-bold">{t.status}</div>
                      {t.reconciledAt ? (
                        <div className="text-[10px] text-emerald-600 font-mono">
                          Reconciled by {t.reconciledByName || 'Finance'}
                        </div>
                      ) : t.status === 'successful' ? (
                        <div className="text-[10px] text-[var(--attention)] font-mono">Awaiting reconciliation</div>
                      ) : null}
                    </td>
                    <td className="py-3.5 px-3 text-right space-x-2 whitespace-nowrap">
                      {canManage && t.status === 'successful' && !t.reconciledAt && (
                        <button
                          disabled={busy}
                          onClick={() => runFinanceAction({ action: 'reconcile', paymentId: t.id }, `Reconciled ${t.transactionReference}`)}
                          className="btn-secondary-pill px-3 py-1 text-[11px] font-semibold"
                        >
                          Reconcile
                        </button>
                      )}
                      {canRefund && t.status === 'successful' && t.amountKobo > t.refundedKobo && (
                        <button
                          onClick={() => {
                            setRefundTarget(t);
                            setRefundNgn(String(((t.amountKobo - t.refundedKobo) / 100).toFixed(2)));
                          }}
                          className="px-3 py-1 rounded-full bg-red-500/10 border border-[var(--critical)]/30 text-[var(--critical)] text-[11px] font-bold hover:bg-red-500/20"
                        >
                          Refund
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : tab === 'outstanding' ? (
        <div className="rounded-3xl glass p-6 border border-[var(--border)] overflow-x-auto">
          {(data?.outstandingBookings || []).length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-8 text-center">Zero unpaid bookings outstanding.</p>
          ) : (
            <table className="w-full text-left text-xs border-collapse min-w-[660px]">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--text-muted)] font-mono text-[11px] uppercase">
                  <th className="py-3 px-3">Booking Ref</th>
                  <th className="py-3 px-3">Patient</th>
                  <th className="py-3 px-3">Schedule</th>
                  <th className="py-3 px-3">Amount Due</th>
                  {canRecordIntake && <th className="py-3 px-3 text-right">Collect Payment</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {data.outstandingBookings.map((b: any) => (
                  <tr key={b.id}>
                    <td className="py-3.5 px-3 font-mono font-bold text-[var(--accent)]">{b.reference}</td>
                    <td className="py-3.5 px-3">
                      <div className="font-semibold text-[var(--text)]">{b.patientName}</div>
                      <div className="text-[10px] font-mono text-[var(--text-muted)]">{b.patientPhone || '—'}</div>
                    </td>
                    <td className="py-3.5 px-3 font-mono text-[11px] text-[var(--text-muted)]">
                      {b.scheduledDate} · {b.status.replace(/_/g, ' ')}
                    </td>
                    <td className="py-3.5 px-3 font-mono font-bold text-[var(--gold)]">
                      {currencySymbol}{(b.totalKobo / 100).toLocaleString()}
                    </td>
                    {canRecordIntake && (
                      <td className="py-3.5 px-3 text-right space-x-2">
                        <button
                          disabled={busy}
                          onClick={() =>
                            runFinanceAction({ action: 'record_payment', bookingId: b.id, provider: 'cash_pos' }, `Recorded Cash/POS payment for ${b.reference}`)
                          }
                          className="btn-primary-pill px-3.5 py-1.5 text-[11px] font-bold text-white"
                        >
                          Collect Cash/POS
                        </button>
                        <button
                          disabled={busy}
                          onClick={() =>
                            runFinanceAction({ action: 'record_payment', bookingId: b.id, provider: 'bank_transfer' }, `Recorded Bank Transfer for ${b.reference}`)
                          }
                          className="btn-secondary-pill px-3 py-1.5 text-[11px] font-semibold"
                        >
                          Bank Transfer
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : (
        <div className="rounded-3xl glass p-6 border border-[var(--border)] overflow-x-auto">
          {(data?.refunds || []).length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-8 text-center">No refunds issued for this laboratory.</p>
          ) : (
            <table className="w-full text-left text-xs border-collapse min-w-[680px]">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--text-muted)] font-mono text-[11px] uppercase">
                  <th className="py-3 px-3">Refund Ref</th>
                  <th className="py-3 px-3">Booking &amp; Patient</th>
                  <th className="py-3 px-3">Amount</th>
                  <th className="py-3 px-3">Reason</th>
                  <th className="py-3 px-3">Authorised By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {data.refunds.map((r: any) => (
                  <tr key={r.id}>
                    <td className="py-3.5 px-3 font-mono font-bold text-[var(--critical)]">{r.refundReference}</td>
                    <td className="py-3.5 px-3">
                      <div className="font-semibold text-[var(--text)]">{r.patientName}</div>
                      <div className="text-[10px] font-mono text-[var(--text-muted)]">{r.bookingReference}</div>
                    </td>
                    <td className="py-3.5 px-3 font-mono font-bold">
                      {currencySymbol}{(r.amountKobo / 100).toLocaleString()}
                    </td>
                    <td className="py-3.5 px-3 text-[var(--text)]">{r.reason}</td>
                    <td className="py-3.5 px-3 text-[11px] text-[var(--text-muted)]">
                      {r.processedByName} · {new Date(r.createdAt).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Issue Refund Modal */}
      {refundTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleRefundSubmit}
            className="w-full max-w-md rounded-3xl glass bg-[var(--bg-raised)] p-6 border border-[var(--critical)]/30 space-y-4 shadow-xl"
          >
            <div>
              <span className="eyebrow-label text-[10px] text-[var(--critical)]">Authorised Refund</span>
              <h3 className="text-lg font-extrabold text-[var(--text)]">Refund {refundTarget.bookingReference}</h3>
              <p className="text-xs font-mono text-[var(--text-muted)]">
                Tx: {refundTarget.transactionReference} · Max refundable: {currencySymbol}
                {((refundTarget.amountKobo - refundTarget.refundedKobo) / 100).toLocaleString()}
              </p>
            </div>

            <div className="space-y-3 text-xs">
              <input
                required
                type="number"
                step="0.01"
                min="1"
                max={(refundTarget.amountKobo - refundTarget.refundedKobo) / 100}
                value={refundNgn}
                onChange={(e) => setRefundNgn(e.target.value)}
                placeholder={`Refund Amount (${currencySymbol})`}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
              />
              <textarea
                required
                minLength={5}
                rows={3}
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="Reason for refund (stored permanently in financial audit log)..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setRefundTarget(null)} className="btn-secondary-pill px-4 py-2 text-xs font-semibold">
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2 rounded-full bg-red-600 text-white text-xs font-bold hover:bg-red-700 disabled:opacity-50"
              >
                {busy ? 'Processing...' : 'Confirm Refund'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
