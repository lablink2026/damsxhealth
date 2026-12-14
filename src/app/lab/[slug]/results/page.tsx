'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useLabOS } from '../../../../shared/components/LabOSShell';

const RESULT_STATUS_BADGE: Record<string, string> = {
  draft: 'bg-amber-500/15 text-[var(--attention)] border-[var(--attention)]/30',
  reviewed: 'bg-blue-500/15 text-blue-600 border-blue-500/30',
  approved: 'bg-emerald-500/15 text-emerald-600 border-emerald-500/30',
  amended: 'bg-purple-500/15 text-[var(--accent)] border-[var(--accent)]/30'
};

export default function LabResultsPage() {
  const { slug, hasPermission } = useLabOS();
  const canEnter = hasPermission('lab:results.enter');
  const canValidate = hasPermission('lab:results.validate');
  const canRelease = hasPermission('lab:results.release');

  const [tab, setTab] = useState<'pending' | 'all' | 'draft' | 'reviewed' | 'released' | 'critical'>('all');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Result Entry / Edit / Amend Modal State
  const [editorMode, setEditorMode] = useState<'new' | 'edit_draft' | 'amend' | null>(null);
  const [editorTarget, setEditorTarget] = useState<any>(null);
  const [editorValues, setEditorValues] = useState<
    Array<{ parameterName: string; value: string; unit: string; flag: 'normal' | 'abnormal' | 'critical'; referenceRangeText: string }>
  >([]);
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [amendReason, setAmendReason] = useState('');

  const loadResults = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (tab === 'draft') qs.set('status', 'draft');
      if (tab === 'reviewed') qs.set('status', 'reviewed');
      if (tab === 'critical') qs.set('flag', 'critical');

      const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/results?${qs.toString()}`, { cache: 'no-store' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to load results');
      setData(body);
      setError(null);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadResults();
  }, [slug, tab]);

  const openNewEntry = (order: any) => {
    const prefilled =
      (order.expectedRanges || []).length > 0
        ? order.expectedRanges.map((rr: any) => ({
            parameterName: rr.parameterName,
            value: '',
            unit: rr.unit || '',
            flag: 'normal' as const,
            referenceRangeText: rr.rangeText || ''
          }))
        : [
            {
              parameterName: order.testName,
              value: '',
              unit: '',
              flag: 'normal' as const,
              referenceRangeText: ''
            }
          ];
    setEditorMode('new');
    setEditorTarget(order);
    setEditorValues(prefilled);
    setClinicalNotes('');
    setAmendReason('');
  };

  const openEditOrAmend = (r: any, mode: 'edit_draft' | 'amend') => {
    const initial =
      (r.values || []).length > 0
        ? r.values.map((v: any) => ({
            parameterName: v.parameterName,
            value: v.value,
            unit: v.unit || '',
            flag: v.flag || 'normal',
            referenceRangeText: v.referenceRangeText || ''
          }))
        : [{ parameterName: r.testName, value: '', unit: '', flag: 'normal' as const, referenceRangeText: '' }];
    setEditorMode(mode);
    setEditorTarget(r);
    setEditorValues(initial);
    setClinicalNotes(r.clinicalNotes || '');
    setAmendReason('');
  };

  const submitEditor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editorTarget || !editorMode) return;
    setBusy(true);
    setError(null);
    setFeedback(null);

    try {
      const cleanValues = editorValues.map((v) => ({
        parameterName: v.parameterName,
        value: v.value,
        unit: v.unit || null,
        flag: v.flag,
        referenceRangeText: v.referenceRangeText || null
      }));

      let res: Response;
      if (editorMode === 'new') {
        res = await fetch(`/api/labs/${encodeURIComponent(slug)}/results`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            bookingId: editorTarget.bookingId,
            testId: editorTarget.testId,
            sampleId: editorTarget.sampleId || null,
            clinicalNotes: clinicalNotes || undefined,
            values: cleanValues
          })
        });
      } else if (editorMode === 'edit_draft') {
        res = await fetch(`/api/labs/${encodeURIComponent(slug)}/results/${editorTarget.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'update_draft',
            clinicalNotes: clinicalNotes || undefined,
            values: cleanValues
          })
        });
      } else {
        res = await fetch(`/api/labs/${encodeURIComponent(slug)}/results/${editorTarget.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'amend',
            reason: amendReason,
            clinicalNotes: clinicalNotes || undefined,
            values: cleanValues
          })
        });
      }

      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to save result');
      setFeedback(
        editorMode === 'amend'
          ? `Amended report signed & re-issued (QR Token: ${body.verificationToken}). Previous seal superseded.`
          : 'Draft result saved. Held in review queue until QA validation and authorized release.'
      );
      setEditorMode(null);
      setEditorTarget(null);
      await loadResults();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const triggerWorkflowAction = async (resultId: string, action: 'validate' | 'release', label: string) => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/results/${resultId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action })
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Workflow step failed');
      setFeedback(
        body.verificationToken
          ? `${label} Verification token minted: ${body.verificationToken}`
          : label
      );
      await loadResults();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const pendingOrders = data?.pendingOrders || [];
  const allResults = (data?.results || []).filter((r: any) =>
    tab === 'released' ? ['approved', 'amended'].includes(r.status) : true
  );

  return (
    <div className="space-y-6">
      <div className="rounded-[28px] glass p-6 sm:p-8 border border-[var(--border)] space-y-4">
        <div>
          <span className="eyebrow-label text-[var(--accent)]">Clinical Reporting &amp; Ed25519 Sign-Off</span>
          <h1 className="text-2xl font-extrabold text-[var(--text)]">Test Results &amp; Validation Workbench</h1>
          <p className="text-xs text-[var(--text-muted)]">
            Enter quantitative, qualitative, textual, or panel results. Reports are never auto-released — QA validation and authorized signatory approval mint the patient QR seal.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'pending', label: `Pending Entry (${pendingOrders.length})` },
            { id: 'all', label: 'All Entered Results' },
            { id: 'draft', label: 'Awaiting QA Validation' },
            { id: 'reviewed', label: 'Ready for Signatory Release' },
            { id: 'released', label: 'Released & Amended' },
            { id: 'critical', label: 'Critical Values Only' }
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as any)}
              className={`px-3.5 py-1.5 rounded-full text-[11px] font-bold border transition ${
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
          Loading clinical workbench...
        </div>
      ) : tab === 'pending' ? (
        <div className="rounded-3xl glass p-6 border border-[var(--border)] space-y-3">
          <h2 className="text-base font-bold text-[var(--text)]">Ordered Tests Awaiting Bench Entry</h2>
          {pendingOrders.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-8 text-center">All ordered tests already have result records started.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {pendingOrders.map((po: any) => (
                <div
                  key={`${po.bookingId}-${po.testId}`}
                  className="p-4 rounded-2xl bg-[var(--bg-raised)] border border-[var(--border)] flex items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <div className="font-bold text-[var(--text)]">
                      {po.testName} <span className="font-mono text-[var(--accent)]">({po.testCode})</span>
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {po.patientName} ({po.patientSex}) · {po.bookingReference}
                    </div>
                    <div className="text-[10px] font-mono text-[var(--text-muted)]">
                      Format: {po.resultType} · {po.sampleBarcode ? `Specimen ${po.sampleBarcode}` : 'No specimen linked yet'}
                    </div>
                  </div>
                  {canEnter && (
                    <button onClick={() => openNewEntry(po)} className="btn-primary-pill px-4 py-2 text-xs font-bold text-white whitespace-nowrap">
                      Enter Result
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {allResults.length === 0 ? (
            <div className="rounded-3xl glass p-8 border border-[var(--border)] text-center text-xs text-[var(--text-muted)]">
              No laboratory results matched the current filter.
            </div>
          ) : (
            allResults.map((r: any) => (
              <div
                key={r.id}
                className={`rounded-3xl glass p-6 border space-y-4 ${
                  r.criticalFlag ? 'border-[var(--critical)]/50' : 'border-[var(--border)]'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--border)]">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-xs text-[var(--accent)]">{r.bookingReference}</span>
                      <h2 className="text-base font-extrabold text-[var(--text)]">
                        {r.testName} ({r.testCode})
                      </h2>
                      <span className={`text-[10px] font-mono uppercase px-2.5 py-0.5 rounded-full border ${RESULT_STATUS_BADGE[r.status] || ''}`}>
                        {r.status} · v{r.versionNumber}
                      </span>
                      {r.criticalFlag && (
                        <span className="text-[10px] font-mono uppercase px-2.5 py-0.5 rounded-full bg-red-600 text-white font-bold">
                          CRITICAL FLAG
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] font-mono text-[var(--text-muted)] mt-0.5">
                      Patient: {r.patientName} ({r.patientSex}) · {r.sampleBarcode ? `Specimen ${r.sampleBarcode}` : 'Unlinked'} · Entered by{' '}
                      {r.scientistName || 'Staff'}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {canEnter && ['draft', 'reviewed'].includes(r.status) && (
                      <button
                        disabled={busy}
                        onClick={() => openEditOrAmend(r, 'edit_draft')}
                        className="btn-secondary-pill px-3.5 py-1.5 text-xs font-semibold"
                      >
                        Edit Values
                      </button>
                    )}
                    {canValidate && r.status === 'draft' && (
                      <button
                        disabled={busy}
                        onClick={() => triggerWorkflowAction(r.id, 'validate', 'Result QA validated.')}
                        className="btn-secondary-pill px-3.5 py-1.5 text-xs font-bold border-[var(--accent)] text-[var(--accent)]"
                      >
                        QA Validate
                      </button>
                    )}
                    {canRelease && ['draft', 'reviewed'].includes(r.status) && (
                      <button
                        disabled={busy}
                        onClick={() => triggerWorkflowAction(r.id, 'release', 'Report authorized & cryptographically signed!')}
                        className="btn-primary-pill px-4 py-1.5 text-xs font-bold text-white"
                      >
                        Authorize &amp; Release
                      </button>
                    )}
                    {canRelease && ['approved', 'amended'].includes(r.status) && (
                      <button
                        disabled={busy}
                        onClick={() => openEditOrAmend(r, 'amend')}
                        className="btn-secondary-pill px-3.5 py-1.5 text-xs font-semibold"
                      >
                        Amend Report
                      </button>
                    )}
                    {['approved', 'amended'].includes(r.status) && (
                      <a
                        href={`/api/labs/${encodeURIComponent(slug)}/results/${r.id}/report`}
                        target="_blank"
                        rel="noreferrer"
                        className="btn-primary-pill px-3.5 py-1.5 text-xs font-bold text-white"
                      >
                        Open Report / Print PDF
                      </a>
                    )}
                    {r.verificationToken && (
                      <Link
                        href={`/verify/${r.verificationToken}`}
                        target="_blank"
                        className="btn-secondary-pill px-3.5 py-1.5 text-xs font-semibold"
                      >
                        QR Seal
                      </Link>
                    )}
                  </div>
                </div>

                {/* Measured Parameters Table */}
                <div className="overflow-x-auto rounded-2xl border border-[var(--border)] bg-[var(--bg-raised)]">
                  <table className="w-full text-left text-xs border-collapse min-w-[560px]">
                    <thead>
                      <tr className="border-b border-[var(--border)] text-[var(--text-muted)] font-mono text-[10px] uppercase">
                        <th className="py-2.5 px-3">Parameter</th>
                        <th className="py-2.5 px-3">Result</th>
                        <th className="py-2.5 px-3">Reference Range</th>
                        <th className="py-2.5 px-3">Flag</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {(r.values || []).map((v: any) => (
                        <tr key={v.id}>
                          <td className="py-2.5 px-3 font-semibold text-[var(--text)]">{v.parameterName}</td>
                          <td className="py-2.5 px-3 font-mono font-bold text-[var(--text)]">
                            {v.value} {v.unit || ''}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[var(--text-muted)]">{v.referenceRangeText || '—'}</td>
                          <td className="py-2.5 px-3 font-mono uppercase font-bold">
                            <span
                              className={
                                v.flag === 'critical'
                                  ? 'text-[var(--critical)]'
                                  : v.flag === 'abnormal'
                                    ? 'text-[var(--attention)]'
                                    : 'text-emerald-600'
                              }
                            >
                              {v.flag}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[var(--text-muted)]">
                  <div>
                    {r.validatedByName ? `QA Checked: ${r.validatedByName}` : 'Pending QA validation'} ·{' '}
                    {r.approverName ? `Signed by ${r.approverName} (${r.approverLicenseNumber})` : 'Not released to patient yet'}
                  </div>
                  {r.clinicalNotes && <span className="text-[var(--text)]">Note: {r.clinicalNotes}</span>}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Result Entry / Edit / Amendment Modal */}
      {editorMode && editorTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={submitEditor}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl glass bg-[var(--bg-raised)] p-6 border border-[var(--border)] space-y-4 shadow-2xl text-xs"
          >
            <div>
              <span className="eyebrow-label text-[10px] text-[var(--accent)]">
                {editorMode === 'amend' ? 'Authorized Report Amendment' : 'Laboratory Bench Entry'}
              </span>
              <h3 className="text-lg font-extrabold text-[var(--text)]">
                {editorTarget.testName} ({editorTarget.testCode}) — {editorTarget.patientName}
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                {editorMode === 'amend'
                  ? 'Amending supersedes any prior QR verification token and records a signed audit trail.'
                  : 'Saving enters a protected draft only. Separate authorized sign-off is required before patient release.'}
              </p>
            </div>

            {editorMode === 'amend' && (
              <div>
                <label className="block font-bold text-[var(--critical)] mb-1">Amendment Reason *</label>
                <input
                  required
                  minLength={5}
                  value={amendReason}
                  onChange={(e) => setAmendReason(e.target.value)}
                  placeholder="Describe clinical reason for report revision..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg)] border border-[var(--critical)]/40 text-[var(--text)]"
                />
              </div>
            )}

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[var(--text)]">Measured Parameters ({editorValues.length})</span>
                <button
                  type="button"
                  onClick={() =>
                    setEditorValues((prev) => [
                      ...prev,
                      { parameterName: '', value: '', unit: '', flag: 'normal', referenceRangeText: '' }
                    ])
                  }
                  className="text-[var(--accent)] font-bold hover:underline"
                >
                  + Add Panel Parameter
                </button>
              </div>

              {editorValues.map((row, idx) => (
                <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 p-3 rounded-xl bg-[var(--bg)] border border-[var(--border)]">
                  <input
                    required
                    placeholder="Parameter"
                    value={row.parameterName}
                    onChange={(e) =>
                      setEditorValues((prev) => prev.map((it, i) => (i === idx ? { ...it, parameterName: e.target.value } : it)))
                    }
                    className="sm:col-span-4 px-2.5 py-1.5 rounded-lg bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
                  />
                  <input
                    required
                    placeholder="Value (numeric/text)"
                    value={row.value}
                    onChange={(e) =>
                      setEditorValues((prev) => prev.map((it, i) => (i === idx ? { ...it, value: e.target.value } : it)))
                    }
                    className="sm:col-span-3 px-2.5 py-1.5 rounded-lg bg-[var(--bg-raised)] border border-[var(--border)] font-mono text-[var(--text)]"
                  />
                  <input
                    placeholder="Unit"
                    value={row.unit}
                    onChange={(e) =>
                      setEditorValues((prev) => prev.map((it, i) => (i === idx ? { ...it, unit: e.target.value } : it)))
                    }
                    className="sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-[var(--bg-raised)] border border-[var(--border)] font-mono text-[var(--text)]"
                  />
                  <select
                    value={row.flag}
                    onChange={(e) =>
                      setEditorValues((prev) => prev.map((it, i) => (i === idx ? { ...it, flag: e.target.value as any } : it)))
                    }
                    className="sm:col-span-3 px-2.5 py-1.5 rounded-lg bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
                  >
                    <option value="normal">Auto / Normal</option>
                    <option value="abnormal">Abnormal</option>
                    <option value="critical">CRITICAL</option>
                  </select>
                </div>
              ))}
            </div>

            <textarea
              rows={2}
              placeholder="Bench scientist clinical comments (optional)..."
              value={clinicalNotes}
              onChange={(e) => setClinicalNotes(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
            />

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setEditorMode(null);
                  setEditorTarget(null);
                }}
                className="btn-secondary-pill px-4 py-2 font-semibold"
              >
                Cancel
              </button>
              <button type="submit" disabled={busy} className="btn-primary-pill px-5 py-2 font-bold text-white">
                {busy ? 'Saving...' : editorMode === 'amend' ? 'Sign & Issue Amended Report' : 'Save Draft Result'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
