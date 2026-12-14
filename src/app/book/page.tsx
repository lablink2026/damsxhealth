'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AccentHeading } from '../../shared/components/AccentHeading';

function BookingPageContent() {
  const router = useRouter();
  const params = useSearchParams();
  const initialLab = params.get('lab') || '';
  const initialTest = params.get('test')?.toUpperCase() || '';
  const initialCollection = params.get('collection') === 'home_collection' ? 'home_collection' : 'walk_in';
  const confirmedRef = params.get('confirmed_ref') || '';
  const paymentRef = params.get('payment_ref') || '';

  const [authUser, setAuthUser] = useState<any>(null);
  const [labs, setLabs] = useState<any[]>([]);
  const [selectedLabSlug, setSelectedLabSlug] = useState(initialLab);
  const [labTests, setLabTests] = useState<any[]>([]);
  const [selectedTestCodes, setSelectedTestCodes] = useState<string[]>(initialTest ? [initialTest] : []);
  const [collectionType, setCollectionType] = useState<'walk_in' | 'home_collection'>(initialCollection);
  const [scheduledDate, setScheduledDate] = useState(() => {
    const d = new Date(Date.now() + 86400000);
    return d.toISOString().slice(0, 10);
  });
  const [scheduledSlot, setScheduledSlot] = useState('08:30 - 09:30 AM');
  const [address, setAddress] = useState('');
  const [paymentOption, setPaymentOption] = useState<'paystack' | 'pay_at_lab'>('paystack');

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmedBooking, setConfirmedBooking] = useState<any>(
    confirmedRef ? { reference: confirmedRef, paymentStatus: 'Payment verified online' } : null
  );

  // Verify Paystack callback payment_ref if returned from gateway
  useEffect(() => {
    if (!paymentRef) return;
    fetch('/api/payments/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reference: paymentRef })
    })
      .then((res) => res.json())
      .then((data) => {
        if (data.verified) {
          setConfirmedBooking({
            reference: data.bookingReference || paymentRef,
            totalNgn: data.amountKobo ? `₦${(data.amountKobo / 100).toLocaleString()}` : undefined,
            paymentStatus: 'Paid & verified online'
          });
        }
      })
      .catch(() => {});
  }, [paymentRef]);

  // Load authenticated user and verified labs
  useEffect(() => {
    Promise.all([
      fetch('/api/auth/me', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : { user: null })),
      fetch('/api/marketplace/labs').then((r) => r.json())
    ])
      .then(([meData, labsData]) => {
        setAuthUser(meData?.user ?? null);
        const list = labsData?.labs || [];
        setLabs(list);
        if (list.length > 0) {
          const matched = list.find((l: any) => l.slug === initialLab);
          setSelectedLabSlug(matched ? matched.slug : list[0].slug);
        }
      })
      .finally(() => setLoading(false));
  }, [initialLab]);

  // Load test catalog whenever selectedLabSlug changes
  useEffect(() => {
    if (!selectedLabSlug) return;
    fetch(`/api/marketplace/labs/${encodeURIComponent(selectedLabSlug)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        const tests = body?.tests || [];
        setLabTests(tests);
        if (tests.length > 0 && selectedTestCodes.length === 0) {
          const fbs = tests.find((t: any) => t.code === 'FBS');
          setSelectedTestCodes([fbs ? fbs.code : tests[0].code]);
        }
      });
  }, [selectedLabSlug]);

  const activeLab = labs.find((l) => l.slug === selectedLabSlug);
  const selectedTestObjects = labTests.filter((t) => selectedTestCodes.includes(t.code));
  const subtotalKobo = selectedTestObjects.reduce((sum, t) => sum + Number(t.priceKobo || 0), 0);
  const homeFeeKobo =
    collectionType === 'home_collection' && activeLab?.homeCollectionEnabled
      ? Number(activeLab.homeCollectionFeeKobo || 0)
      : 0;
  const totalKobo = subtotalKobo + homeFeeKobo;

  const toggleTestCode = (code: string) => {
    setSelectedTestCodes((prev) =>
      prev.includes(code) ? (prev.length > 1 ? prev.filter((c) => c !== code) : prev) : [...prev, code]
    );
  };

  const handleBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authUser) {
      router.push(`/login?next=${encodeURIComponent(`/book?lab=${selectedLabSlug}&collection=${collectionType}`)}`);
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          labSlug: selectedLabSlug,
          testCodes: selectedTestCodes,
          collectionType,
          scheduledDate,
          scheduledSlot,
          collectionAddress: collectionType === 'home_collection' ? address : undefined,
          collectionLga: activeLab?.lga,
          paymentOption
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Booking failed');
      }

      if (data.authorizationUrl) {
        window.location.href = data.authorizationUrl;
        return;
      }

      setConfirmedBooking({
        reference: data.booking.reference,
        labName: data.booking.labName,
        collectionType: data.booking.collectionType,
        scheduledDate: data.booking.scheduledDate,
        scheduledSlot: data.booking.scheduledSlot,
        patientName: authUser.fullName,
        totalNgn: `₦${(data.booking.totalKobo / 100).toLocaleString()}`,
        paymentStatus: 'Pay at laboratory reception'
      });
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (confirmedBooking) {
    return (
      <div className="max-w-xl mx-auto px-4 pt-32 sm:pt-40 pb-24 space-y-6">
        <div className="rounded-[28px] glass p-6 sm:p-10 shadow-2xl text-center space-y-6 border border-[var(--border)]">
          <div className="w-16 h-16 rounded-full glass border border-[var(--accent)] text-[var(--accent)] flex items-center justify-center mx-auto shadow-md">
            <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <div className="space-y-1">
            <span className="eyebrow-label text-[var(--accent)]">Order confirmed</span>
            <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text)]">Appointment reserved</h1>
            <p className="text-xs font-mono text-[var(--text-muted)]">
              Reference: <span className="font-bold text-[var(--accent)]">{confirmedBooking.reference}</span>
            </p>
          </div>
          <div className="p-5 rounded-[20px] bg-[var(--bg-raised)] border border-[var(--border)] text-left text-xs space-y-2.5 font-mono">
            {confirmedBooking.labName && (
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Facility:</span>
                <span className="font-bold text-[var(--text)]">{confirmedBooking.labName}</span>
              </div>
            )}
            {confirmedBooking.scheduledDate && (
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Schedule:</span>
                <span className="text-[var(--text)]">
                  {confirmedBooking.scheduledDate} ({confirmedBooking.scheduledSlot})
                </span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">Payment:</span>
              <span className="font-bold text-[var(--gold)]">{confirmedBooking.paymentStatus}</span>
            </div>
            {confirmedBooking.totalNgn && (
              <div className="pt-2 border-t border-[var(--border)] flex justify-between text-sm font-sans">
                <span className="font-semibold text-[var(--text-muted)]">Total:</span>
                <span className="font-bold text-[var(--text)]">{confirmedBooking.totalNgn}</span>
              </div>
            )}
          </div>
          <div className="flex flex-col sm:flex-row gap-3">
            <Link href="/patient/dashboard" className="flex-1 btn-primary-pill text-center py-3 text-xs font-bold text-white">
              Go to my health portal
            </Link>
            <button
              onClick={() => setConfirmedBooking(null)}
              className="flex-1 btn-secondary-pill py-3 text-xs font-semibold cursor-pointer"
            >
              Book another test
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 pt-28 sm:pt-40 pb-24 space-y-10">
      <div className="text-center space-y-2 max-w-xl mx-auto">
        <span className="eyebrow-label text-[var(--accent)]">Appointment scheduling</span>
        <AccentHeading plainText="Schedule your" accentText="laboratory test." size="section" tag="h1" align="center" />
        <p className="text-xs sm:text-sm text-[var(--text-muted)]">
          Select an accredited facility, choose one or more tests, and confirm walk-in or home collection.
        </p>
      </div>

      {!loading && !authUser && (
        <div className="max-w-2xl mx-auto p-4 rounded-2xl bg-[var(--surface)] border border-[var(--accent)]/30 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
          <span className="text-[var(--text)]">
            Sign in with your patient account to link results directly to your private medical portal.
          </span>
          <div className="flex gap-2 flex-shrink-0">
            <Link
              href={`/login?next=${encodeURIComponent('/book')}`}
              className="btn-primary-pill px-4 py-2 font-bold text-white"
            >
              Sign in
            </Link>
            <Link href="/register?next=/book" className="btn-secondary-pill px-4 py-2 font-semibold">
              Register
            </Link>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <form onSubmit={handleBooking} className="lg:col-span-7 space-y-6">
          {error && (
            <div className="p-4 rounded-2xl bg-red-500/10 border border-[var(--critical)] text-[var(--critical)] text-xs font-medium">
              {error}
            </div>
          )}

          {/* Collection Mode */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setCollectionType('walk_in')}
              className={`p-4 rounded-2xl border text-left transition cursor-pointer ${
                collectionType === 'walk_in'
                  ? 'bg-[var(--bg-raised)] border-[var(--accent)] shadow-md'
                  : 'glass border-[var(--border)] text-[var(--text-muted)]'
              }`}
            >
              <div className="font-bold text-xs text-[var(--text)]">Walk-in visit</div>
              <div className="text-[11px] text-[var(--text-muted)] mt-1">Visit the lab reception during your slot</div>
              <div className="pt-2 text-sm font-serif italic font-bold text-[var(--text)]">No pickup fee</div>
            </button>

            <button
              type="button"
              disabled={!activeLab?.homeCollectionEnabled}
              onClick={() => setCollectionType('home_collection')}
              className={`p-4 rounded-2xl border text-left transition cursor-pointer disabled:opacity-50 ${
                collectionType === 'home_collection'
                  ? 'bg-[var(--bg-raised)] border-[var(--accent)] shadow-md'
                  : 'glass border-[var(--border)] text-[var(--text-muted)]'
              }`}
            >
              <div className="font-bold text-xs text-[var(--text)]">Home collection</div>
              <div className="text-[11px] text-[var(--text-muted)] mt-1">Phlebotomist dispatched with cold-chain kit</div>
              <div className="pt-2 text-sm font-serif italic font-bold text-[var(--accent)]">
                +₦{((activeLab?.homeCollectionFeeKobo || 0) / 100).toLocaleString()}
              </div>
            </button>
          </div>

          <div className="rounded-[28px] glass p-6 sm:p-8 space-y-5 border border-[var(--border)] shadow-xl">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text)]">Select verified facility</label>
              <select
                value={selectedLabSlug}
                onChange={(e) => setSelectedLabSlug(e.target.value)}
                className="w-full px-4 py-3 rounded-full bg-[var(--bg-raised)] text-[var(--text)] text-xs sm:text-sm border border-[var(--border)] outline-none font-medium"
              >
                {labs.map((l) => (
                  <option key={l.id} value={l.slug}>
                    {l.name} ({l.lga}, {l.state})
                  </option>
                ))}
              </select>
            </div>

            {/* Select one or more real tests */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[var(--text)]">
                Select diagnostic tests ({selectedTestCodes.length} selected)
              </label>
              <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                {labTests.map((t) => {
                  const checked = selectedTestCodes.includes(t.code);
                  return (
                    <label
                      key={t.id}
                      className={`p-3 rounded-xl border flex items-center justify-between gap-2 cursor-pointer text-xs transition ${
                        checked
                          ? 'bg-[var(--accent)]/10 border-[var(--accent)]'
                          : 'bg-[var(--bg-raised)] border-[var(--border)]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleTestCode(t.code)}
                          className="accent-[var(--accent)]"
                        />
                        <div>
                          <div className="font-bold text-[var(--text)]">{t.name}</div>
                          <div className="text-[10px] text-[var(--text-muted)] font-mono">
                            {t.code} · {t.sampleType} · {t.turnaroundHours}h
                          </div>
                        </div>
                      </div>
                      <div className="font-serif italic text-sm font-bold text-[var(--text)]">
                        ₦{(t.priceKobo / 100).toLocaleString()}
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--text)]">Appointment date</label>
                <input
                  type="date"
                  value={scheduledDate}
                  onChange={(e) => setScheduledDate(e.target.value)}
                  required
                  className="w-full px-4 py-3 rounded-full bg-[var(--bg-raised)] text-[var(--text)] text-xs sm:text-sm border border-[var(--border)] outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--text)]">Time slot</label>
                <select
                  value={scheduledSlot}
                  onChange={(e) => setScheduledSlot(e.target.value)}
                  className="w-full px-4 py-3 rounded-full bg-[var(--bg-raised)] text-[var(--text)] text-xs sm:text-sm border border-[var(--border)] outline-none"
                >
                  <option value="07:30 - 08:30 AM">07:30 - 08:30 AM (Fasting window)</option>
                  <option value="08:30 - 09:30 AM">08:30 - 09:30 AM</option>
                  <option value="09:30 - 10:30 AM">09:30 - 10:30 AM</option>
                  <option value="11:00 - 12:00 PM">11:00 - 12:00 PM</option>
                </select>
              </div>
            </div>

            {collectionType === 'home_collection' && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--text)]">Home collection street address *</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Street address, estate, landmarks"
                  required
                  className="w-full px-4 py-3 rounded-full bg-[var(--bg-raised)] text-[var(--text)] text-xs sm:text-sm border border-[var(--border)] outline-none"
                />
              </div>
            )}

            <div className="space-y-2 pt-1">
              <label className="text-xs font-semibold text-[var(--text)]">Payment method</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setPaymentOption('paystack')}
                  className={`p-3.5 rounded-2xl border text-left text-xs cursor-pointer ${
                    paymentOption === 'paystack'
                      ? 'bg-[var(--bg-raised)] border-[var(--accent)]'
                      : 'glass border-[var(--border)] text-[var(--text-muted)]'
                  }`}
                >
                  <div className="font-bold text-[var(--text)]">Paystack (Online)</div>
                  <div className="text-[11px] text-[var(--text-muted)]">Cards, bank transfer, USSD</div>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentOption('pay_at_lab')}
                  className={`p-3.5 rounded-2xl border text-left text-xs cursor-pointer ${
                    paymentOption === 'pay_at_lab'
                      ? 'bg-[var(--bg-raised)] border-[var(--accent)]'
                      : 'glass border-[var(--border)] text-[var(--text-muted)]'
                  }`}
                >
                  <div className="font-bold text-[var(--text)]">Pay at reception</div>
                  <div className="text-[11px] text-[var(--text-muted)]">Cash or POS upon arrival</div>
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || selectedTestCodes.length === 0}
              className="w-full btn-primary-pill py-3.5 text-xs sm:text-sm font-bold text-white cursor-pointer disabled:opacity-50"
            >
              {submitting
                ? 'Creating reservation...'
                : authUser
                  ? 'Confirm booking & proceed →'
                  : 'Sign in to complete booking →'}
            </button>
          </div>
        </form>

        {/* Right Summary Card */}
        <div className="lg:col-span-5">
          <div className="rounded-[28px] glass p-6 sm:p-8 space-y-5 shadow-xl border border-[var(--border)]">
            <div className="space-y-1">
              <span className="eyebrow-label text-[var(--accent)]">Authoritative Summary</span>
              <h2 className="text-xl font-bold text-[var(--text)]">Price breakdown</h2>
            </div>

            <div className="p-4 sm:p-5 rounded-[20px] bg-[var(--bg-raised)] border border-[var(--border)] space-y-2.5 font-mono text-xs">
              {selectedTestObjects.map((t) => (
                <div key={t.id} className="flex justify-between gap-2">
                  <span className="text-[var(--text-muted)]">{t.name}</span>
                  <span className="font-bold text-[var(--text)]">₦{(t.priceKobo / 100).toLocaleString()}</span>
                </div>
              ))}
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Home phlebotomy visit</span>
                <span className="font-bold text-[var(--text)]">
                  {collectionType === 'home_collection' ? `₦${(homeFeeKobo / 100).toLocaleString()}` : '₦0 (Walk-in)'}
                </span>
              </div>
              <div className="pt-3 border-t border-[var(--border)] flex justify-between items-baseline font-sans">
                <span className="text-sm font-bold text-[var(--text)]">Total due</span>
                <span className="text-3xl font-serif italic text-[var(--text)]">
                  ₦{(totalKobo / 100).toLocaleString()}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function BookingPage() {
  return (
    <Suspense fallback={<div className="max-w-[1200px] mx-auto px-4 pt-36 text-xs text-[var(--text-muted)]">Loading booking engine...</div>}>
      <BookingPageContent />
    </Suspense>
  );
}
