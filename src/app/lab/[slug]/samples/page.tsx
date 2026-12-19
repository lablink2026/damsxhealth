'use client';

import React, { useEffect, useState } from 'react';
import { useLabOS } from '../../../../shared/components/LabOSShell';

const STAGE_ORDER = ['registered', 'collected', 'received', 'processing', 'completed', 'validated', 'released'] as const;

const STAGE_BADGE: Record<string, string> = {
  registered: 'bg-slate-500/15 text-slate-600 border-slate-500/30',
  collected: 'bg-blue-500/15 text-blue-600 border-blue-500/30',
  received: 'bg-indigo-500/15 text-indigo-600 border-indigo-500/30',
  processing: 'bg-[var(--accent)]/15 text-[var(--accent)] border-[var(--accent)]/30',
  completed: 'bg-teal-500/15 text-teal-600 border-teal-500/30',
  validated: 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30',
  released: 'bg-emerald-600 text-white border-emerald-600',
  rejected: 'bg-red-500/15 text-[var(--critical)] border-[var(--critical)]/30',
  recollection_requested: 'bg-amber-500/15 text-[var(--attention)] border-[var(--attention)]/30'
};

export default function LabSamplesPage() {
  const { slug, hasPermission } = useLabOS();
  const canCollect = hasPermission('lab:samples.collect') || hasPermission('lab:bookings.manage');
  const canProcess = hasPermission('lab:samples.process') || hasPermission('lab:samples.validate');
  const canValidate = hasPermission('lab:samples.validate') || hasPermission('lab:results.validate');

  const [loading, setLoading] = useState(true);
  const [samples, setSamples] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [activeBookings, setActiveBookings] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [stageFilter, setStageFilter] = useState('ALL');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [q, setQ] = useState('');

  const [showRegister, setShowRegister] = useState(false);
  const [regForm, setRegForm] = useState({
    bookingId: '',
    departmentId: '',
    sampleType: 'EDTA Whole Blood',
    collectionLocation: '',
    initialStage: 'collected',
    notes: ''
  });

  const [transitionNotes, setTransitionNotes] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [assignDeptId, setAssignDeptId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadSamples = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (stageFilter !== 'ALL') qs.set('stage', stageFilter);
      if (deptFilter !== 'ALL') qs.set('departmentId', deptFilter);
      if (q.trim()) qs.set('q', q.trim());

      const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/samples?${qs.toString()}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load samples');
      setSamples(data.samples || []);
      setDepartments(data.departments || []);
      setActiveBookings(data.activeBookings || []);

      if (data.samples?.length > 0 && !selectedId) {
        setSelectedId(data.samples[0].id);
      }
      if (data.activeBookings?.length > 0 && !regForm.bookingId) {
        setRegForm((prev) => ({
          ...prev,
          bookingId: data.activeBookings[0].id,
          departmentId: data.activeBookings[0].departmentId || ''
        }));
      }
      setError(null);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSamples();
  }, [slug, stageFilter, deptFilter]);

  const selected = samples.find((s) => s.id === selectedId) || null;

  useEffect(() => {
    if (selected) {
      setAssignDeptId(selected.departmentId || '');
    }
  }, [selectedId, samples.length]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/samples`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingId: regForm.bookingId,
          departmentId: regForm.departmentId || null,
          sampleType: regForm.sampleType,
          collectionLocation: regForm.collectionLocation || undefined,
          initialStage: regForm.initialStage,
          notes: regForm.notes || undefined
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Registration failed');
      setFeedback(`Registered specimen ${data.sample.barcode} (${data.sample.stage}).`);
      setShowRegister(false);
      await loadSamples();
      setSelectedId(data.sample.id);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const transitionStage = async (stage: string, extra?: Record<string, any>) => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/samples/${selected.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stage,
          departmentId: assignDeptId || null,
          notes: transitionNotes || undefined,
          ...extra
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Stage update failed');
      setFeedback(`Specimen ${data.sampleBarcode} transitioned to ${stage.toUpperCase()}.`);
      setTransitionNotes('');
      setRejectionReason('');
      await loadSamples();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-[28px] glass p-6 sm:p-8 border border-[var(--border)] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <span className="eyebrow-label text-[var(--accent)]">Chain of Custody</span>
            <h1 className="text-2xl font-extrabold text-[var(--text)]">Sample Lifecycle Tracking</h1>
            <p className="text-xs text-[var(--text-muted)]">
              Trace every specimen from registration through collection, bench processing, QA validation, release, and exception recollection.
            </p>
          </div>
          {canCollect && (
            <button onClick={() => setShowRegister((s) => !s)} className="btn-primary-pill px-4 py-2 text-xs font-bold text-white">
              {showRegister ? 'Close Form' : '+ Register Specimen'}
            </button>
          )}
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {['ALL', ...STAGE_ORDER, 'rejected', 'recollection_requested'].map((st) => (
              <button
                key={st}
                onClick={() => setStageFilter(st)}
                className={`px-3 py-1.5 rounded-full text-[11px] font-semibold border transition ${
                  stageFilter === st
                    ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                    : 'bg-[var(--bg-raised)] text-[var(--text-muted)] border-[var(--border)] hover:text-[var(--text)]'
                }`}
              >
                {st === 'ALL' ? 'All Stages' : st.replace(/_/g, ' ')}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              loadSamples();
            }}
            className="flex gap-2"
          >
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="px-3 py-1.5 rounded-full bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)]"
            >
              <option value="ALL">All departments</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              placeholder="Barcode, ref, patient..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="px-3.5 py-1.5 rounded-full bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)] w-44"
            />
            <button type="submit" className="btn-secondary-pill px-3.5 py-1.5 text-xs font-semibold">
              Find
            </button>
          </form>
        </div>
      </div>

      {showRegister && canCollect && (
        <form onSubmit={handleRegister} className="rounded-3xl glass p-6 border border-[var(--accent)]/30 space-y-4">
          <h2 className="text-base font-bold text-[var(--text)]">Register New Barcoded Specimen</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            <select
              required
              value={regForm.bookingId}
              onChange={(e) => setRegForm({ ...regForm, bookingId: e.target.value })}
              className="px-3 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
            >
              <option value="">-- Select Booking --</option>
              {activeBookings.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.reference} — {b.patientName}
                </option>
              ))}
            </select>
            <input
              required
              placeholder="Sample Type (e.g. EDTA Whole Blood)"
              value={regForm.sampleType}
              onChange={(e) => setRegForm({ ...regForm, sampleType: e.target.value })}
              className="px-3 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
            />
            <select
              value={regForm.departmentId}
              onChange={(e) => setRegForm({ ...regForm, departmentId: e.target.value })}
              className="px-3 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
            >
              <option value="">-- Processing Dept --</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <input
              placeholder="Collection Location (optional)"
              value={regForm.collectionLocation}
              onChange={(e) => setRegForm({ ...regForm, collectionLocation: e.target.value })}
              className="px-3 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
            />
            <select
              value={regForm.initialStage}
              onChange={(e) => setRegForm({ ...regForm, initialStage: e.target.value })}
              className="px-3 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
            >
              <option value="registered">REGISTERED (Label Generated)</option>
              <option value="collected">COLLECTED (Drawn)</option>
            </select>
            <input
              placeholder="Handling Notes (optional)"
              value={regForm.notes}
              onChange={(e) => setRegForm({ ...regForm, notes: e.target.value })}
              className="px-3 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
            />
          </div>
          <button type="submit" disabled={busy || !regForm.bookingId} className="btn-primary-pill px-5 py-2.5 text-xs font-bold text-white">
            {busy ? 'Generating Barcode...' : 'Register Specimen'}
          </button>
        </form>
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

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Specimen List */}
        <div className="xl:col-span-6 space-y-3">
          {loading ? (
            <div className="rounded-3xl glass p-8 border border-[var(--border)] text-xs font-mono text-[var(--text-muted)]">
              Loading specimens...
            </div>
          ) : samples.length === 0 ? (
            <div className="rounded-3xl glass p-8 border border-[var(--border)] text-center text-xs text-[var(--text-muted)]">
              No specimens matched the selected criteria.
            </div>
          ) : (
            samples.map((s) => (
              <button
                key={s.id}
                onClick={() => setSelectedId(s.id)}
                className={`w-full text-left rounded-2xl p-4 border transition ${
                  selected?.id === s.id
                    ? 'bg-[var(--bg-raised)] border-[var(--accent)] shadow-md'
                    : 'glass border-[var(--border)] hover:border-[var(--accent)]/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold text-xs text-[var(--accent)]">{s.sampleBarcode}</span>
                  <span className={`text-[10px] font-mono uppercase px-2.5 py-0.5 rounded-full border ${STAGE_BADGE[s.currentStage] || ''}`}>
                    {s.currentStage.replace(/_/g, ' ')}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap justify-between gap-1 text-xs">
                  <div>
                    <div className="font-bold text-[var(--text)]">{s.patientName}</div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {s.sampleType} · {s.departmentName || 'General'} {s.testCode ? `· ${s.testCode}` : ''}
                    </div>
                  </div>
                  <div className="text-right text-[11px] font-mono text-[var(--text-muted)]">
                    <div>Booking: {s.bookingReference}</div>
                    <div>{s.events.length} custody events</div>
                  </div>
                </div>
              </button>
            ))
          )}
        </div>

        {/* Chain of Custody Detail Panel */}
        <div className="xl:col-span-6">
          {!selected ? (
            <div className="rounded-3xl glass p-8 border border-[var(--border)] text-center text-xs text-[var(--text-muted)]">
              Select a barcoded specimen to advance stages or inspect processing history.
            </div>
          ) : (
            <div className="rounded-3xl glass p-6 border border-[var(--border)] space-y-5">
              <div className="flex items-start justify-between gap-2 pb-4 border-b border-[var(--border)]">
                <div>
                  <div className="font-mono text-sm font-extrabold text-[var(--accent)]">{selected.sampleBarcode}</div>
                  <h2 className="text-lg font-bold text-[var(--text)]">
                    {selected.patientName} · {selected.sampleType}
                  </h2>
                  <p className="text-[11px] font-mono text-[var(--text-muted)]">
                    Booking {selected.bookingReference} · {selected.collectionLocation || 'Lab Collection'}
                  </p>
                </div>
                <span className={`text-[10px] font-mono uppercase px-3 py-1 rounded-full border ${STAGE_BADGE[selected.currentStage] || ''}`}>
                  {selected.currentStage.replace(/_/g, ' ')}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-[var(--bg-raised)] p-3.5 rounded-2xl border border-[var(--border)]">
                <div>
                  <div className="text-[10px] font-mono text-[var(--text-muted)]">Collected By / At</div>
                  <div className="font-semibold text-[var(--text)]">{selected.phlebotomistName || '—'}</div>
                  <div className="text-[10px] font-mono text-[var(--text-muted)]">
                    {selected.collectedAt ? new Date(selected.collectedAt).toLocaleString() : 'Not drawn yet'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-mono text-[var(--text-muted)]">Received By / At</div>
                  <div className="font-semibold text-[var(--text)]">{selected.receivedByName || 'Pending reception'}</div>
                  <div className="text-[10px] font-mono text-[var(--text-muted)]">
                    {selected.receivedAt ? new Date(selected.receivedAt).toLocaleString() : '—'}
                  </div>
                </div>
              </div>

              {selected.rejectionReason && (
                <div className="p-3 rounded-xl bg-red-500/10 border border-[var(--critical)]/30 text-xs text-[var(--critical)]">
                  <strong>Exception Reason:</strong> {selected.rejectionReason} (Recollections: {selected.recollectionCount})
                </div>
              )}

              {/* Stage Controls */}
              <div className="space-y-3 pt-2 border-t border-[var(--border)]">
                <div className="text-xs font-bold text-[var(--text)]">7-Stage Lifecycle Controls</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <select
                    value={assignDeptId}
                    onChange={(e) => setAssignDeptId(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
                  >
                    <option value="">-- Processing Dept --</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    placeholder="Custody handoff note (optional)"
                    value={transitionNotes}
                    onChange={(e) => setTransitionNotes(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
                  />
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {canCollect && (
                    <button
                      disabled={busy}
                      onClick={() => transitionStage('collected')}
                      className="btn-secondary-pill px-3 py-1.5 text-[11px] font-semibold"
                    >
                      COLLECTED
                    </button>
                  )}
                  {canProcess && (
                    <>
                      <button
                        disabled={busy}
                        onClick={() => transitionStage('received')}
                        className="btn-secondary-pill px-3 py-1.5 text-[11px] font-semibold"
                      >
                        RECEIVED
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => transitionStage('processing')}
                        className="btn-secondary-pill px-3 py-1.5 text-[11px] font-semibold"
                      >
                        PROCESSING
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => transitionStage('completed')}
                        className="btn-secondary-pill px-3 py-1.5 text-[11px] font-semibold"
                      >
                        COMPLETED
                      </button>
                    </>
                  )}
                  {canValidate && (
                    <>
                      <button
                        disabled={busy}
                        onClick={() => transitionStage('validated')}
                        className="btn-primary-pill px-3 py-1.5 text-[11px] font-bold text-white"
                      >
                        VALIDATED
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => transitionStage('released')}
                        className="btn-primary-pill px-3 py-1.5 text-[11px] font-bold text-white"
                      >
                        RELEASED
                      </button>
                    </>
                  )}
                </div>

                {(canCollect || canProcess) && (
                  <div className="flex flex-wrap gap-2 pt-2">
                    <input
                      type="text"
                      value={rejectionReason}
                      onChange={(e) => setRejectionReason(e.target.value)}
                      placeholder="Rejection / recollection reason (e.g. Hemolyzed, QNS)..."
                      className="flex-1 px-3 py-2 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)]"
                    />
                    <button
                      disabled={busy || rejectionReason.trim().length < 5}
                      onClick={() => transitionStage('rejected', { rejectionReason })}
                      className="px-3 py-1.5 rounded-xl bg-red-500/15 text-[var(--critical)] border border-[var(--critical)]/30 text-[11px] font-bold disabled:opacity-40"
                    >
                      Reject
                    </button>
                    <button
                      disabled={busy || rejectionReason.trim().length < 5}
                      onClick={() => transitionStage('recollection_requested', { rejectionReason })}
                      className="px-3 py-1.5 rounded-xl bg-amber-500/15 text-[var(--attention)] border border-[var(--attention)]/30 text-[11px] font-bold disabled:opacity-40"
                    >
                      Recollect
                    </button>
                  </div>
                )}
              </div>

              {/* Chain-of-Custody History */}
              <div className="space-y-2.5 pt-3 border-t border-[var(--border)]">
                <div className="text-xs font-bold text-[var(--text)]">Processing History ({selected.events.length})</div>
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {selected.events.map((ev: any) => (
                    <div key={ev.id} className="p-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs flex justify-between gap-2">
                      <div>
                        <span className="font-mono font-bold uppercase text-[var(--accent)] mr-2">{ev.stage}</span>
                        <span className="text-[var(--text)]">{ev.notes}</span>
                        <div className="text-[10px] font-mono text-[var(--text-muted)]">Personnel: {ev.actorName}</div>
                      </div>
                      <div className="text-[10px] font-mono text-[var(--text-muted)] whitespace-nowrap">
                        {new Date(ev.timestamp).toLocaleString()}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
