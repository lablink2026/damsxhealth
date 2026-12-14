'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AccentHeading } from '../../shared/components/AccentHeading';

export default function LabWorkspacesSelectorPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [workspaces, setWorkspaces] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/labs/workspaces', { cache: 'no-store' })
      .then(async (res) => {
        if (res.status === 401) {
          router.push('/login?next=/lab');
          return null;
        }
        const body = await res.json();
        if (!res.ok) {
          throw new Error(body.error || 'Laboratory staff membership is required to access LabOS.');
        }
        return body;
      })
      .then((data) => {
        if (!data) return;
        const list = data.workspaces || [];
        if (list.length === 1) {
          router.replace(`/lab/${list[0].slug}/overview`);
          return;
        }
        setWorkspaces(list);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [router]);

  if (loading) {
    return (
      <div className="max-w-3xl mx-auto px-4 pt-36 pb-24 text-center text-xs font-mono text-[var(--text-muted)]">
        Loading your laboratory workspaces...
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-32 pb-24 space-y-8">
      <div className="space-y-2 text-center">
        <span className="eyebrow-label text-[var(--accent)]">LabOS Multi-Tenant Selector</span>
        <AccentHeading plainText="Select your" accentText="laboratory workspace." size="section" tag="h1" align="center" />
      </div>

      {error ? (
        <div className="rounded-3xl glass p-8 text-center space-y-4 border border-[var(--border)]">
          <p className="text-sm text-[var(--critical)]">{error}</p>
          <div className="flex justify-center gap-3">
            <Link href="/lab/apply" className="btn-primary-pill px-6 py-2.5 text-xs font-bold text-white">
              Register a New Lab
            </Link>
            <Link href="/" className="btn-secondary-pill px-6 py-2.5 text-xs font-semibold">
              Return Home
            </Link>
          </div>
        </div>
      ) : workspaces.length === 0 ? (
        <div className="rounded-3xl glass p-8 text-center space-y-4 border border-[var(--border)]">
          <p className="text-sm text-[var(--text-muted)]">
            You do not belong to an active laboratory workspace yet.
          </p>
          <Link href="/lab/apply" className="btn-primary-pill px-6 py-2.5 text-xs font-bold text-white inline-block">
            Apply to Onboard Your Facility
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {workspaces.map((w) => (
            <Link
              key={w.labId}
              href={`/lab/${w.slug}/overview`}
              className="rounded-2xl bg-[var(--card)] p-6 border border-[var(--border)] card-hover-lift space-y-3 block"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="data-tag text-[10px] px-2.5 py-0.5 rounded-full bg-[var(--accent)]/10 text-[var(--accent)]">
                  {w.roleLabel}
                </span>
                <span className="text-[11px] font-mono capitalize text-[var(--text-muted)]">
                  {w.verificationStatus}
                </span>
              </div>
              <h2 className="text-lg font-bold text-[var(--text)]">{w.name}</h2>
              <p className="text-xs text-[var(--text-muted)] font-mono">
                {w.location} · {w.mlscnNumber}
              </p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
