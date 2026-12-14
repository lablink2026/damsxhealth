'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AccentHeading } from '../../shared/components/AccentHeading';

function LoginPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get('next');

  const [roleTab, setRoleTab] = useState<'patient' | 'lab'>('patient');
  const [patientAuthMode, setPatientAuthMode] = useState<'otp' | 'password'>('otp');

  // Patient OTP state
  const [patientPhone, setPatientPhone] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [patientOtp, setPatientOtp] = useState('');
  const [devPreviewCode, setDevPreviewCode] = useState<string | null>(null);

  // Password login state (for patients in password mode OR lab/admin staff)
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const redirectAfterLogin = (user: any) => {
    if (nextPath && nextPath.startsWith('/')) {
      router.push(nextPath);
      router.refresh();
      return;
    }
    if (user.role === 'platform_admin') {
      router.push('/admin');
    } else if (user.role === 'lab_admin' || user.role === 'lab_staff') {
      const slug = user.memberships?.[0]?.labSlug || 'synlab-vi';
      router.push(`/lab/${slug}/overview`);
    } else {
      router.push('/patient/dashboard');
    }
    router.refresh();
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setDevPreviewCode(null);

    try {
      const res = await fetch('/api/auth/otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: patientPhone })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to send verification code');
      }
      setOtpSent(true);
      if (data.devPreviewCode) {
        setDevPreviewCode(data.devPreviewCode);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/auth/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: patientPhone, code: patientOtp })
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.requiresRegistration) {
          router.push(`/register?phone=${encodeURIComponent(patientPhone)}`);
          return;
        }
        throw new Error(data.error || 'Verification failed');
      }
      redirectAfterLogin(data.user);
    } catch (err: any) {
      setError(err.message);
      setLoading(false);
    }
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Invalid credentials');
      }
      redirectAfterLogin(data.user);
    } catch (err: any) {
      setError(err.message);
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen pt-32 pb-24 px-4 sm:px-6 flex items-center justify-center">
      <div className="w-full max-w-[480px] space-y-6">
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full glass border border-[var(--border)]">
            <svg className="w-3.5 h-3.5 text-[var(--accent)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.75">
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </svg>
            <span className="eyebrow-label text-[10px] text-[var(--accent)]">Secure authentication</span>
          </div>

          <AccentHeading plainText="Sign in to" accentText="DamsX." size="section" tag="h1" align="center" />

          <p className="text-xs sm:text-sm text-[var(--text-muted)] max-w-sm mx-auto">
            Choose your portal: patient health account or diagnostic laboratory console.
          </p>
        </div>

        {/* Role Switcher Pill Tabs */}
        <div className="p-1 rounded-full glass border border-[var(--border)] grid grid-cols-2 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setRoleTab('patient');
              setError(null);
            }}
            className={`py-2.5 rounded-full transition-all flex items-center justify-center gap-2 cursor-pointer ${
              roleTab === 'patient'
                ? 'bg-[var(--accent)] text-white font-bold shadow-sm'
                : 'text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            <span>Patient portal</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setRoleTab('lab');
              setError(null);
            }}
            className={`py-2.5 rounded-full transition-all flex items-center justify-center gap-2 cursor-pointer ${
              roleTab === 'lab'
                ? 'bg-[var(--accent)] text-white font-bold shadow-sm'
                : 'text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            <span>Lab &amp; admin console</span>
          </button>
        </div>

        <div className="rounded-[28px] glass p-6 sm:p-8 space-y-5 shadow-2xl border border-[var(--border)]">
          {error && (
            <div className="p-3.5 rounded-xl bg-red-500/10 border border-[var(--critical)] text-[var(--critical)] text-xs font-medium">
              {error}
            </div>
          )}

          {roleTab === 'patient' ? (
            <div className="space-y-4">
              <div className="flex justify-center gap-4 text-xs border-b border-[var(--border)] pb-3">
                <button
                  type="button"
                  onClick={() => {
                    setPatientAuthMode('otp');
                    setError(null);
                  }}
                  className={`font-semibold cursor-pointer ${
                    patientAuthMode === 'otp' ? 'text-[var(--accent)] underline' : 'text-[var(--text-muted)]'
                  }`}
                >
                  Phone OTP code
                </button>
                <span className="text-[var(--border)]">|</span>
                <button
                  type="button"
                  onClick={() => {
                    setPatientAuthMode('password');
                    setError(null);
                  }}
                  className={`font-semibold cursor-pointer ${
                    patientAuthMode === 'password' ? 'text-[var(--accent)] underline' : 'text-[var(--text-muted)]'
                  }`}
                >
                  Email &amp; password
                </button>
              </div>

              {patientAuthMode === 'otp' ? (
                <form onSubmit={otpSent ? handleVerifyOtp : handleSendOtp} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[var(--text)]">Phone number</label>
                    <input
                      type="tel"
                      value={patientPhone}
                      onChange={(e) => setPatientPhone(e.target.value)}
                      placeholder="+234 803 000 0001"
                      required
                      disabled={otpSent}
                      className="w-full px-4 py-3 rounded-full bg-[var(--bg-raised)] text-[var(--text)] text-xs sm:text-sm border border-[var(--border)] focus:border-[var(--accent)] outline-none disabled:opacity-70"
                    />
                  </div>

                  {otpSent && (
                    <div className="space-y-2 animate-in fade-in duration-150">
                      {devPreviewCode && (
                        <div className="p-3 rounded-xl bg-[var(--accent)]/10 border border-[var(--accent)]/30 text-xs font-mono text-[var(--text)]">
                          Dev SMS preview code: <strong className="text-[var(--accent)]">{devPreviewCode}</strong>
                        </div>
                      )}
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold text-[var(--text)]">6-digit verification code</label>
                        <button
                          type="button"
                          onClick={() => {
                            setOtpSent(false);
                            setPatientOtp('');
                            setDevPreviewCode(null);
                          }}
                          className="text-[11px] text-[var(--accent)] font-medium cursor-pointer hover:underline"
                        >
                          Change number / resend
                        </button>
                      </div>
                      <input
                        type="text"
                        value={patientOtp}
                        onChange={(e) => setPatientOtp(e.target.value)}
                        placeholder="Enter 6-digit code"
                        maxLength={6}
                        required
                        className="w-full px-4 py-3 rounded-full bg-[var(--bg-raised)] text-[var(--text)] text-xs sm:text-sm tracking-widest font-mono text-center border border-[var(--border)] focus:border-[var(--accent)] outline-none"
                      />
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full btn-primary-pill py-3.5 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 text-white cursor-pointer disabled:opacity-50"
                  >
                    <span>{loading ? 'Please wait...' : otpSent ? 'Verify & access portal' : 'Send verification code'}</span>
                  </button>
                </form>
              ) : (
                <form onSubmit={handlePasswordLogin} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[var(--text)]">Email or phone</label>
                    <input
                      type="text"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="olumide.adeyemi@example.com"
                      required
                      className="w-full px-4 py-3 rounded-full bg-[var(--bg-raised)] text-[var(--text)] text-xs sm:text-sm border border-[var(--border)] focus:border-[var(--accent)] outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[var(--text)]">Password</label>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••••••"
                      required
                      className="w-full px-4 py-3 rounded-full bg-[var(--bg-raised)] text-[var(--text)] text-xs sm:text-sm border border-[var(--border)] focus:border-[var(--accent)] outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full btn-primary-pill py-3.5 text-xs sm:text-sm font-bold text-white cursor-pointer disabled:opacity-50"
                  >
                    {loading ? 'Signing in...' : 'Sign in to patient portal'}
                  </button>
                </form>
              )}

              <div className="text-center text-xs text-[var(--text-muted)]">
                New patient?{' '}
                <Link href="/register" className="text-[var(--accent)] font-semibold hover:underline">
                  Create an account
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handlePasswordLogin} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--text)]">Work email address</label>
                <input
                  type="email"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="admin@synlabvi.ng"
                  required
                  className="w-full px-4 py-3 rounded-full bg-[var(--bg-raised)] text-[var(--text)] text-xs sm:text-sm border border-[var(--border)] focus:border-[var(--accent)] outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--text)]">Password</label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  required
                  className="w-full px-4 py-3 rounded-full bg-[var(--bg-raised)] text-[var(--text)] text-xs sm:text-sm border border-[var(--border)] focus:border-[var(--accent)] outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full btn-primary-pill py-3.5 text-xs sm:text-sm font-bold text-white cursor-pointer disabled:opacity-50"
              >
                {loading ? 'Signing in...' : 'Launch authorized console'}
              </button>
            </form>
          )}

          {/* Explicit Dev / Seed Sandbox Credentials Helper (prefills real login form) */}
          <details className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-3.5 text-[11px] text-[var(--text-muted)]">
            <summary className="font-semibold text-[var(--text)] cursor-pointer">
              Seeded demo test accounts (Prefill)
            </summary>
            <div className="pt-2.5 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setRoleTab('patient');
                  setPatientAuthMode('password');
                  setIdentifier('olumide.adeyemi@example.com');
                  setPassword('Lablink2026!');
                }}
                className="px-2.5 py-1 rounded-full bg-[var(--bg-raised)] border border-[var(--border)] hover:border-[var(--accent)] cursor-pointer"
              >
                Patient (Olumide)
              </button>
              <button
                type="button"
                onClick={() => {
                  setRoleTab('lab');
                  setIdentifier('admin@synlabvi.ng');
                  setPassword('Lablink2026!');
                }}
                className="px-2.5 py-1 rounded-full bg-[var(--bg-raised)] border border-[var(--border)] hover:border-[var(--accent)] cursor-pointer"
              >
                Lab Admin (Synlab VI)
              </button>
              <button
                type="button"
                onClick={() => {
                  setRoleTab('lab');
                  setIdentifier('admin@lablink.ng');
                  setPassword('Lablink2026!');
                }}
                className="px-2.5 py-1 rounded-full bg-[var(--bg-raised)] border border-[var(--border)] hover:border-[var(--accent)] cursor-pointer"
              >
                Platform Admin
              </button>
            </div>
          </details>

          <div className="pt-2 border-t border-[var(--border)] flex justify-between items-center text-xs">
            <Link href="/" className="text-[var(--text-muted)] hover:text-[var(--text)] transition">
              ← Return to homepage
            </Link>
            <span className="text-[var(--text-muted)]">
              Need help?{' '}
              <a href="mailto:support@damsxhealth.com" className="text-[var(--accent)] hover:underline">
                Support
              </a>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen pt-32 text-center text-xs text-[var(--text-muted)]">Loading...</div>}>
      <LoginPageContent />
    </Suspense>
  );
}
