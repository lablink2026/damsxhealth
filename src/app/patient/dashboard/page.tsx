'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AccentHeading } from '../../../shared/components/AccentHeading';

export default function PatientDashboardPage() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<'trends' | 'results' | 'bookings'>('trends');
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [explainingResult, setExplainingResult] = useState<any>(null);
  const [aiExplaining, setAiExplaining] = useState(false);

  const loadDashboard = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/patient/dashboard', { cache: 'no-store' });
      if (res.status === 401 || res.status === 403) {
        router.push('/login?next=/patient/dashboard');
        return;
      }
      const body = await res.json();
      setData(body);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  const handleExplainResult = async (testName: string, value: string, range: string) => {
    setAiExplaining(true);
    setExplainingResult({ testName, value, range, loading: true });

    try {
      const res = await fetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          feature: 'result_explainer',
          prompt: `Result Explainer: ${testName} is ${value}. Reference range ${range}.`
        })
      });
      const aiData = await res.json();
      setExplainingResult({
        testName,
        value,
        range,
        loading: false,
        explanation: aiData.explanation || aiData.summary || 'Result summary available.',
        nextSteps: aiData.suggestedNextSteps || 'Discuss this report with your qualified physician.',
        disclaimer: aiData.disclaimer
      });
    } catch {
      setExplainingResult(null);
    } finally {
      setAiExplaining(false);
    }
  };

  const handleCancelBooking = async (bookingId: string) => {
    const res = await fetch(`/api/bookings/${bookingId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'cancel' })
    });
    if (res.ok) {
      loadDashboard();
    }
  };

  if (loading || !data) {
    return (
      <div className="max-w-[1200px] mx-auto px-4 pt-36 pb-24 text-xs font-mono text-[var(--text-muted)]">
        Loading your encrypted patient health portal...
      </div>
    );
  }

  const { profile, dependents = [], bookings = [], results = [], glucoseTrends = [], notifications = [] } = data;
  const initials = (profile?.fullName || 'P')
    .split(/\s+/)
    .slice(0, 2)
    .map((p: string) => p[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 pt-28 sm:pt-40 pb-24 space-y-8">
      {/* Patient Profile Card */}
      <div className="rounded-[28px] glass p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6 shadow-xl border border-[var(--border)]">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl glass border border-[var(--border)] text-[var(--accent)] font-mono font-bold text-xl flex items-center justify-center flex-shrink-0">
            {initials}
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-bold text-[var(--text)]">{profile?.fullName}</h1>
              <span className="data-tag text-[9px] px-2.5 py-0.5 rounded-full glass border border-[var(--accent)] text-[var(--accent)] font-sans">
                Authenticated Patient
              </span>
            </div>
            <p className="text-xs text-[var(--text-muted)] font-mono">
              {profile?.sex || 'patient'}
              {profile?.ageYears ? ` · ${profile.ageYears} yrs` : ''}
              {profile?.state ? ` · ${profile.lga ? `${profile.lga}, ` : ''}${profile.state}` : ''}
              {profile?.genotype ? ` · Genotype: ${profile.genotype}` : ''}
              {profile?.bloodGroup ? ` · Blood: ${profile.bloodGroup}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link href="/book" className="btn-primary-pill px-5 py-2.5 text-xs font-bold text-white">
            Book diagnostic test
          </Link>
          {dependents[0] && (
            <div className="text-xs text-[var(--text-muted)] rounded-full glass px-4 py-2 border border-[var(--border)] font-mono">
              Dependent: <strong className="text-[var(--text)]">{dependents[0].fullName} ({dependents[0].relationship})</strong>
            </div>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-4 sm:gap-6 border-b border-[var(--border)] text-xs font-mono tracking-wider font-semibold overflow-x-auto whitespace-nowrap pb-0.5">
        <button
          onClick={() => setActiveTab('trends')}
          className={`pb-3 px-1 transition border-b-2 uppercase cursor-pointer ${
            activeTab === 'trends' ? 'border-[var(--accent)] text-[var(--accent)] font-bold' : 'border-transparent text-[var(--text-muted)]'
          }`}
        >
          Biomarker trends ({glucoseTrends.length})
        </button>
        <button
          onClick={() => setActiveTab('results')}
          className={`pb-3 px-1 transition border-b-2 uppercase cursor-pointer ${
            activeTab === 'results' ? 'border-[var(--accent)] text-[var(--accent)] font-bold' : 'border-transparent text-[var(--text-muted)]'
          }`}
        >
          Verified reports ({results.length})
        </button>
        <button
          onClick={() => setActiveTab('bookings')}
          className={`pb-3 px-1 transition border-b-2 uppercase cursor-pointer ${
            activeTab === 'bookings' ? 'border-[var(--accent)] text-[var(--accent)] font-bold' : 'border-transparent text-[var(--text-muted)]'
          }`}
        >
          Bookings ({bookings.length})
        </button>
      </div>

      {/* Tab 1: Trends */}
      {activeTab === 'trends' && (
        <div className="rounded-[28px] glass p-6 sm:p-8 space-y-6 shadow-xl border border-[var(--border)]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span className="eyebrow-label text-[var(--accent)]">Historical tracking</span>
              <AccentHeading plainText="Biomarker" accentText="timeline." size="card" tag="h2" />
            </div>
          </div>

          {glucoseTrends.length === 0 ? (
            <div className="p-8 rounded-2xl bg-[var(--bg-raised)] border border-[var(--border)] text-center text-xs text-[var(--text-muted)]">
              No longitudinal lab measurements recorded yet. Verified results will appear here automatically.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="bg-[var(--bg-raised)] rounded-[22px] p-4 sm:p-8 border border-[var(--border)] space-y-6 overflow-x-auto">
                <div className="h-52 min-w-[260px] flex items-end justify-between gap-3 sm:gap-6 pt-8 px-2 sm:px-16 border-b border-[var(--border)] relative">
                  {glucoseTrends.map((point: any, idx: number) => {
                    const heightPercent = Math.min(100, Math.max(25, (point.value / 140) * 100));
                    const isNormal = point.flag === 'normal';
                    return (
                      <div key={idx} className="flex-1 flex flex-col items-center gap-2 max-w-[120px] group">
                        <span
                          className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded-full ${
                            isNormal
                              ? 'bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/30'
                              : 'bg-amber-500/15 text-[var(--attention)] border border-[var(--attention)]/30'
                          }`}
                        >
                          {point.value} mg/dL
                        </span>
                        <div
                          style={{ height: `${heightPercent}%` }}
                          className={`w-full max-w-[44px] rounded-t-xl ${
                            isNormal ? 'bg-gradient-to-t from-[var(--accent-deep)] to-[var(--accent)]' : 'bg-gradient-to-t from-amber-600 to-amber-400'
                          }`}
                        />
                        <span className="text-[10px] font-mono text-[var(--text-muted)] text-center">{point.date}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="p-5 rounded-[22px] bg-[var(--bg-raised)] border border-[var(--border)] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="space-y-1 text-xs">
                  <div className="font-bold text-[var(--text)]">Latest fasting glucose</div>
                  <p className="text-[var(--text-muted)]">
                    Latest value: {glucoseTrends[glucoseTrends.length - 1].value} mg/dL (
                    {glucoseTrends[glucoseTrends.length - 1].referenceRange})
                  </p>
                </div>
                <button
                  onClick={() =>
                    handleExplainResult(
                      'Fasting Blood Sugar',
                      `${glucoseTrends[glucoseTrends.length - 1].value} mg/dL`,
                      glucoseTrends[glucoseTrends.length - 1].referenceRange
                    )
                  }
                  disabled={aiExplaining}
                  className="btn-primary-pill px-5 py-2.5 text-xs font-bold text-white cursor-pointer"
                >
                  Explain in plain language →
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Reports */}
      {activeTab === 'results' && (
        <div className="rounded-[28px] glass p-6 sm:p-8 space-y-6 shadow-xl border border-[var(--border)]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[var(--border)] gap-2">
            <div>
              <span className="eyebrow-label text-[var(--accent)]">Official records</span>
              <h2 className="text-xl font-bold text-[var(--text)]">Verified laboratory reports</h2>
            </div>
            <span className="data-tag text-xs text-[var(--gold)] font-mono">★ Ed25519 QR Verified</span>
          </div>

          {results.length === 0 ? (
            <div className="p-8 rounded-2xl bg-[var(--bg-raised)] text-center text-xs text-[var(--text-muted)]">
              You have no released reports yet.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-[20px] border border-[var(--border)] bg-[var(--bg-raised)]">
              <table className="w-full text-xs text-left border-collapse min-w-[640px]">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[var(--text-muted)] font-mono text-[11px] uppercase">
                    <th className="py-3.5 px-4 font-semibold">Test</th>
                    <th className="py-3.5 px-4 font-semibold">Facility</th>
                    <th className="py-3.5 px-4 font-semibold">Value</th>
                    <th className="py-3.5 px-4 font-semibold">Issued</th>
                    <th className="py-3.5 px-4 font-semibold">Approver</th>
                    <th className="py-3.5 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)] text-[var(--text)]">
                  {results.map((row: any) => (
                    <tr key={row.id} className="hover:bg-[var(--glass)]">
                      <td className="py-4 px-4 font-bold">{row.testName}</td>
                      <td className="py-4 px-4 text-[var(--text-muted)]">{row.labName}</td>
                      <td className="py-4 px-4 font-mono font-bold text-[var(--accent)]">{row.value}</td>
                      <td className="py-4 px-4 font-mono text-[var(--text-muted)]">{row.issuedAt}</td>
                      <td className="py-4 px-4 text-[var(--text-muted)]">{row.approver}</td>
                      <td className="py-4 px-4 text-right space-x-2">
                        <button
                          onClick={() => handleExplainResult(row.testName, row.value, row.referenceRange)}
                          className="btn-secondary-pill px-3 py-1 text-xs cursor-pointer"
                        >
                          Explain
                        </button>
                        {row.token && (
                          <Link
                            href={`/verify/${encodeURIComponent(row.token)}`}
                            className="btn-primary-pill px-3.5 py-1 text-xs inline-block text-white"
                          >
                            Verify QR
                          </Link>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Bookings */}
      {activeTab === 'bookings' && (
        <div className="space-y-4">
          {bookings.length === 0 ? (
            <div className="rounded-[28px] glass p-8 text-center text-xs text-[var(--text-muted)] border border-[var(--border)]">
              No appointments found.{' '}
              <Link href="/book" className="text-[var(--accent)] font-bold underline">
                Schedule a test
              </Link>
              .
            </div>
          ) : (
            bookings.map((b: any) => (
              <div
                key={b.id}
                className="rounded-[24px] glass p-6 border border-[var(--border)] flex flex-col sm:flex-row justify-between gap-4 text-xs"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-[var(--accent)]">{b.reference}</span>
                    <span className="px-2.5 py-0.5 rounded-full bg-[var(--surface)] border border-[var(--border)] capitalize font-semibold">
                      {b.status.replace(/_/g, ' ')}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-[var(--accent)]/10 text-[var(--accent)] capitalize font-semibold">
                      {b.paymentStatus}
                    </span>
                  </div>
                  <div className="font-bold text-sm text-[var(--text)]">{b.labName}</div>
                  <div className="text-[var(--text-muted)]">
                    {b.scheduledDate} · {b.scheduledSlot} · {b.collectionType.replace('_', ' ')}
                  </div>
                </div>

                <div className="flex flex-col sm:items-end justify-between gap-2">
                  <div className="font-serif italic text-xl font-bold text-[var(--text)]">
                    ₦{(b.totalKobo / 100).toLocaleString()}
                  </div>
                  {['booked', 'confirmed'].includes(b.status) && (
                    <button
                      onClick={() => handleCancelBooking(b.id)}
                      className="btn-secondary-pill px-4 py-1.5 text-xs text-[var(--critical)] cursor-pointer"
                    >
                      Cancel booking
                    </button>
                  )}
                </div>
              </div>
            ))
          )}

          {notifications.length > 0 && (
            <div className="rounded-2xl bg-[var(--card)] p-5 border border-[var(--border)] space-y-3">
              <div className="text-xs font-bold text-[var(--text)]">Recent Notifications</div>
              {notifications.slice(0, 5).map((n: any) => (
                <div key={n.id} className="text-xs text-[var(--text-muted)] border-t border-[var(--border)] pt-2">
                  <strong className="text-[var(--text)]">{n.title}:</strong> {n.message}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* AI Explainer Modal */}
      {explainingResult && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
          <div className="glass-strong rounded-[28px] max-w-lg w-full p-6 sm:p-8 space-y-5 border border-[var(--border)] shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
              <div className="flex items-center gap-2">
                <span className="data-tag text-[10px] px-2 py-0.5 rounded-full bg-[var(--accent)]/15 text-[var(--accent)]">
                  Assistive Explainer
                </span>
                <h3 className="font-bold text-[var(--text)] text-base">{explainingResult.testName}</h3>
              </div>
              <button
                onClick={() => setExplainingResult(null)}
                className="btn-icon-glass text-xs cursor-pointer"
              >
                ✕
              </button>
            </div>

            {explainingResult.loading ? (
              <p className="text-xs font-mono text-[var(--text-muted)] py-6 text-center">Generating plain-language explanation...</p>
            ) : (
              <>
                <div className="p-4 rounded-[16px] bg-[var(--bg-raised)] border border-[var(--border)] text-xs flex flex-wrap justify-between gap-2 font-mono">
                  <span>Value: <strong className="text-[var(--accent)]">{explainingResult.value}</strong></span>
                  <span>Interval: <strong className="text-[var(--text-muted)]">{explainingResult.range}</strong></span>
                </div>
                <div className="space-y-3 text-xs leading-relaxed">
                  <p className="text-[var(--text-muted)]">{explainingResult.explanation}</p>
                  <p className="text-[var(--text)] font-medium">{explainingResult.nextSteps}</p>
                </div>
                <div className="p-3.5 rounded-xl glass border border-[var(--gold)]/30 text-[11px] text-[var(--gold)] font-mono">
                  {explainingResult.disclaimer}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
