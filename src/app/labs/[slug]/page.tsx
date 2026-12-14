'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';

export default function PublicLabProfilePage({ params }: { params: { slug: string } }) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('');

  useEffect(() => {
    fetch(`/api/marketplace/labs/${encodeURIComponent(params.slug)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => setData(body))
      .finally(() => setLoading(false));
  }, [params.slug]);

  if (loading) {
    return (
      <div className="max-w-[1200px] mx-auto px-4 pt-36 pb-24 text-xs font-mono text-[var(--text-muted)]">
        Loading laboratory profile...
      </div>
    );
  }

  if (!data?.lab) {
    return (
      <div className="max-w-lg mx-auto px-4 pt-36 pb-24 text-center space-y-4">
        <h1 className="text-2xl font-bold text-[var(--text)]">Verified Laboratory Not Found</h1>
        <p className="text-xs text-[var(--text-muted)]">
          This facility may be pending verification or unavailable.
        </p>
        <Link href="/search" className="btn-primary-pill px-6 py-2.5 text-xs font-bold text-white inline-block">
          Browse verified labs
        </Link>
      </div>
    );
  }

  const { lab, tests } = data;
  const filteredTests = (tests || []).filter((t: any) => {
    if (!filter.trim()) return true;
    const q = filter.toLowerCase();
    return (
      t.name.toLowerCase().includes(q) ||
      t.code.toLowerCase().includes(q) ||
      t.category.toLowerCase().includes(q)
    );
  });

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 pt-28 sm:pt-36 pb-24 space-y-8">
      {/* Lab Header */}
      <div className="rounded-3xl bg-[var(--card)] p-6 sm:p-8 border border-[var(--border)] shadow-sm space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="data-tag text-[9px] px-2.5 py-0.5 rounded-full bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/30">
                MLSCN Verified Facility
              </span>
              {lab.isSeedDemo && (
                <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-amber-500/15 text-[var(--attention)] border border-[var(--attention)]/30 font-semibold">
                  Illustrative Demo Lab
                </span>
              )}
            </div>
            <h1 className="text-2xl sm:text-4xl font-extrabold text-[var(--text)] tracking-tight">{lab.name}</h1>
            <p className="text-xs sm:text-sm text-[var(--text-muted)]">
              {lab.address} · {lab.lga}, {lab.state}
            </p>
          </div>

          <Link
            href={`/book?lab=${lab.slug}`}
            className="btn-primary-pill px-6 py-3 text-xs sm:text-sm font-bold text-white self-start md:self-center"
          >
            Book a test here →
          </Link>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-[var(--border)] text-xs">
          <div>
            <div className="text-[var(--text-muted)]">MLSCN Licence</div>
            <div className="font-mono font-bold text-[var(--text)] mt-0.5">{lab.mlscnNumber}</div>
          </div>
          <div>
            <div className="text-[var(--text-muted)]">Turnaround</div>
            <div className="font-semibold text-[var(--accent)] mt-0.5">{lab.turnaroundSummary}</div>
          </div>
          <div>
            <div className="text-[var(--text-muted)]">Home Phlebotomy</div>
            <div className="font-semibold text-[var(--text)] mt-0.5">
              {lab.homeCollectionEnabled
                ? `Available (₦${(lab.homeCollectionFeeKobo / 100).toLocaleString()})`
                : 'Walk-in only'}
            </div>
          </div>
          <div>
            <div className="text-[var(--text-muted)]">Contact</div>
            <div className="font-mono text-[var(--text)] mt-0.5">{lab.phone}</div>
          </div>
        </div>
      </div>

      {/* Diagnostic Test Menu */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-xl font-bold text-[var(--text)]">
            Available Diagnostic Tests ({filteredTests.length})
          </h2>
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter tests at this lab..."
            className="px-4 py-2 text-xs rounded-full bg-[var(--card)] border border-[var(--border)] text-[var(--text)] outline-none w-full sm:w-64"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredTests.map((t: any) => (
            <div
              key={t.id}
              className="rounded-2xl bg-[var(--card)] p-5 border border-[var(--border)] flex flex-col justify-between space-y-3"
            >
              <div className="space-y-1.5">
                <div className="flex justify-between text-[11px]">
                  <span className="font-mono font-bold text-[var(--accent)]">{t.code}</span>
                  <span className="text-[var(--text-muted)]">{t.category}</span>
                </div>
                <h3 className="font-bold text-sm text-[var(--text)]">{t.name}</h3>
                <div className="text-xl font-serif italic font-semibold text-[var(--text)]">
                  ₦{(t.priceKobo / 100).toLocaleString()}
                </div>
              </div>

              <div className="text-[11px] text-[var(--text-muted)] pt-2 border-t border-[var(--border)] space-y-1">
                <div>Sample: {t.sampleType}</div>
                <div>Results in ~{t.turnaroundHours} hours</div>
              </div>

              <Link
                href={`/book?lab=${lab.slug}&test=${t.code}`}
                className="btn-secondary-pill py-2 text-center text-xs font-bold"
              >
                Book this test
              </Link>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
