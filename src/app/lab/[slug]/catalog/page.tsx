'use client';

import React, { useEffect, useState } from 'react';
import { useLabOS } from '../../../../shared/components/LabOSShell';

export default function LabDepartmentsAndCatalogPage() {
  const { slug, lab, hasPermission } = useLabOS();
  const canManage = hasPermission('lab:catalog.manage');
  const currencySymbol = lab.currencyCode === 'NGN' ? '₦' : `${lab.currencyCode} `;

  const [departments, setDepartments] = useState<any[]>([]);
  const [tests, setTests] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [deptForm, setDeptForm] = useState({ code: '', name: '', description: '' });
  const [showAddTest, setShowAddTest] = useState(false);
  const [testForm, setTestForm] = useState({
    code: '',
    name: '',
    departmentId: '',
    sampleType: 'Venous Blood (SST)',
    priceNgn: '5000',
    turnaroundHours: '4',
    resultType: 'numerical',
    preparationNotes: ''
  });

  const [expandedTestId, setExpandedTestId] = useState<string | null>(null);
  const [editingTest, setEditingTest] = useState<any>(null);
  const [rangeForm, setRangeForm] = useState({
    parameterName: '',
    lowValue: '',
    highValue: '',
    criticalLow: '',
    criticalHigh: '',
    unit: '',
    sex: 'all',
    textReference: ''
  });

  const [submitting, setSubmitting] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [dRes, cRes] = await Promise.all([
        fetch(`/api/labs/${encodeURIComponent(slug)}/departments`, { cache: 'no-store' }),
        fetch(`/api/labs/${encodeURIComponent(slug)}/catalog`, { cache: 'no-store' })
      ]);
      const dBody = await dRes.json();
      if (!dRes.ok) throw new Error(dBody.error || 'Failed to load departments');
      setDepartments(dBody.departments || []);

      const cBody = await cRes.json();
      if (!cRes.ok) throw new Error(cBody.error || 'Failed to load test catalog');
      setTests(cBody.tests || []);
      setError(null);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [slug]);

  const handleCreateDept = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setFeedback(null);

    try {
      const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/departments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(deptForm)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to create department');
      setDeptForm({ code: '', name: '', description: '' });
      setFeedback(`Department ${data.department.name} created.`);
      await loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleDept = async (departmentId: string, isActive: boolean) => {
    const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/departments`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ departmentId, isActive: !isActive })
    });
    if (res.ok) loadData();
  };

  const handleCreateTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/catalog`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_test',
          code: testForm.code,
          name: testForm.name,
          departmentId: testForm.departmentId || null,
          sampleType: testForm.sampleType,
          priceKobo: Math.round(Number(testForm.priceNgn || 0) * 100),
          turnaroundHours: Number(testForm.turnaroundHours || 4),
          resultType: testForm.resultType,
          preparationNotes: testForm.preparationNotes || undefined
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to create test');
      setFeedback(`Test ${data.test.name} (${data.test.code}) added to catalog.`);
      setShowAddTest(false);
      setTestForm({
        code: '',
        name: '',
        departmentId: '',
        sampleType: 'Venous Blood (SST)',
        priceNgn: '5000',
        turnaroundHours: '4',
        resultType: 'numerical',
        preparationNotes: ''
      });
      await loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveTestEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTest) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/catalog`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_test',
          testId: editingTest.id,
          name: editingTest.name,
          priceKobo: Math.round(Number(editingTest.priceNgn || 0) * 100),
          turnaroundHours: Number(editingTest.turnaroundHours),
          resultType: editingTest.resultType,
          departmentId: editingTest.departmentId || null,
          isActive: editingTest.isActive
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update test');
      setFeedback(`Updated test ${editingTest.code}.`);
      setEditingTest(null);
      await loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddRange = async (e: React.FormEvent, testId: string) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/catalog`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add_reference_range',
          testId,
          parameterName: rangeForm.parameterName,
          lowValue: rangeForm.lowValue !== '' ? Number(rangeForm.lowValue) : null,
          highValue: rangeForm.highValue !== '' ? Number(rangeForm.highValue) : null,
          criticalLow: rangeForm.criticalLow !== '' ? Number(rangeForm.criticalLow) : null,
          criticalHigh: rangeForm.criticalHigh !== '' ? Number(rangeForm.criticalHigh) : null,
          unit: rangeForm.unit || null,
          sex: rangeForm.sex,
          textReference: rangeForm.textReference || null
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to add reference range');
      setFeedback('Reference interval added.');
      setRangeForm({ parameterName: '', lowValue: '', highValue: '', criticalLow: '', criticalHigh: '', unit: '', sex: 'all', textReference: '' });
      await loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteRange = async (rangeId: string) => {
    const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/catalog`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'delete_range', rangeId })
    });
    if (res.ok) loadData();
  };

  return (
    <div className="space-y-6">
      <div className="rounded-[28px] glass p-6 sm:p-8 border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <span className="eyebrow-label text-[var(--accent)]">Diagnostic Taxonomy &amp; Pricing</span>
          <h1 className="text-2xl font-extrabold text-[var(--text)]">Departments, Tests &amp; Reference Intervals</h1>
          <p className="text-xs text-[var(--text-muted)]">
            Configure laboratory departments, test prices, turnaround SLAs, result formats (numerical, qualitative, textual, panel), and critical alert ranges.
          </p>
        </div>
        {canManage && (
          <button onClick={() => setShowAddTest((s) => !s)} className="btn-primary-pill px-4 py-2 text-xs font-bold text-white">
            {showAddTest ? 'Close Test Form' : '+ Add New Test'}
          </button>
        )}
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

      {showAddTest && canManage && (
        <form onSubmit={handleCreateTest} className="rounded-3xl glass p-6 border border-[var(--accent)]/30 space-y-4">
          <h2 className="text-base font-bold text-[var(--text)]">Create New Test / Panel</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <input
              required
              placeholder="Code (e.g. HBA1C)"
              value={testForm.code}
              onChange={(e) => setTestForm({ ...testForm, code: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] font-mono uppercase text-[var(--text)]"
            />
            <input
              required
              placeholder="Test Name"
              value={testForm.name}
              onChange={(e) => setTestForm({ ...testForm, name: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)] sm:col-span-2"
            />
            <select
              value={testForm.departmentId}
              onChange={(e) => setTestForm({ ...testForm, departmentId: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
            >
              <option value="">-- Assign Department --</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <input
              required
              placeholder="Sample Type"
              value={testForm.sampleType}
              onChange={(e) => setTestForm({ ...testForm, sampleType: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
            />
            <input
              required
              type="number"
              min="0"
              placeholder={`Price (${currencySymbol})`}
              value={testForm.priceNgn}
              onChange={(e) => setTestForm({ ...testForm, priceNgn: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
            />
            <input
              required
              type="number"
              min="1"
              placeholder="TAT (hours)"
              value={testForm.turnaroundHours}
              onChange={(e) => setTestForm({ ...testForm, turnaroundHours: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
            />
            <select
              value={testForm.resultType}
              onChange={(e) => setTestForm({ ...testForm, resultType: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
            >
              <option value="numerical">Numerical</option>
              <option value="qualitative">Qualitative</option>
              <option value="textual">Textual</option>
              <option value="panel">Structured Panel</option>
            </select>
          </div>
          <button type="submit" disabled={submitting} className="btn-primary-pill px-5 py-2.5 text-xs font-bold text-white">
            {submitting ? 'Saving...' : 'Save Test to Catalog'}
          </button>
        </form>
      )}

      {/* Departments Management */}
      <div className="rounded-[28px] glass p-6 sm:p-8 border border-[var(--border)] space-y-5">
        <h2 className="text-base font-bold text-[var(--text)]">Laboratory Departments ({departments.length})</h2>

        {canManage && (
          <form onSubmit={handleCreateDept} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <input
              type="text"
              required
              placeholder="Code (e.g. MOL)"
              value={deptForm.code}
              onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })}
              className="px-4 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs font-mono uppercase text-[var(--text)] outline-none"
            />
            <input
              type="text"
              required
              placeholder="Department Name"
              value={deptForm.name}
              onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })}
              className="px-4 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)] outline-none"
            />
            <input
              type="text"
              placeholder="Description (optional)"
              value={deptForm.description}
              onChange={(e) => setDeptForm({ ...deptForm, description: e.target.value })}
              className="px-4 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)] outline-none"
            />
            <button type="submit" disabled={submitting} className="btn-primary-pill px-4 py-2.5 text-xs font-bold text-white">
              {submitting ? 'Adding...' : '+ Add Department'}
            </button>
          </form>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {departments.map((d) => (
            <div key={d.id} className="p-4 rounded-2xl bg-[var(--bg-raised)] border border-[var(--border)] flex items-start justify-between gap-3 text-xs">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-[var(--accent)]">{d.code}</span>
                  <span className="font-bold text-[var(--text)]">{d.name}</span>
                </div>
                <div className="text-[10px] font-mono text-[var(--text-muted)]">{d.testCount} tests linked</div>
              </div>
              {canManage && (
                <button
                  onClick={() => handleToggleDept(d.id, d.isActive)}
                  className={`px-2.5 py-1 rounded-full text-[10px] font-semibold ${
                    d.isActive ? 'bg-[var(--accent)]/15 text-[var(--accent)]' : 'bg-red-500/15 text-[var(--critical)]'
                  }`}
                >
                  {d.isActive ? 'Active' : 'Disabled'}
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Interactive Test Catalog & Reference Range Management */}
      <div className="rounded-[28px] glass p-6 sm:p-8 border border-[var(--border)] space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-[var(--text)]">Managed Test Menu &amp; Reference Intervals ({tests.length})</h2>
        </div>

        {loading ? (
          <p className="text-xs font-mono text-[var(--text-muted)]">Loading catalog...</p>
        ) : (
          <div className="space-y-2.5">
            {tests.map((t) => {
              const isExpanded = expandedTestId === t.id;
              return (
                <div key={t.id} className="rounded-2xl bg-[var(--bg-raised)] border border-[var(--border)] p-4 text-xs space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-[var(--accent)]">{t.code}</span>
                        <span className="font-bold text-sm text-[var(--text)]">{t.name}</span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--text-muted)]">
                          {t.resultType}
                        </span>
                        {!t.isActive && (
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-red-500/15 text-[var(--critical)]">
                            Inactive
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] font-mono">
                        {t.departmentName || t.category} · {t.sampleType} · TAT {t.turnaroundHours}h · {t.referenceRanges.length} ref ranges
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-sm text-[var(--text)] mr-2">
                        {currencySymbol}{(t.priceKobo / 100).toLocaleString()}
                      </span>
                      <button
                        onClick={() => setExpandedTestId(isExpanded ? null : t.id)}
                        className="btn-secondary-pill px-3 py-1.5 text-[11px] font-semibold"
                      >
                        {isExpanded ? 'Hide Ranges' : 'Reference Ranges'}
                      </button>
                      {canManage && (
                        <button
                          onClick={() =>
                            setEditingTest({
                              ...t,
                              priceNgn: String((t.priceKobo / 100).toFixed(0))
                            })
                          }
                          className="btn-secondary-pill px-3 py-1.5 text-[11px] font-semibold"
                        >
                          Edit Test
                        </button>
                      )}
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="pt-3 border-t border-[var(--border)] space-y-3">
                      {t.referenceRanges.length === 0 ? (
                        <p className="text-[11px] text-[var(--text-muted)]">No structured reference intervals added yet.</p>
                      ) : (
                        <div className="space-y-1.5">
                          {t.referenceRanges.map((r: any) => (
                            <div
                              key={r.id}
                              className="p-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]"
                            >
                              <div>
                                <strong className="text-[var(--text)]">{r.parameterName}</strong> ({r.sex}) —{' '}
                                {r.textReference ||
                                  `${r.lowValue ?? '—'} to ${r.highValue ?? '—'} ${r.unit || ''}`}
                                {(r.criticalLow !== null || r.criticalHigh !== null) && (
                                  <span className="text-[var(--critical)] ml-2">
                                    Critical: &lt;{r.criticalLow ?? '—'} / &gt;{r.criticalHigh ?? '—'}
                                  </span>
                                )}
                              </div>
                              {canManage && (
                                <button
                                  onClick={() => handleDeleteRange(r.id)}
                                  className="text-[var(--critical)] hover:underline text-[10px]"
                                >
                                  Remove
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {canManage && (
                        <form onSubmit={(e) => handleAddRange(e, t.id)} className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2 pt-1">
                          <input
                            required
                            placeholder="Parameter Name"
                            value={rangeForm.parameterName}
                            onChange={(e) => setRangeForm({ ...rangeForm, parameterName: e.target.value })}
                            className="px-2.5 py-1.5 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
                          />
                          <input
                            type="number"
                            step="0.01"
                            placeholder="Low (opt)"
                            value={rangeForm.lowValue}
                            onChange={(e) => setRangeForm({ ...rangeForm, lowValue: e.target.value })}
                            className="px-2.5 py-1.5 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
                          />
                          <input
                            type="number"
                            step="0.01"
                            placeholder="High (opt)"
                            value={rangeForm.highValue}
                            onChange={(e) => setRangeForm({ ...rangeForm, highValue: e.target.value })}
                            className="px-2.5 py-1.5 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
                          />
                          <input
                            placeholder="Unit (e.g. mg/dL)"
                            value={rangeForm.unit}
                            onChange={(e) => setRangeForm({ ...rangeForm, unit: e.target.value })}
                            className="px-2.5 py-1.5 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
                          />
                          <input
                            type="number"
                            step="0.01"
                            placeholder="Crit Low (opt)"
                            value={rangeForm.criticalLow}
                            onChange={(e) => setRangeForm({ ...rangeForm, criticalLow: e.target.value })}
                            className="px-2.5 py-1.5 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
                          />
                          <input
                            type="number"
                            step="0.01"
                            placeholder="Crit High (opt)"
                            value={rangeForm.criticalHigh}
                            onChange={(e) => setRangeForm({ ...rangeForm, criticalHigh: e.target.value })}
                            className="px-2.5 py-1.5 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
                          />
                          <select
                            value={rangeForm.sex}
                            onChange={(e) => setRangeForm({ ...rangeForm, sex: e.target.value })}
                            className="px-2.5 py-1.5 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
                          >
                            <option value="all">All sexes</option>
                            <option value="male">Male</option>
                            <option value="female">Female</option>
                          </select>
                          <button type="submit" disabled={submitting} className="btn-primary-pill px-3 py-1.5 text-[11px] font-bold text-white">
                            + Add Range
                          </button>
                        </form>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Edit Test Modal */}
      {editingTest && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveTestEdit}
            className="w-full max-w-md rounded-3xl glass bg-[var(--bg-raised)] p-6 border border-[var(--border)] space-y-4 shadow-xl text-xs"
          >
            <h3 className="text-base font-extrabold text-[var(--text)]">Edit Test ({editingTest.code})</h3>
            <div className="space-y-3">
              <input
                required
                value={editingTest.name}
                onChange={(e) => setEditingTest({ ...editingTest, name: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  required
                  type="number"
                  min="0"
                  value={editingTest.priceNgn}
                  onChange={(e) => setEditingTest({ ...editingTest, priceNgn: e.target.value })}
                  className="px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
                />
                <input
                  required
                  type="number"
                  min="1"
                  value={editingTest.turnaroundHours}
                  onChange={(e) => setEditingTest({ ...editingTest, turnaroundHours: e.target.value })}
                  className="px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
                />
              </div>
              <select
                value={editingTest.resultType}
                onChange={(e) => setEditingTest({ ...editingTest, resultType: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
              >
                <option value="numerical">Numerical</option>
                <option value="qualitative">Qualitative</option>
                <option value="textual">Textual</option>
                <option value="panel">Structured Panel</option>
              </select>
              <label className="flex items-center gap-2 font-semibold text-[var(--text)]">
                <input
                  type="checkbox"
                  checked={Boolean(editingTest.isActive)}
                  onChange={(e) => setEditingTest({ ...editingTest, isActive: e.target.checked })}
                />
                Active on marketplace &amp; ordering menu
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingTest(null)} className="btn-secondary-pill px-4 py-2 font-semibold">
                Cancel
              </button>
              <button type="submit" disabled={submitting} className="btn-primary-pill px-5 py-2 font-bold text-white">
                {submitting ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
