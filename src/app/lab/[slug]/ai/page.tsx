'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useLabOS } from '../../../../shared/components/LabOSShell';

export default function LabAICopilotPage() {
  const { slug, lab } = useLabOS();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [activeAnswer, setActiveAnswer] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const loadCopilot = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/ai`, { cache: 'no-store' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to load AI Copilot');
      setData(body);
      setError(null);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCopilot();
  }, [slug]);

  const askQuestion = async (promptText: string) => {
    const q = promptText.trim();
    if (q.length < 3) return;
    setAsking(true);
    setError(null);
    setFeedbackMsg(null);

    try {
      const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/ai`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q })
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'AI query failed');
      setActiveAnswer({ question: q, ...body });
      setQuestion('');
      await loadCopilot();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setAsking(false);
    }
  };

  const sendFeedback = async (interactionId: string, feedback: 'helpful' | 'flagged_inaccurate') => {
    const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/ai`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ interactionId, feedback })
    });
    if (res.ok) {
      setFeedbackMsg(
        feedback === 'helpful'
          ? 'Recorded positive feedback in AI governance log.'
          : 'Flagged response for QA & AI governance review.'
      );
      await loadCopilot();
    }
  };

  const snap = data?.snapshot;
  const providerStatus = data?.providerStatus;

  return (
    <div className="space-y-6">
      {/* Header & Provider Status */}
      <div className="rounded-[28px] glass p-6 sm:p-8 border border-[var(--border)] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <span className="eyebrow-label text-[var(--accent)]">DamsX AI Operations Layer</span>
            <h1 className="text-2xl font-extrabold text-[var(--text)]">LabOS Operations Copilot</h1>
            <p className="text-xs text-[var(--text-muted)]">
              Ask operational questions grounded strictly in authorized facility data for <strong>{lab.name}</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
            <span className="px-3 py-1 rounded-full bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]">
              Engine: <strong className="text-[var(--accent)]">{providerStatus?.modelName || 'deterministic-sql'}</strong>
            </span>
            {data?.entitlement && (
              <span className="px-3 py-1 rounded-full bg-[var(--accent)]/15 border border-[var(--accent)]/30 text-[var(--accent)]">
                Plan: {data.entitlement.planName}
              </span>
            )}
          </div>
        </div>

        {/* Governance Guardrail Strip */}
        <div className="p-3.5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] text-[11px] text-[var(--text-muted)] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span>
            <strong className="text-[var(--text)]">AI Governance &amp; Privacy:</strong> Strictly tenant-isolated &amp; RBAC-filtered. Never exposes patient PII/PHI, diagnoses patients, or authorizes clinical release.
          </span>
          <span className="font-mono text-[10px] text-[var(--accent)] whitespace-nowrap">Audited in ai_interactions</span>
        </div>
      </div>

      {/* Live Anonymized Operational Context Strip */}
      {snap && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="rounded-2xl glass p-4 border border-[var(--border)]">
            <div className="text-[10px] font-mono text-[var(--text-muted)] uppercase">Samples Awaiting</div>
            <div className="text-xl font-serif italic text-[var(--text)] mt-0.5">
              {snap.samples ? snap.samples.awaitingProcessing : 'Restricted'}
            </div>
          </div>
          <div className="rounded-2xl glass p-4 border border-[var(--border)]">
            <div className="text-[10px] font-mono text-[var(--text-muted)] uppercase">Pending Bookings</div>
            <div className="text-xl font-serif italic text-[var(--accent)] mt-0.5">
              {snap.bookings ? snap.bookings.pendingAcceptance : 'Restricted'}
            </div>
          </div>
          <div className="rounded-2xl glass p-4 border border-[var(--border)]">
            <div className="text-[10px] font-mono text-[var(--text-muted)] uppercase">Results Awaiting QA</div>
            <div className="text-xl font-serif italic text-[var(--attention)] mt-0.5">
              {snap.turnaround ? snap.turnaround.resultsAwaitingValidation : 'Restricted'}
            </div>
          </div>
          <div className="rounded-2xl glass p-4 border border-[var(--border)]">
            <div className="text-[10px] font-mono text-[var(--text-muted)] uppercase">Inventory Alerts</div>
            <div className="text-xl font-serif italic text-[var(--gold)] mt-0.5">
              {snap.inventory
                ? snap.inventory.lowStockItems.length + snap.inventory.expiringOrExpired.length
                : 'Restricted'}
            </div>
          </div>
        </div>
      )}

      {/* Ask Form + Prompt Chips */}
      <div className="rounded-[28px] glass p-6 sm:p-8 border border-[var(--border)] space-y-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            askQuestion(question);
          }}
          className="flex flex-col sm:flex-row gap-3"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask an operational question (e.g. Which department has the highest workload?)..."
            className="flex-1 px-4 py-3 rounded-2xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
          <button
            type="submit"
            disabled={asking || question.trim().length < 3}
            className="btn-primary-pill px-6 py-3 text-xs font-bold text-white disabled:opacity-50 whitespace-nowrap"
          >
            {asking ? 'Analyzing Facility Data...' : 'Ask Operations Copilot'}
          </button>
        </form>

        <div className="flex flex-wrap gap-2">
          {(data?.suggestedPrompts || []).map((p: string) => (
            <button
              key={p}
              type="button"
              disabled={asking}
              onClick={() => askQuestion(p)}
              className="px-3.5 py-1.5 rounded-full bg-[var(--bg-raised)] border border-[var(--border)] text-[11px] font-semibold text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--accent)] transition"
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-red-500/10 border border-[var(--critical)] text-[var(--critical)] text-xs">
          {error}
        </div>
      )}
      {feedbackMsg && (
        <div className="p-4 rounded-2xl bg-[var(--accent)]/10 border border-[var(--accent)]/30 text-[var(--accent)] text-xs font-semibold">
          {feedbackMsg}
        </div>
      )}

      {/* Grounded Answer Card */}
      {activeAnswer && (
        <div
          className={`rounded-3xl glass p-6 sm:p-8 border space-y-5 shadow-lg ${
            activeAnswer.governanceBlocked ? 'border-[var(--attention)]/50' : 'border-[var(--accent)]/40'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border)]">
            <div className="space-y-0.5">
              <div className="text-[10px] font-mono uppercase text-[var(--accent)]">
                Intent: {activeAnswer.intent} · {activeAnswer.latencyMs}ms
              </div>
              <div className="font-bold text-sm text-[var(--text)]">&ldquo;{activeAnswer.question}&rdquo;</div>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => sendFeedback(activeAnswer.interactionId, 'helpful')}
                className="btn-secondary-pill px-3 py-1 text-[11px] font-semibold"
              >
                Helpful
              </button>
              <button
                onClick={() => sendFeedback(activeAnswer.interactionId, 'flagged_inaccurate')}
                className="px-3 py-1 rounded-full bg-amber-500/10 border border-[var(--attention)]/30 text-[var(--attention)] text-[11px] font-semibold"
              >
                Flag Inaccurate
              </button>
            </div>
          </div>

          <p className="text-sm text-[var(--text)] leading-relaxed">{activeAnswer.answer}</p>

          {(activeAnswer.evidence || []).length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {activeAnswer.evidence.map((ev: any, idx: number) => (
                <Link
                  key={idx}
                  href={ev.href}
                  className="p-3.5 rounded-2xl bg-[var(--bg-raised)] border border-[var(--border)] hover:border-[var(--accent)] transition flex items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <div className="text-[11px] text-[var(--text-muted)]">{ev.label}</div>
                    <div className="font-mono font-bold text-[var(--text)] mt-0.5">{ev.value}</div>
                  </div>
                  <span className="text-[var(--accent)] font-bold">→</span>
                </Link>
              ))}
            </div>
          )}

          {(activeAnswer.recommendations || []).length > 0 && (
            <div className="space-y-1.5 text-xs">
              <div className="font-bold text-[var(--text)]">Operational Recommendations</div>
              <ul className="list-disc pl-5 space-y-1 text-[var(--text-muted)]">
                {activeAnswer.recommendations.map((rec: string, i: number) => (
                  <li key={i}>{rec}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="pt-3 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-[var(--text-muted)]">
            <div>Sources: {(activeAnswer.sourcesUsed || []).join(', ')}</div>
            <div>{activeAnswer.disclaimer}</div>
          </div>
        </div>
      )}

      {/* Traceable AI Activity History */}
      <div className="rounded-3xl glass p-6 sm:p-8 border border-[var(--border)] space-y-4">
        <h2 className="text-base font-bold text-[var(--text)]">Traceable AI Operations Log</h2>
        {loading ? (
          <p className="text-xs font-mono text-[var(--text-muted)]">Loading AI traceability records...</p>
        ) : (data?.history || []).length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] py-6 text-center">
            No AI Operations Copilot queries recorded yet for this facility. Select a prompt above to start.
          </p>
        ) : (
          <div className="space-y-2.5">
            {data.history.map((item: any) => (
              <div key={item.id} className="p-3.5 rounded-2xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px]">
                  <span className="font-bold text-[var(--accent)]">
                    {item.intent} · role={item.actorRole} · {item.model} ({item.latencyMs}ms)
                  </span>
                  <span className="text-[var(--text-muted)]">{new Date(item.createdAt).toLocaleString()}</span>
                </div>
                <p className="text-[var(--text)]">{item.summary}</p>
                {item.userFeedback && (
                  <div className="text-[10px] font-mono text-emerald-600">Feedback: {item.userFeedback}</div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
