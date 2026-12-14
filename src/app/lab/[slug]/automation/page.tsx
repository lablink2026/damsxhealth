'use client';

import React, { useEffect, useState } from 'react';
import { useLabOS } from '../../../../shared/components/LabOSShell';

export default function LabWorkflowAutomationPage() {
  const { slug, hasPermission } = useLabOS();
  const canManage = hasPermission('lab:settings.manage');

  const [rules, setRules] = useState<any[]>([]);
  const [runs, setRuns] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadAutomation = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/automation`, { cache: 'no-store' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to load workflow automation');
      setRules(body.rules || []);
      setRuns(body.runs || []);
      setError(null);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAutomation();
  }, [slug]);

  const handleToggleRule = async (rule: any) => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/automation`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ruleId: rule.id, isActive: !rule.isActive })
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Unable to update rule');
      setFeedback(`${rule.name} ${!rule.isActive ? 'enabled' : 'paused'}.`);
      await loadAutomation();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRun = async (ruleId?: string) => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/automation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ruleId ? { ruleId } : { runAll: true })
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Automation run failed');
      const totalAlerts = (body.results || []).reduce((sum: number, r: any) => sum + (r.alertsDispatched || 0), 0);
      setFeedback(`Executed ${body.executed} rule(s); ${totalAlerts} alert notification(s) dispatched and audited.`);
      await loadAutomation();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-[28px] glass p-6 sm:p-8 border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <span className="eyebrow-label text-[var(--accent)]">Audited Operational Triggers</span>
          <h1 className="text-2xl font-extrabold text-[var(--text)]">Workflow Automation Rules</h1>
          <p className="text-xs text-[var(--text-muted)]">
            Configure automated checks for pending bookings, sample bottlenecks, low stock, expiring kits, QA sign-offs, SLA delays, and daily digests.
          </p>
        </div>

        {canManage && (
          <button
            disabled={busy || loading}
            onClick={() => handleRun()}
            className="btn-primary-pill px-5 py-2.5 text-xs font-bold text-white whitespace-nowrap"
          >
            {busy ? 'Evaluating Rules...' : 'Run All Active Checks'}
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

      {/* Rules Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {loading ? (
          <div className="rounded-3xl glass p-8 border border-[var(--border)] text-xs font-mono text-[var(--text-muted)]">
            Loading automation configuration...
          </div>
        ) : (
          rules.map((rule) => (
            <div key={rule.id} className="rounded-3xl glass p-5 border border-[var(--border)] flex flex-col justify-between gap-4 text-xs">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase font-bold text-[var(--accent)]">{rule.ruleType}</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full font-mono text-[10px] font-semibold border ${
                      rule.isActive
                        ? 'bg-emerald-500/15 text-emerald-600 border-emerald-500/30'
                        : 'bg-slate-500/10 text-[var(--text-muted)] border-[var(--border)]'
                    }`}
                  >
                    {rule.isActive ? 'Active' : 'Paused'}
                  </span>
                </div>
                <h2 className="font-bold text-sm text-[var(--text)]">{rule.name}</h2>
                <p className="text-[var(--text-muted)]">{rule.description}</p>
                <div className="text-[10px] font-mono text-[var(--text-muted)] pt-1">
                  Channels: {(rule.channels || []).join(', ')} · Config: {JSON.stringify(rule.config)}
                </div>
              </div>

              {canManage && (
                <div className="flex items-center justify-between pt-3 border-t border-[var(--border)]">
                  <button
                    disabled={busy}
                    onClick={() => handleToggleRule(rule)}
                    className="btn-secondary-pill px-3.5 py-1.5 text-[11px] font-semibold"
                  >
                    {rule.isActive ? 'Pause Rule' : 'Enable Rule'}
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => handleRun(rule.id)}
                    className="btn-primary-pill px-4 py-1.5 text-[11px] font-bold text-white"
                  >
                    Evaluate Now
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Execution Audit Runs */}
      <div className="rounded-3xl glass p-6 border border-[var(--border)] space-y-4">
        <h2 className="text-base font-bold text-[var(--text)]">Recent Automation Execution History ({runs.length})</h2>
        {runs.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] py-6 text-center">
            No automation runs executed yet. Click &ldquo;Run All Active Checks&rdquo; above to run your first scan.
          </p>
        ) : (
          <div className="space-y-2.5">
            {runs.map((run) => (
              <div key={run.id} className="p-3.5 rounded-2xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="font-mono text-[10px] font-bold text-[var(--accent)] uppercase">
                    {run.ruleType} · Alerts Dispatched: {run.alertsDispatched}
                  </div>
                  <div className="text-[var(--text)]">{run.summary}</div>
                </div>
                <div className="text-[10px] font-mono text-[var(--text-muted)] whitespace-nowrap">
                  {run.triggeredByName} · {new Date(run.createdAt).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
