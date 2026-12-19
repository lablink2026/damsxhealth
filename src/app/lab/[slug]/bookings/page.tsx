'use client';

import React, { useEffect, useState } from 'react';
import { useLabOS } from '../../../../shared/components/LabOSShell';

const STATUS_BADGES: Record<string, string> = {
  booked: 'bg-amber-500/15 text-[var(--attention)] border-[var(--attention)]/30',
  confirmed: 'bg-blue-500/15 text-blue-600 border-blue-500/30',
  collector_assigned: 'bg-indigo-500/15 text-indigo-600 border-indigo-500/30',
  sample_collected: 'bg-purple-500/15 text-[var(--accent)] border-[var(--accent)]/30',
  processing: 'bg-[var(--accent)]/15 text-[var(--accent)] border-[var(--accent)]/30',
  results_ready: 'bg-emerald-500/15 text-emerald-600 border-emerald-500/30',
  cancelled: 'bg-red-500/10 text-[var(--critical)] border-[var(--critical)]/30'
};

export default function LabBookingsPage() {
  const { slug, lab, hasPermission } = useLabOS();
  const canManage = hasPermission('lab:bookings.manage');
  const canCollect = hasPermission('lab:samples.collect') || canManage;
  const canTakePayment = hasPermission('lab:finance.manage') || canManage;

  const [loading, setLoading] = useState(true);
  const [bookings, setBookings] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [collectors, setCollectors] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState('ALL');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [q, setQ] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Action form state for selected booking
  const [assignDeptId, setAssignDeptId] = useState('');
  const [assignCollectorId, setAssignCollectorId] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [reschedDate, setReschedDate] = useState('');
  const [reschedSlot, setReschedSlot] = useState('09:00 - 10:00 AM');
  const [sampleType, setSampleType] = useState('');
  const [sampleNotes, setSampleNotes] = useState('');
  const [patientMsg, setPatientMsg] = useState('');
  const [payProvider, setPayProvider] = useState<'cash_pos' | 'bank_transfer' | 'pos'>('cash_pos');

  const loadBookings = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'ALL') qs.set('status', statusFilter);
      if (deptFilter !== 'ALL') qs.set('departmentId', deptFilter);
      if (q.trim()) qs.set('q', q.trim());

      const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/bookings?${qs.toString()}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load bookings');
      setBookings(data.bookings || []);
      setDepartments(data.departments || []);
      setCollectors(data.collectors || []);

      if (data.bookings?.length > 0 && !selectedId) {
        setSelectedId(data.bookings[0].id);
      }
      setError(null);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBookings();
  }, [slug, statusFilter, deptFilter]);

  const selected = bookings.find((b) => b.id === selectedId) || null;

  useEffect(() => {
    if (selected) {
      setAssignDeptId(selected.assignedDepartmentId || selected.items?.[0]?.departmentId || '');
      setAssignCollectorId(selected.phlebotomistId || '');
      setReschedDate(selected.scheduledDate || '');
      setReschedSlot(selected.scheduledSlot || '09:00 - 10:00 AM');
      setSampleType(selected.items?.[0]?.sampleType || 'Whole Blood');
    }
  }, [selectedId, bookings.length]);

  const runAction = async (payload: Record<string, any>, successLabel: string) => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    setFeedback(null);

    try {
      const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/bookings/${selected.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Operation failed');
      setFeedback(data.sampleBarcode ? `${successLabel} (Barcode: ${data.sampleBarcode})` : successLabel);
      setRejectReason('');
      setSampleNotes('');
      setPatientMsg('');
      await loadBookings();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const currencySymbol = lab.currencyCode === 'NGN' ? '₦' : `${lab.currencyCode} `;

  return (
    <div className="space-y-6">
      <div className="rounded-[28px] glass p-6 sm:p-8 border border-[var(--border)] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <span className="eyebrow-label text-[var(--accent)]">Front Desk &amp; Dispatch</span>
            <h1 className="text-2xl font-extrabold text-[var(--text)]">Booking Management</h1>
            <p className="text-xs text-[var(--text-muted)]">
              Accept appointments, route to diagnostic departments, dispatch phlebotomists, log collections, and track reception payments.
            </p>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              loadBookings();
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              placeholder="Search ref, patient, phone..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="px-4 py-2 rounded-full bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)] outline-none w-52"
            />
            <button type="submit" className="btn-secondary-pill px-4 py-2 text-xs font-semibold">
              Search
            </button>
          </form>
        </div>

        {/* Status & Department Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {['ALL', 'booked', 'confirmed', 'collector_assigned', 'sample_collected', 'processing', 'results_ready', 'cancelled'].map((st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-full text-[11px] font-semibold transition border ${
                  statusFilter === st
                    ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                    : 'bg-[var(--bg-raised)] text-[var(--text-muted)] border-[var(--border)] hover:text-[var(--text)]'
                }`}
              >
                {st === 'ALL' ? 'All Bookings' : st.replace(/_/g, ' ')}
              </button>
            ))}
          </div>

          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="px-3.5 py-1.5 rounded-full bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)] outline-none"
          >
            <option value="ALL">All departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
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

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Bookings List */}
        <div className="xl:col-span-7 space-y-3">
          {loading ? (
            <div className="rounded-3xl glass p-8 text-xs font-mono text-[var(--text-muted)] border border-[var(--border)]">
              Loading facility bookings...
            </div>
          ) : bookings.length === 0 ? (
            <div className="rounded-3xl glass p-8 text-center text-xs text-[var(--text-muted)] border border-[var(--border)]">
              No bookings matched your selected filters.
            </div>
          ) : (
            bookings.map((b) => (
              <button
                key={b.id}
                onClick={() => setSelectedId(b.id)}
                className={`w-full text-left rounded-2xl p-4 sm:p-5 border transition ${
                  selected?.id === b.id
                    ? 'bg-[var(--bg-raised)] border-[var(--accent)] shadow-md'
                    : 'glass border-[var(--border)] hover:border-[var(--accent)]/50'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-xs text-[var(--accent)]">{b.reference}</span>
                    <span className={`text-[10px] font-mono px-2.5 py-0.5 rounded-full border capitalize ${STATUS_BADGES[b.status] || ''}`}>
                      {b.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <span className="text-xs font-bold text-[var(--text)]">
                    {currencySymbol}{(b.totalKobo / 100).toLocaleString()}
                  </span>
                </div>

                <div className="mt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <div>
                    <div className="font-bold text-sm text-[var(--text)]">{b.patient.fullName}</div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {b.items.map((it: any) => it.code).join(', ') || 'Diagnostic order'} ·{' '}
                      {b.collectionType === 'home_collection' ? 'Home Phlebotomy' : 'Walk-in'}
                    </div>
                  </div>
                  <div className="text-left sm:text-right text-[11px] font-mono text-[var(--text-muted)]">
                    <div>{b.scheduledDate} · {b.scheduledSlot}</div>
                    <div className={b.outstandingKobo > 0 ? 'text-[var(--attention)] font-bold' : 'text-emerald-600'}>
                      Payment: {b.paymentStatus}
                    </div>
                  </div>
                </div>
              </button>
            ))
          )}
        </div>

        {/* Selected Booking Action Panel */}
        <div className="xl:col-span-5">
          {!selected ? (
            <div className="rounded-3xl glass p-8 border border-[var(--border)] text-center text-xs text-[var(--text-muted)]">
              Select a booking from the queue to inspect or act on it.
            </div>
          ) : (
            <div className="rounded-3xl glass p-6 border border-[var(--border)] space-y-5">
              <div className="flex items-start justify-between gap-2 pb-4 border-b border-[var(--border)]">
                <div>
                  <div className="font-mono text-xs font-bold text-[var(--accent)]">{selected.reference}</div>
                  <h2 className="text-lg font-extrabold text-[var(--text)]">{selected.patient.fullName}</h2>
                  <p className="text-[11px] font-mono text-[var(--text-muted)]">
                    {selected.patient.phone || 'No phone'} · {selected.patient.email || 'No email'}
                  </p>
                  {selected.collectionAddress && (
                    <p className="text-[11px] text-[var(--text)] mt-1">
                      <strong>Collection Address:</strong> {selected.collectionAddress}
                    </p>
                  )}
                </div>
                <span className={`text-[10px] font-mono px-2.5 py-1 rounded-full border capitalize ${STATUS_BADGES[selected.status] || ''}`}>
                  {selected.status.replace(/_/g, ' ')}
                </span>
              </div>

              {/* Tests & Samples */}
              <div className="space-y-2 text-xs">
                <div className="font-bold text-[var(--text)]">Ordered Tests ({selected.items.length})</div>
                <div className="space-y-1">
                  {selected.items.map((it: any, idx: number) => (
                    <div key={idx} className="flex justify-between p-2 rounded-lg bg-[var(--bg-raised)] border border-[var(--border)]">
                      <span>{it.name} <span className="font-mono text-[var(--text-muted)]">({it.code})</span></span>
                      <span className="font-mono font-semibold">{currencySymbol}{(it.priceKobo / 100).toLocaleString()}</span>
                    </div>
                  ))}
                </div>
                {selected.samples.length > 0 && (
                  <div className="pt-2 space-y-1">
                    <div className="font-bold text-[var(--text)]">Logged Specimens</div>
                    {selected.samples.map((s: any) => (
                      <div key={s.id} className="p-2 rounded-lg bg-[var(--accent)]/10 border border-[var(--accent)]/25 font-mono text-[11px] flex justify-between">
                        <span>{s.barcode} ({s.sampleType})</span>
                        <span className="uppercase">{s.currentStage.replace(/_/g, ' ')}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Accept / Department & Collector Assignment */}
              {canManage && selected.status !== 'cancelled' && (
                <div className="space-y-3 pt-3 border-t border-[var(--border)]">
                  <div className="text-xs font-bold text-[var(--text)]">Accept, Route &amp; Assign</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <select
                      value={assignDeptId}
                      onChange={(e) => setAssignDeptId(e.target.value)}
                      className="px-3 py-2 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)]"
                    >
                      <option value="">-- Department --</option>
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>

                    <select
                      value={assignCollectorId}
                      onChange={(e) => setAssignCollectorId(e.target.value)}
                      className="px-3 py-2 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)]"
                    >
                      <option value="">-- Phlebotomist --</option>
                      {collectors.map((c) => (
                        <option key={c.userId} value={c.userId}>
                          {c.fullName} ({c.subRole})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {selected.status === 'booked' && (
                      <button
                        disabled={busy}
                        onClick={() =>
                          runAction({ action: 'accept', departmentId: assignDeptId || null }, 'Booking accepted and confirmed')
                        }
                        className="btn-primary-pill px-4 py-2 text-xs font-bold text-white"
                      >
                        Accept Booking
                      </button>
                    )}
                    <button
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          { action: 'assign', departmentId: assignDeptId || null, phlebotomistId: assignCollectorId || null },
                          'Department & collector assignment updated'
                        )
                      }
                      className="btn-secondary-pill px-4 py-2 text-xs font-semibold"
                    >
                      Save Assignment
                    </button>
                    {['sample_collected', 'collector_assigned', 'confirmed'].includes(selected.status) && (
                      <button
                        disabled={busy}
                        onClick={() => runAction({ action: 'update_status', status: 'processing' }, 'Booking moved to processing')}
                        className="btn-secondary-pill px-4 py-2 text-xs font-semibold"
                      >
                        Mark Processing
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Record Sample Collection */}
              {canCollect && selected.status !== 'cancelled' && selected.status !== 'results_ready' && (
                <div className="space-y-2 pt-3 border-t border-[var(--border)]">
                  <div className="text-xs font-bold text-[var(--text)]">Record Specimen Collection</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={sampleType}
                      onChange={(e) => setSampleType(e.target.value)}
                      placeholder="Sample type (e.g. EDTA Blood)"
                      className="px-3 py-2 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)]"
                    />
                    <input
                      type="text"
                      value={sampleNotes}
                      onChange={(e) => setSampleNotes(e.target.value)}
                      placeholder="Collection notes (optional)"
                      className="px-3 py-2 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)]"
                    />
                  </div>
                  <button
                    disabled={busy}
                    onClick={() =>
                      runAction({ action: 'record_collection', sampleType, notes: sampleNotes || undefined }, 'Sample collected & barcoded')
                    }
                    className="btn-primary-pill px-4 py-2 text-xs font-bold text-white"
                  >
                    Log Sample Collection
                  </button>
                </div>
              )}

              {/* Reception / Walk-in Payment Intake */}
              {canTakePayment && selected.outstandingKobo > 0 && selected.status !== 'cancelled' && (
                <div className="space-y-2 pt-3 border-t border-[var(--border)]">
                  <div className="text-xs font-bold text-[var(--text)]">
                    Collect Outstanding Payment ({currencySymbol}{(selected.outstandingKobo / 100).toLocaleString()})
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <select
                      value={payProvider}
                      onChange={(e) => setPayProvider(e.target.value as any)}
                      className="px-3 py-2 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)]"
                    >
                      <option value="cash_pos">Cash / POS Terminal</option>
                      <option value="bank_transfer">Bank Transfer</option>
                      <option value="pos">Card POS Receipt</option>
                    </select>
                    <button
                      disabled={busy}
                      onClick={() => runAction({ action: 'record_payment', provider: payProvider }, 'Payment recorded & booking marked paid')}
                      className="btn-primary-pill px-4 py-2 text-xs font-bold text-white"
                    >
                      Mark Paid
                    </button>
                  </div>
                </div>
              )}

              {/* Reschedule & Communicate */}
              {canManage && selected.status !== 'cancelled' && (
                <div className="space-y-3 pt-3 border-t border-[var(--border)]">
                  <div className="text-xs font-bold text-[var(--text)]">Reschedule &amp; Patient Communication</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="date"
                      value={reschedDate}
                      onChange={(e) => setReschedDate(e.target.value)}
                      className="px-3 py-2 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)]"
                    />
                    <input
                      type="text"
                      value={reschedSlot}
                      onChange={(e) => setReschedSlot(e.target.value)}
                      placeholder="Time slot"
                      className="px-3 py-2 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)]"
                    />
                  </div>
                  <button
                    disabled={busy || !reschedDate}
                    onClick={() =>
                      runAction({ action: 'reschedule', scheduledDate: reschedDate, scheduledSlot: reschedSlot }, 'Appointment rescheduled')
                    }
                    className="btn-secondary-pill px-3.5 py-1.5 text-xs font-semibold"
                  >
                    Update Schedule
                  </button>

                  <div className="flex gap-2 pt-2">
                    <input
                      type="text"
                      value={patientMsg}
                      onChange={(e) => setPatientMsg(e.target.value)}
                      placeholder="Send message/prep reminder to patient..."
                      className="flex-1 px-3 py-2 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)]"
                    />
                    <button
                      disabled={busy || patientMsg.trim().length < 3}
                      onClick={() => runAction({ action: 'message_patient', message: patientMsg }, 'Message dispatched to patient')}
                      className="btn-secondary-pill px-3.5 py-2 text-xs font-semibold"
                    >
                      Notify
                    </button>
                  </div>
                </div>
              )}

              {/* Reject / Cancel */}
              {canManage && selected.status !== 'cancelled' && selected.status !== 'results_ready' && (
                <div className="space-y-2 pt-3 border-t border-[var(--border)]">
                  <div className="text-xs font-bold text-[var(--critical)]">Reject / Cancel Request</div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="Reason for rejection or cancellation..."
                      className="flex-1 px-3 py-2 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)]"
                    />
                    <button
                      disabled={busy || rejectReason.trim().length < 3}
                      onClick={() => runAction({ action: 'reject', reason: rejectReason }, 'Booking rejected/cancelled')}
                      className="px-3.5 py-2 rounded-xl bg-red-500/15 text-[var(--critical)] border border-[var(--critical)]/30 text-xs font-bold hover:bg-red-500/25 disabled:opacity-50"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
