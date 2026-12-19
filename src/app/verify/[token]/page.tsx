'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';

export default function ResultVerificationPage({
  params
}: {
  params: { token: string };
}) {
  const token = decodeURIComponent(params.token || '');
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`/api/verify/${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then((res) => res.json().then((body) => ({ status: res.status, body })))
      .then(({ status, body }) => {
        if (!active) return;
        if (status === 404 || body.status === 'not_found') {
          setData({ status: 'not_found' });
        } else {
          setData(body);
        }
      })
      .catch(() => {
        if (active) setData({ status: 'not_found' });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const status = data?.status || 'not_found';
  const isNotFound = !loading && status === 'not_found';
  const isSuperseded = !loading && status === 'superseded';
  const isValid = !loading && status === 'valid' && data?.signatureVerified;

  return (
    <div className="min-h-screen pt-28 sm:pt-40 pb-24 px-4 sm:px-6 flex items-center justify-center">
      <div className="w-full max-w-lg space-y-6">
        <div className="rounded-[28px] glass p-6 sm:p-10 shadow-2xl space-y-6 text-center border border-[var(--border)]">
          {loading ? (
            <div className="py-10 space-y-3">
              <div className="w-10 h-10 rounded-full border-2 border-[var(--accent)] border-t-transparent animate-spin mx-auto" />
              <p className="text-xs font-mono text-[var(--text-muted)]">Verifying cryptographic seal...</p>
            </div>
          ) : isValid ? (
            <div className="space-y-3">
              <div className="w-16 h-16 rounded-full glass border border-[var(--accent)] text-[var(--accent)] flex items-center justify-center mx-auto shadow-md">
                <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
              </div>
              <div>
                <span className="eyebrow-label text-[var(--accent)]">Digital verification seal</span>
                <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text)] tracking-tight">
                  Verified authentic report
                </h1>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <span className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full glass border border-[var(--accent)] text-[var(--accent)] text-xs font-semibold">
                  <span>✓</span>
                  <span>Ed25519 Cryptographic Signature Intact</span>
                </span>
                {data?.isDemoRecord && (
                  <span className="px-2.5 py-1 rounded-full bg-amber-500/15 text-[var(--attention)] border border-[var(--attention)]/30 text-[10px] font-semibold">
                    Illustrative Seed Record
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto leading-relaxed pt-1">
                The QR code confirms the report came from the issuing laboratory and has not been altered since sign-off.
              </p>
            </div>
          ) : isSuperseded ? (
            <div className="space-y-3">
              <div className="w-16 h-16 rounded-full glass border border-[var(--attention)] text-[var(--attention)] flex items-center justify-center mx-auto shadow-md">
                <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
              </div>
              <div>
                <span className="eyebrow-label text-[var(--attention)]">Amended document</span>
                <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text)] tracking-tight">
                  Result version superseded
                </h1>
              </div>
              <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto leading-relaxed">
                A newer amended report replaces this token. Please verify using the updated report token.
              </p>
              {data?.supersededByToken && (
                <Link
                  href={`/verify/${encodeURIComponent(data.supersededByToken)}`}
                  className="btn-primary-pill px-5 py-2 text-xs font-bold inline-flex text-white"
                >
                  View latest report version →
                </Link>
              )}
            </div>
          ) : isNotFound ? (
            <div className="space-y-3">
              <div className="w-16 h-16 rounded-full glass border border-[var(--critical)] text-[var(--critical)] flex items-center justify-center mx-auto shadow-md">
                <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </div>
              <div>
                <span className="eyebrow-label text-[var(--critical)]">Lookup failed</span>
                <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text)] tracking-tight">
                  Report not found
                </h1>
              </div>
              <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto leading-relaxed">
                No verified diagnostic report matches code <code className="font-mono text-[var(--text)]">{token}</code>.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="w-16 h-16 rounded-full glass border border-[var(--critical)] text-[var(--critical)] flex items-center justify-center mx-auto shadow-md">
                !
              </div>
              <h1 className="text-2xl font-bold text-[var(--text)]">
                {status === 'revoked' ? 'Report verification revoked' : 'Cryptographic integrity check failed'}
              </h1>
              <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto">
                Do not rely on this document. Contact the issuing laboratory directly.
              </p>
            </div>
          )}

          {!loading && !isNotFound && data?.laboratory && (
            <>
              <div className="p-5 rounded-[20px] bg-[var(--bg-raised)] border border-[var(--border)] text-left text-xs space-y-2.5 font-mono shadow-inner">
                <div className="flex items-center justify-between pb-1.5 border-b border-[var(--border)]">
                  <span className="eyebrow-label text-[10px] text-[var(--text-muted)]">Issuing facility</span>
                  <span className="data-tag text-[8px] px-2 py-0.5 rounded-full bg-[var(--accent)]/10 text-[var(--accent)] border border-[var(--accent)]/30 font-sans">
                    MLSCN {data.laboratory.verificationStatus}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--text-muted)]">Laboratory:</span>
                  <span className="font-bold text-[var(--text)] text-right">{data.laboratory.name}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--text-muted)]">Licence number:</span>
                  <span className="text-[var(--accent)] font-bold">{data.laboratory.mlscnNumber}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--text-muted)]">Verifying scientist:</span>
                  <span className="text-[var(--text)] text-right">
                    {data.approver?.name} ({data.approver?.licenseNumber || 'Licensed'})
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--text-muted)]">Issued:</span>
                  <span className="text-[var(--text)]">
                    {data.report?.issuedAt ? new Date(data.report.issuedAt).toLocaleString() : 'N/A'}
                  </span>
                </div>
              </div>

              <div className="p-4 sm:p-5 rounded-[20px] bg-[var(--bg-raised)] border border-[var(--border)] text-left text-xs space-y-2.5 font-mono shadow-inner">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[var(--text-muted)]">Patient (Masked):</span>
                  <span className="font-bold text-[var(--text)]">
                    {data.patientMasked?.initials} ({data.patientMasked?.sex}
                    {data.patientMasked?.ageYears ? `, ${data.patientMasked.ageYears} yrs` : ''})
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[var(--text-muted)]">Analyzed test:</span>
                  <span className="font-bold text-[var(--text)] sm:text-right break-words">{data.report?.testName}</span>
                </div>
                {data.report?.parameters?.map((p: any, idx: number) => (
                  <div key={idx} className="flex flex-wrap justify-between items-center gap-2 pt-1 border-t border-[var(--border)]/50">
                    <span className="text-[var(--text-muted)]">{p.parameterName}:</span>
                    <span className="font-bold text-[var(--accent)] sm:text-right break-words">
                      {p.value} {p.unit || ''} {p.referenceRange ? `(${p.referenceRange})` : ''}
                    </span>
                  </div>
                ))}
              </div>

              {data.cryptography && (
                <details className="group rounded-[20px] bg-[var(--bg-raised)] border border-[var(--border)] p-4 text-left font-mono text-xs cursor-pointer shadow-inner">
                  <summary className="font-semibold text-[var(--text)] flex items-center justify-between list-none">
                    <span className="text-xs">Cryptographic signature details</span>
                    <span className="text-[10px] text-[var(--text-muted)] group-open:rotate-180 transition-transform">▼</span>
                  </summary>
                  <div className="pt-3 space-y-2 text-[11px] border-t border-[var(--border)] mt-2">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="text-[var(--text-muted)]">Algorithm / Key ID:</span>
                      <span className="text-[var(--text)] break-all">
                        {data.cryptography.algorithm} ({data.cryptography.keyId})
                      </span>
                    </div>
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="text-[var(--text-muted)]">Document SHA-256:</span>
                      <span className="text-[var(--text)] truncate max-w-full sm:max-w-[200px]">
                        {data.cryptography.documentSha256}
                      </span>
                    </div>
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="text-[var(--text-muted)]">Verification status:</span>
                      <span className={data.signatureVerified ? 'text-[var(--accent)] font-semibold' : 'text-[var(--critical)] font-semibold'}>
                        {data.signatureVerified ? 'Signature verified authentic' : 'Verification mismatch'}
                      </span>
                    </div>
                  </div>
                </details>
              )}
            </>
          )}

          <div className="pt-2 flex flex-wrap justify-center gap-3">
            <Link
              href="/verify"
              className="btn-secondary-pill px-5 py-2.5 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              Verify another token
            </Link>
            <Link
              href="/"
              className="btn-secondary-pill px-5 py-2.5 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <span>← Back home</span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
