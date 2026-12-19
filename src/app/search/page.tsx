'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AccentHeading } from '../../shared/components/AccentHeading';

interface SearchOffering {
  testId: string;
  testCode: string;
  testName: string;
  category: string;
  sampleType: string;
  priceKobo: number;
  turnaroundHours: number;
  preparationNotes: string;
  labId: string;
  labSlug: string;
  labName: string;
  state: string;
  lga: string;
  address: string;
  mlscnNumber: string;
  homeCollectionEnabled: boolean;
  homeCollectionFeeKobo: number;
  isSeedDemo: boolean;
}

function SearchContent() {
  const searchParams = useSearchParams();
  const [searchQuery, setSearchQuery] = useState(searchParams.get('q') || '');
  const [selectedDept, setSelectedDept] = useState(searchParams.get('dept') || 'all');
  const [selectedState, setSelectedState] = useState(searchParams.get('state') || 'All');
  const [selectedLga, setSelectedLga] = useState(searchParams.get('lga') || 'All');
  const [selectedLab, setSelectedLab] = useState(searchParams.get('lab') || '');
  const [homeOnly, setHomeOnly] = useState(searchParams.get('home') === 'true');
  const [sortBy, setSortBy] = useState('price_asc');

  const [results, setResults] = useState<SearchOffering[]>([]);
  const [facets, setFacets] = useState<{ states: string[]; lgas: string[] }>({ states: [], lgas: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [compareModalOpen, setCompareModalOpen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    const qs = new URLSearchParams();
    if (searchQuery.trim()) qs.set('q', searchQuery.trim());
    if (selectedDept !== 'all') qs.set('dept', selectedDept);
    if (selectedState !== 'All') qs.set('state', selectedState);
    if (selectedLga !== 'All') qs.set('lga', selectedLga);
    if (selectedLab) qs.set('lab', selectedLab);
    if (homeOnly) qs.set('home', 'true');
    qs.set('sort', sortBy);

    fetch(`/api/marketplace/tests?${qs.toString()}`, { signal: controller.signal })
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || 'Failed to load test catalog');
        return body;
      })
      .then((data) => {
        setResults(data.results || []);
        if (data.facets) setFacets(data.facets);
      })
      .catch((err) => {
        if (err.name !== 'AbortError') setError(err.message);
      })
      .finally(() => {
        setLoading(false);
      });

    return () => controller.abort();
  }, [searchQuery, selectedDept, selectedState, selectedLga, selectedLab, homeOnly, sortBy]);

  return (
    <div className="max-w-[1240px] mx-auto px-4 sm:px-6 pt-24 sm:pt-36 lg:pt-40 pb-24 space-y-6 sm:space-y-8">
      {/* Header & Filter Controls */}
      <div className="rounded-3xl bg-[var(--card)] p-5 sm:p-8 flex flex-col gap-5 sm:gap-6 shadow-sm border border-[var(--border)]">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <span className="eyebrow-label text-[var(--accent)]">Find a Lab</span>
            <AccentHeading plainText="Find and compare" accentText="licensed laboratories." size="section" tag="h1" />
            <p className="text-xs sm:text-sm text-[var(--text-muted)]">
              Transparent NGN test pricing, verified turnaround hours, and MLSCN facility details.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setCompareModalOpen(true)}
            disabled={results.length === 0}
            className="btn-primary-pill px-5 py-2.5 text-xs font-bold cursor-pointer text-white disabled:opacity-50 self-start md:self-auto shrink-0"
          >
            Compare top {Math.min(3, results.length)} side-by-side
          </button>
        </div>

        {/* Filter Bar — Responsive grid on mobile, tablet, and desktop */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-2.5 sm:gap-3 pt-3 border-t border-[var(--border)]">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search test (FBS, malaria, FBC...) or lab"
            className="w-full min-w-0 sm:col-span-2 lg:col-span-1 px-4 py-2.5 text-xs font-medium rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />

          <select
            value={selectedDept}
            onChange={(e) => setSelectedDept(e.target.value)}
            className="w-full min-w-0 px-4 py-2.5 text-xs font-semibold rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] outline-none cursor-pointer"
          >
            <option value="all">All departments</option>
            <option value="chemistry">Clinical Chemistry</option>
            <option value="hematology">Hematology &amp; Blood</option>
            <option value="parasitology">Parasitology</option>
            <option value="serology">Serology &amp; Microbiology</option>
            <option value="hormonal">Hormonal &amp; Endocrine</option>
          </select>

          <select
            value={selectedState}
            onChange={(e) => {
              setSelectedState(e.target.value);
              setSelectedLga('All');
            }}
            className="w-full min-w-0 px-4 py-2.5 text-xs font-semibold rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] outline-none cursor-pointer"
          >
            <option value="All">All regions</option>
            {(facets.states.length ? facets.states : ['Lagos', 'Abuja (FCT)']).map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            value={selectedLga}
            onChange={(e) => setSelectedLga(e.target.value)}
            className="w-full min-w-0 px-4 py-2.5 text-xs font-semibold rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] outline-none cursor-pointer"
          >
            <option value="All">All districts</option>
            {(facets.lgas.length ? facets.lgas : ['Eti-Osa', 'Lagos Mainland', 'Ikeja', 'Abuja Municipal']).map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="w-full min-w-0 px-4 py-2.5 text-xs font-semibold rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] outline-none cursor-pointer"
          >
            <option value="price_asc">Lowest price first</option>
            <option value="tat_asc">Fastest turnaround</option>
            <option value="price_desc">Highest price first</option>
          </select>

          <label className="w-full min-w-0 flex items-center gap-2 cursor-pointer text-xs font-semibold text-[var(--text)] bg-[var(--surface)] px-4 py-2.5 rounded-full border border-[var(--border)] select-none">
            <input
              type="checkbox"
              checked={homeOnly}
              onChange={(e) => setHomeOnly(e.target.checked)}
              className="accent-[var(--accent)] rounded cursor-pointer shrink-0"
            />
            <span className="truncate">Home collection only</span>
          </label>

          {selectedLab && (
            <button
              type="button"
              onClick={() => setSelectedLab('')}
              className="sm:col-span-2 lg:col-span-3 xl:col-span-6 justify-self-start px-3.5 py-2 text-xs font-semibold rounded-full bg-[var(--accent)]/15 text-[var(--accent)] cursor-pointer"
            >
              Lab: {selectedLab} ✕
            </button>
          )}
        </div>
      </div>

      {/* Results Area */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-64 rounded-2xl bg-[var(--card)] border border-[var(--border)] animate-pulse p-6" />
          ))}
        </div>
      ) : error ? (
        <div className="rounded-3xl bg-red-500/10 border border-[var(--critical)] p-8 text-center text-xs text-[var(--critical)]">
          {error}
        </div>
      ) : results.length === 0 ? (
        <div className="rounded-3xl bg-[var(--card)] p-12 text-center border border-[var(--border)] space-y-3">
          <p className="text-sm sm:text-base font-medium text-[var(--text)]">
            No matching diagnostic tests found for these filters.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setSelectedDept('all');
              setSelectedState('All');
              setSelectedLga('All');
              setSelectedLab('');
              setHomeOnly(false);
            }}
            className="btn-secondary-pill px-5 py-2 text-xs cursor-pointer"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {results.map((item) => (
            <div
              key={`${item.labId}-${item.testId}`}
              className="rounded-2xl bg-[var(--card)] p-5 sm:p-7 flex flex-col justify-between space-y-5 shadow-sm border border-[var(--border)] card-hover-lift group min-w-0"
            >
              <div className="flex flex-wrap sm:flex-nowrap items-start justify-between gap-3 min-w-0">
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/labs/${item.labSlug}`}
                      className="font-bold text-base sm:text-lg text-[var(--text)] group-hover:text-[var(--accent)] transition-colors hover:underline break-words"
                    >
                      {item.labName}
                    </Link>
                    <span className="data-tag text-[9px] px-2 py-0.5 rounded-full bg-[var(--accent)]/10 text-[var(--accent)] border border-[var(--accent)]/20 font-semibold">
                      Verified lab
                    </span>
                    {item.isSeedDemo && (
                      <span className="text-[9px] px-2 py-0.5 rounded-full bg-amber-500/10 text-[var(--attention)] border border-[var(--attention)]/30 font-medium">
                        Demo Partner
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--text-muted)] font-mono break-words">
                    {item.lga}, {item.state} · Lic: {item.mlscnNumber}
                  </p>
                </div>

                <div className="text-left sm:text-right flex-shrink-0">
                  <div className="text-xl sm:text-2xl font-serif italic text-[var(--text)] font-semibold">
                    ₦{(item.priceKobo / 100).toLocaleString()}
                  </div>
                  <div className="data-tag text-[9px] text-[var(--text-muted)]">Test fee</div>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs space-y-2">
                <div className="flex flex-wrap justify-between gap-1.5">
                  <span className="text-[var(--text-muted)]">Test:</span>
                  <span className="font-semibold text-[var(--text)] sm:text-right break-words">
                    {item.testName} ({item.testCode})
                  </span>
                </div>
                <div className="flex flex-wrap justify-between gap-1.5">
                  <span className="text-[var(--text-muted)]">Category / sample:</span>
                  <span className="text-[var(--text)] sm:text-right">{item.category} · {item.sampleType}</span>
                </div>
                <div className="flex flex-wrap justify-between gap-1.5">
                  <span className="text-[var(--text-muted)]">Turnaround time:</span>
                  <span className="font-mono font-bold text-[var(--accent)]">{item.turnaroundHours} hours</span>
                </div>
                <div className="flex flex-wrap justify-between gap-1.5">
                  <span className="text-[var(--text-muted)]">Home collection:</span>
                  <span className="font-semibold text-[var(--text)] sm:text-right">
                    {item.homeCollectionEnabled
                      ? `Available (+₦${(item.homeCollectionFeeKobo / 100).toLocaleString()})`
                      : 'Walk-in only'}
                  </span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                <Link
                  href={`/book?lab=${item.labSlug}&test=${item.testCode}&collection=walk_in`}
                  className="flex-1 py-2.5 rounded-full btn-secondary-pill text-center text-xs font-bold"
                >
                  Walk-in slot
                </Link>
                {item.homeCollectionEnabled && (
                  <Link
                    href={`/book?lab=${item.labSlug}&test=${item.testCode}&collection=home_collection`}
                    className="flex-1 py-2.5 rounded-full btn-primary-pill text-center text-xs font-bold text-white"
                  >
                    Book home visit
                  </Link>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Side-by-side comparison modal */}
      {compareModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-3xl bg-[var(--card)] p-5 sm:p-8 border border-[var(--border)] shadow-2xl space-y-6">
            <div className="flex justify-between items-start">
              <div className="space-y-1">
                <span className="eyebrow-label text-[var(--accent)]">Direct Comparison</span>
                <h2 className="text-xl font-bold text-[var(--text)]">Side-by-side metrics</h2>
              </div>
              <button
                onClick={() => setCompareModalOpen(false)}
                className="w-8 h-8 rounded-full bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center text-xs cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]">
              <table className="w-full text-left text-xs border-collapse min-w-[500px]">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[var(--text-muted)]">
                    <th className="py-3 px-4 font-semibold">Metric</th>
                    {results.slice(0, 3).map((item) => (
                      <th key={`${item.labId}-${item.testId}`} className="py-3 px-4 font-bold text-[var(--text)]">
                        {item.labName}
                        <div className="text-[10px] font-normal text-[var(--text-muted)]">{item.testCode}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)] font-mono text-[11px]">
                  <tr>
                    <td className="py-3 px-4 text-[var(--text-muted)] font-sans">Test fee</td>
                    {results.slice(0, 3).map((item) => (
                      <td key={item.testId} className="py-3 px-4 font-bold text-[var(--text)]">
                        ₦{(item.priceKobo / 100).toLocaleString()}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 px-4 text-[var(--text-muted)] font-sans">Turnaround</td>
                    {results.slice(0, 3).map((item) => (
                      <td key={item.testId} className="py-3 px-4 text-[var(--accent)] font-bold">
                        {item.turnaroundHours} hours
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 px-4 text-[var(--text-muted)] font-sans">Home visit fee</td>
                    {results.slice(0, 3).map((item) => (
                      <td key={item.testId} className="py-3 px-4 text-[var(--text)]">
                        {item.homeCollectionEnabled ? `₦${(item.homeCollectionFeeKobo / 100).toLocaleString()}` : 'Walk-in only'}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={<div className="max-w-[1240px] mx-auto px-4 pt-36 text-xs text-[var(--text-muted)]">Loading directory...</div>}>
      <SearchContent />
    </Suspense>
  );
}
