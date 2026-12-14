'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AccentHeading } from '../../../../shared/components/AccentHeading';

export default function AcceptLabInvitationPage({ params }: { params: { token: string } }) {
  const router = useRouter();
  const token = decodeURIComponent(params.token || '');
  const [loading, setLoading] = useState(true);
  const [invite, setInvite] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    fetch(`/api/labs/invite/${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || 'Invitation invalid');
        return body;
      })
      .then((data) => setInvite(data.invitation))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [token]);

  const handleAccept = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch(`/api/labs/invite/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: password || undefined,
          phone: phone || undefined
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to accept invitation');
      }
      router.push(`/lab/${data.labSlug}/overview`);
      router.refresh();
    } catch (err: any) {
      setError(err.message);
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen pt-32 pb-24 px-4 flex items-center justify-center">
      <div className="w-full max-w-md rounded-[28px] glass p-6 sm:p-8 border border-[var(--border)] shadow-2xl space-y-5">
        {loading ? (
          <p className="text-xs font-mono text-center text-[var(--text-muted)] py-8">
            Verifying staff invitation...
          </p>
        ) : !invite ? (
          <div className="text-center space-y-4">
            <h1 className="text-xl font-bold text-[var(--text)]">Invitation Unavailable</h1>
            <p className="text-xs text-[var(--critical)]">{error || 'This link has expired or been revoked.'}</p>
            <Link href="/login" className="btn-secondary-pill px-5 py-2 text-xs font-semibold inline-block">
              Go to Sign In
            </Link>
          </div>
        ) : (
          <form onSubmit={handleAccept} className="space-y-4">
            <div className="text-center space-y-1">
              <span className="eyebrow-label text-[var(--accent)]">LabOS Team Invitation</span>
              <AccentHeading plainText="Join" accentText={invite.labName} size="card" tag="h1" align="center" />
              <p className="text-xs text-[var(--text-muted)] pt-1">
                Invited as <strong className="text-[var(--text)]">{invite.roleLabel}</strong> ({invite.maskedEmail})
              </p>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-[var(--critical)] text-[var(--critical)] text-xs">
                {error}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text)]">
                {invite.existingAccount ? 'Enter your existing password' : 'Create workspace password (min 8 chars)'} *
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full px-4 py-3 rounded-full bg-[var(--bg-raised)] text-[var(--text)] text-xs sm:text-sm border border-[var(--border)] outline-none"
              />
            </div>

            {!invite.existingAccount && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--text)]">Phone number (optional)</label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+234 80X XXX XXXX"
                  className="w-full px-4 py-3 rounded-full bg-[var(--bg-raised)] text-[var(--text)] text-xs sm:text-sm border border-[var(--border)] outline-none"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full btn-primary-pill py-3.5 text-xs sm:text-sm font-bold text-white cursor-pointer disabled:opacity-50"
            >
              {submitting ? 'Joining workspace...' : 'Accept & Open LabOS Console →'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
