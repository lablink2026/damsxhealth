'use client';

import React, { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';

function MockCheckoutContent() {
  const router = useRouter();
  const params = useSearchParams();
  const reference = params.get('reference') || '';
  const amountKobo = Number(params.get('amount') || 0);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleConfirmSandboxPayment = async () => {
    setProcessing(true);
    setError(null);
    try {
      const res = await fetch('/api/payments/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reference })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Payment verification failed');
      }
      router.push(`/book?confirmed_ref=${encodeURIComponent(data.bookingReference || reference)}`);
    } catch (err: any) {
      setError(err.message);
      setProcessing(false);
    }
  };

  return (
    <div className="min-h-screen pt-32 pb-24 px-4 flex items-center justify-center">
      <div className="w-full max-w-md rounded-[28px] glass p-6 sm:p-8 border border-[var(--border)] shadow-2xl space-y-5">
        <div className="space-y-1 text-center">
          <span className="data-tag text-[10px] px-3 py-1 rounded-full bg-amber-500/15 text-[var(--attention)] border border-[var(--attention)]/30 inline-block">
            Sandbox Test Gateway
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-[var(--text)] pt-2">
            Simulated Paystack Checkout
          </h1>
          <p className="text-xs text-[var(--text-muted)]">
            Live Paystack keys are not configured in this environment. Use this sandbox view to complete test verification.
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-[var(--bg-raised)] border border-[var(--border)] space-y-2 text-xs font-mono">
          <div className="flex justify-between">
            <span className="text-[var(--text-muted)]">Payment ref:</span>
            <span className="font-bold text-[var(--text)]">{reference || 'N/A'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--text-muted)]">Amount:</span>
            <span className="font-bold text-[var(--accent)]">
              ₦{(amountKobo / 100).toLocaleString()}
            </span>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-[var(--critical)] text-[var(--critical)] text-xs">
            {error}
          </div>
        )}

        <div className="space-y-2.5">
          <button
            onClick={handleConfirmSandboxPayment}
            disabled={processing || !reference}
            className="w-full btn-primary-pill py-3 text-xs sm:text-sm font-bold text-white disabled:opacity-50 cursor-pointer"
          >
            {processing ? 'Confirming payment...' : 'Complete Sandbox Payment →'}
          </button>
          <Link
            href="/book"
            className="w-full btn-secondary-pill py-2.5 text-xs font-semibold block text-center"
          >
            Cancel and return to booking
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function MockPaystackCheckoutPage() {
  return (
    <Suspense fallback={<div className="min-h-screen pt-32 text-center text-xs text-[var(--text-muted)]">Loading checkout...</div>}>
      <MockCheckoutContent />
    </Suspense>
  );
}
