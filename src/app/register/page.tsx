'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AccentHeading } from '../../shared/components/AccentHeading';

function RegisterFormContent() {
  const router = useRouter();
  const params = useSearchParams();
  const nextPath = params.get('next');

  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: params.get('phone') || '',
    password: '',
    dateOfBirth: '',
    sex: 'female' as 'male' | 'female' | 'other',
    state: 'Lagos',
    lga: '',
    acceptedPrivacyTerms: false
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form)
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to register account');
      }
      router.push(nextPath && nextPath.startsWith('/') ? nextPath : '/patient/dashboard');
      router.refresh();
    } catch (err: any) {
      setError(err.message);
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen pt-32 pb-24 px-4 sm:px-6 flex items-center justify-center">
      <div className="w-full max-w-[540px] space-y-6">
        <div className="text-center space-y-2">
          <span className="eyebrow-label text-[var(--accent)]">Patient Onboarding</span>
          <AccentHeading plainText="Create your" accentText="health account." size="section" tag="h1" align="center" />
          <p className="text-xs sm:text-sm text-[var(--text-muted)]">
            Book tests across licensed laboratories and keep verified reports securely in one place.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="rounded-[28px] glass p-6 sm:p-8 space-y-4 shadow-2xl border border-[var(--border)]">
          {error && (
            <div className="p-3.5 rounded-xl bg-red-500/10 border border-[var(--critical)] text-[var(--critical)] text-xs font-medium">
              {error}
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--text)]">Full legal name *</label>
            <input
              type="text"
              required
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              placeholder="e.g. Chidinma Okafor"
              className="w-full px-4 py-2.5 rounded-xl bg-[var(--bg-raised)] text-[var(--text)] text-xs sm:text-sm border border-[var(--border)] outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text)]">Email address *</label>
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="you@example.com"
                className="w-full px-4 py-2.5 rounded-xl bg-[var(--bg-raised)] text-[var(--text)] text-xs sm:text-sm border border-[var(--border)] outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text)]">Phone number *</label>
              <input
                type="tel"
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="+234 803 000 0000"
                className="w-full px-4 py-2.5 rounded-xl bg-[var(--bg-raised)] text-[var(--text)] text-xs sm:text-sm border border-[var(--border)] outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text)]">Date of birth *</label>
              <input
                type="date"
                required
                value={form.dateOfBirth}
                onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
                className="w-full px-4 py-2.5 rounded-xl bg-[var(--bg-raised)] text-[var(--text)] text-xs sm:text-sm border border-[var(--border)] outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text)]">Sex *</label>
              <select
                value={form.sex}
                onChange={(e) => setForm({ ...form, sex: e.target.value as any })}
                className="w-full px-4 py-2.5 rounded-xl bg-[var(--bg-raised)] text-[var(--text)] text-xs sm:text-sm border border-[var(--border)] outline-none"
              >
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--text)]">Password (min 8 characters) *</label>
            <input
              type="password"
              required
              minLength={8}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              placeholder="Create a secure password"
              className="w-full px-4 py-2.5 rounded-xl bg-[var(--bg-raised)] text-[var(--text)] text-xs sm:text-sm border border-[var(--border)] outline-none"
            />
          </div>

          <label className="flex items-start gap-2.5 cursor-pointer pt-1 text-xs text-[var(--text-muted)]">
            <input
              type="checkbox"
              required
              checked={form.acceptedPrivacyTerms}
              onChange={(e) => setForm({ ...form, acceptedPrivacyTerms: e.target.checked })}
              className="mt-0.5 accent-[var(--accent)]"
            />
            <span>
              I agree to the{' '}
              <Link href="/terms" className="text-[var(--accent)] underline">
                Terms of Service
              </Link>{' '}
              and consent to confidential processing of my diagnostic health data per the{' '}
              <Link href="/privacy" className="text-[var(--accent)] underline">
                Privacy Policy
              </Link>
              .
            </span>
          </label>

          <button
            type="submit"
            disabled={loading}
            className="w-full btn-primary-pill py-3.5 text-xs sm:text-sm font-bold text-white cursor-pointer disabled:opacity-50"
          >
            {loading ? 'Creating account...' : 'Create patient account'}
          </button>

          <div className="text-center text-xs text-[var(--text-muted)] pt-2 border-t border-[var(--border)]">
            Already registered?{' '}
            <Link href="/login" className="text-[var(--accent)] font-semibold hover:underline">
              Sign in here
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<div className="min-h-screen pt-32 text-center text-xs text-[var(--text-muted)]">Loading...</div>}>
      <RegisterFormContent />
    </Suspense>
  );
}
