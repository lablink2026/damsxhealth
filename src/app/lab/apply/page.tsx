'use client';

import React, { useState } from 'react';
import Link from 'next/link';

export default function LabApplyPage() {
  const [submitted, setSubmitted] = useState<any>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    facilityName: '',
    licenseNumber: '',
    cacNumber: '',
    directorName: '',
    email: '',
    phone: '',
    state: 'Lagos',
    lga: '',
    address: '',
    homePhlebotomy: true,
    adminPassword: ''
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch('/api/labs/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData,
          adminPassword: formData.adminPassword || undefined
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to submit application');
      }
      setSubmitted(data.application);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-[860px] mx-auto px-4 sm:px-6 pt-32 sm:pt-40 pb-24 space-y-10">
      <div className="space-y-3 text-center sm:text-left">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--accent)] font-semibold">
          <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
          <span>Accredited Partner Onboarding</span>
        </div>
        <h1 className="text-3xl sm:text-5xl font-extrabold text-[var(--text)] tracking-tight">
          Bring your laboratory to DamsX.
        </h1>
        <p className="text-sm sm:text-base text-[var(--text-muted)] max-w-2xl leading-relaxed">
          Join Nigeria&apos;s network of verified diagnostic laboratories. Expand your patient reach, streamline sample tracking, and issue verifiable digital reports.
        </p>
      </div>

      {submitted ? (
        <div className="p-8 sm:p-12 rounded-3xl bg-[var(--card)] border border-[var(--border)] shadow-xl text-center space-y-5">
          <div className="w-16 h-16 rounded-2xl bg-[var(--accent)]/15 text-[var(--accent)] flex items-center justify-center mx-auto text-3xl">
            ✓
          </div>
          <h2 className="text-2xl font-bold text-[var(--text)]">Application Saved &amp; Queued</h2>
          <p className="text-sm text-[var(--text-muted)] max-w-lg mx-auto leading-relaxed">
            Thank you for registering <strong className="text-[var(--text)]">{submitted.facilityName}</strong>.
            Your facility workspace slug is <code className="font-mono text-[var(--accent)]">{submitted.slug}</code> (Status: <strong>{submitted.status}</strong>). Our team will review your MLSCN credentials shortly.
          </p>
          <div className="pt-4 flex flex-wrap justify-center gap-3">
            <Link href="/" className="btn-primary-pill px-6 py-2.5 text-xs font-bold text-white inline-flex items-center gap-2">
              Return to Homepage
            </Link>
            <Link href="/login" className="btn-secondary-pill px-6 py-2.5 text-xs font-semibold inline-flex items-center gap-2">
              Sign in to console
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <form onSubmit={handleSubmit} className="lg:col-span-8 p-6 sm:p-8 rounded-3xl bg-[var(--card)] border border-[var(--border)] shadow-sm space-y-5">
            {error && (
              <div className="p-3.5 rounded-xl bg-red-500/10 border border-[var(--critical)] text-[var(--critical)] text-xs font-medium">
                {error}
              </div>
            )}

            <div className="space-y-4">
              <h2 className="text-lg font-bold text-[var(--text)] border-b border-[var(--border)] pb-3">
                Laboratory Information
              </h2>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--text)]">Facility Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Lagos Central Diagnostics"
                  value={formData.facilityName}
                  onChange={(e) => setFormData({ ...formData, facilityName: e.target.value })}
                  className="w-full px-4 py-2.5 rounded-xl bg-[var(--surface)] text-[var(--text)] text-xs sm:text-sm border border-[var(--border)] outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[var(--text)]">MLSCN Licence Number *</label>
                  <input
                    type="text"
                    required
                    placeholder="MLSCN/LAB/20XX/XXXX"
                    value={formData.licenseNumber}
                    onChange={(e) => setFormData({ ...formData, licenseNumber: e.target.value })}
                    className="w-full px-4 py-2.5 rounded-xl bg-[var(--surface)] text-[var(--text)] text-xs sm:text-sm border border-[var(--border)] outline-none font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[var(--text)]">CAC RC Number</label>
                  <input
                    type="text"
                    placeholder="RC-1234567"
                    value={formData.cacNumber}
                    onChange={(e) => setFormData({ ...formData, cacNumber: e.target.value })}
                    className="w-full px-4 py-2.5 rounded-xl bg-[var(--surface)] text-[var(--text)] text-xs sm:text-sm border border-[var(--border)] outline-none font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[var(--text)]">State / Territory *</label>
                  <select
                    value={formData.state}
                    onChange={(e) => setFormData({ ...formData, state: e.target.value })}
                    className="w-full px-4 py-2.5 rounded-xl bg-[var(--surface)] text-[var(--text)] text-xs sm:text-sm border border-[var(--border)] outline-none"
                  >
                    <option value="Lagos">Lagos State</option>
                    <option value="Abuja (FCT)">Federal Capital Territory (Abuja)</option>
                    <option value="Rivers">Rivers State</option>
                    <option value="Oyo">Oyo State</option>
                    <option value="Other">Other States</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[var(--text)]">LGA / District *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Eti-Osa, Ikeja, Garki"
                    value={formData.lga}
                    onChange={(e) => setFormData({ ...formData, lga: e.target.value })}
                    className="w-full px-4 py-2.5 rounded-xl bg-[var(--surface)] text-[var(--text)] text-xs sm:text-sm border border-[var(--border)] outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--text)]">Physical Laboratory Address *</label>
                <input
                  type="text"
                  required
                  placeholder="Street address & landmarks"
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  className="w-full px-4 py-2.5 rounded-xl bg-[var(--surface)] text-[var(--text)] text-xs sm:text-sm border border-[var(--border)] outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--text)]">Scientist / Director in Charge *</label>
                <input
                  type="text"
                  required
                  placeholder="Full name & credentials (e.g. MLS, FMLSCN)"
                  value={formData.directorName}
                  onChange={(e) => setFormData({ ...formData, directorName: e.target.value })}
                  className="w-full px-4 py-2.5 rounded-xl bg-[var(--surface)] text-[var(--text)] text-xs sm:text-sm border border-[var(--border)] outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[var(--text)]">Official Email *</label>
                  <input
                    type="email"
                    required
                    placeholder="admin@labname.ng"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    className="w-full px-4 py-2.5 rounded-xl bg-[var(--surface)] text-[var(--text)] text-xs sm:text-sm border border-[var(--border)] outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[var(--text)]">Phone Number *</label>
                  <input
                    type="tel"
                    required
                    placeholder="+234 80X XXX XXXX"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    className="w-full px-4 py-2.5 rounded-xl bg-[var(--surface)] text-[var(--text)] text-xs sm:text-sm border border-[var(--border)] outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--text)]">Lab Console Password (min 8 chars, optional)</label>
                <input
                  type="password"
                  minLength={8}
                  placeholder="Set password for your LabOS admin login"
                  value={formData.adminPassword}
                  onChange={(e) => setFormData({ ...formData, adminPassword: e.target.value })}
                  className="w-full px-4 py-2.5 rounded-xl bg-[var(--surface)] text-[var(--text)] text-xs sm:text-sm border border-[var(--border)] outline-none"
                />
              </div>

              <div className="pt-1">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formData.homePhlebotomy}
                    onChange={(e) => setFormData({ ...formData, homePhlebotomy: e.target.checked })}
                    className="w-4 h-4 rounded accent-[var(--accent)]"
                  />
                  <span className="text-xs text-[var(--text)] font-medium">
                    Our facility offers mobile phlebotomists for home sample collection
                  </span>
                </label>
              </div>
            </div>

            <div className="pt-4 border-t border-[var(--border)]">
              <button
                type="submit"
                disabled={submitting}
                className="btn-primary-pill w-full py-3.5 text-xs sm:text-sm font-bold text-white shadow-md cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Submitting Application...' : 'Submit Laboratory Application'}
              </button>
            </div>
          </form>

          <div className="lg:col-span-4 space-y-4">
            <div className="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--border)] space-y-4">
              <h3 className="font-bold text-sm text-[var(--text)]">Why partner with DamsX?</h3>
              <ul className="space-y-3 text-xs text-[var(--text-muted)]">
                <li className="flex items-start gap-2">
                  <span className="text-[var(--accent)] font-bold">✓</span>
                  <span><strong>Direct patient discovery</strong> across Lagos &amp; Abuja with upfront pricing.</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-[var(--accent)] font-bold">✓</span>
                  <span><strong>Barcoded specimen tracking</strong> from collection to verified release.</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-[var(--accent)] font-bold">✓</span>
                  <span><strong>Two-tier clinical sign-off</strong> protecting diagnostic integrity.</span>
                </li>
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
