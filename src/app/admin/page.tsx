'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AccentHeading } from '../../shared/components/AccentHeading';

type AdminTab = 'analytics' | 'onboarding' | 'subscriptions' | 'transactions' | 'categories' | 'support' | 'markets';

function ngn(kobo: number) {
  return `₦${((kobo || 0) / 100).toLocaleString()}`;
}

export default function PlatformAdminPage() {
  const router = useRouter();
  const [authUser, setAuthUser] = useState<any>(null);
  const [tab, setTab] = useState<AdminTab>('analytics');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [overview, setOverview] = useState<any>(null);
  const [labs, setLabs] = useState<any[]>([]);
  const [subsData, setSubsData] = useState<any>(null);
  const [categories, setCategories] = useState<any[]>([]);
  const [tickets, setTickets] = useState<any[]>([]);
  const [markets, setMarkets] = useState<any[]>([]);

  // Modal / Form states
  const [selectedLabForDocs, setSelectedLabForDocs] = useState<any>(null);
  const [showOnboardModal, setShowOnboardModal] = useState(false);
  const [onboardForm, setOnboardForm] = useState({
    facilityName: '',
    mlscnNumber: '',
    cacNumber: '',
    directorName: '',
    email: '',
    phone: '',
    state: 'Lagos',
    lga: 'Eti-Osa',
    address: '',
    initialStatus: 'verified',
    planCode: 'starter',
    ownerPassword: ''
  });

  const [defaultCommPct, setDefaultCommPct] = useState('5.0');
  const [editingPlan, setEditingPlan] = useState<any>(null);
  const [assigningSub, setAssigningSub] = useState<any>(null);

  const [catForm, setCatForm] = useState({ code: '', name: '', description: '', displayOrder: '10' });
  const [editingTicket, setEditingTicket] = useState<any>(null);

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const meRes = await fetch('/api/auth/me', { cache: 'no-store' });
      if (!meRes.ok) {
        router.push('/login?next=/admin');
        return;
      }
      const meData = await meRes.json();
      if (meData.user?.role !== 'platform_admin') {
        setAuthUser(meData.user);
        setError('Access denied: Platform Administrator role required.');
        setLoading(false);
        return;
      }
      setAuthUser(meData.user);

      const [ovRes, labsRes, subRes, catRes, supRes, mktRes] = await Promise.all([
        fetch('/api/admin/overview', { cache: 'no-store' }),
        fetch('/api/admin/labs', { cache: 'no-store' }),
        fetch('/api/admin/subscriptions', { cache: 'no-store' }),
        fetch('/api/admin/categories', { cache: 'no-store' }),
        fetch('/api/admin/support', { cache: 'no-store' }),
        fetch('/api/admin/markets', { cache: 'no-store' })
      ]);

      const [ovBody, labsBody, subBody, catBody, supBody, mktBody] = await Promise.all([
        ovRes.json(),
        labsRes.json(),
        subRes.json(),
        catRes.json(),
        supRes.json(),
        mktRes.json()
      ]);

      if (!ovRes.ok) throw new Error(ovBody.error || 'Failed to load platform analytics');
      if (!labsRes.ok) throw new Error(labsBody.error || 'Failed to load laboratories');

      setOverview(ovBody);
      setLabs(labsBody.labs || []);
      setSubsData(subBody);
      setCategories(catBody.categories || []);
      setTickets(supBody.tickets || []);
      setMarkets(mktBody.markets || []);

      const bps = subBody?.settings?.default_commission_bps?.bps ?? ovBody?.analytics?.defaultCommissionBps ?? 500;
      setDefaultCommPct((bps / 100).toFixed(2));
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const updateLabStatus = async (labId: string, status: 'verified' | 'suspended' | 'pending') => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/labs', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ labId, status })
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Status update failed');
      setFeedback(`Updated facility status to ${status}.`);
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const reviewKycDoc = async (documentId: string, reviewStatus: 'verified' | 'rejected') => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/labs', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'review_document',
          documentId,
          reviewStatus,
          reviewNotes: reviewStatus === 'verified' ? 'MLSCN / CAC certificate validated by platform compliance' : 'Document unclear or invalid — please re-upload'
        })
      });
      if (!res.ok) throw new Error('Failed to update document status');
      setFeedback(`KYC document marked ${reviewStatus}.`);
      await loadAll();
      setSelectedLabForDocs(null);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleOnboardSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/labs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...onboardForm,
          ownerPassword: onboardForm.ownerPassword || undefined
        })
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Onboarding failed');
      setFeedback(`Onboarded ${body.lab.name} (${body.lab.slug}).`);
      setShowOnboardModal(false);
      setOnboardForm({
        facilityName: '',
        mlscnNumber: '',
        cacNumber: '',
        directorName: '',
        email: '',
        phone: '',
        state: 'Lagos',
        lga: 'Eti-Osa',
        address: '',
        initialStatus: 'verified',
        planCode: 'starter',
        ownerPassword: ''
      });
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDefaultComm = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const bps = Math.round(Number(defaultCommPct || 0) * 100);
      const res = await fetch('/api/admin/subscriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'update_default_commission', bps })
      });
      if (!res.ok) throw new Error('Commission update failed');
      setFeedback(`Global default commission updated to ${(bps / 100).toFixed(2)}%.`);
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlan) return;
    setBusy(true);
    try {
      const res = await fetch('/api/admin/subscriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'upsert_plan',
          code: editingPlan.code,
          name: editingPlan.name,
          description: editingPlan.description || '',
          monthlyPriceKobo: Math.round(Number(editingPlan.monthlyNgn || 0) * 100),
          annualPriceKobo: Math.round(Number(editingPlan.annualNgn || 0) * 100),
          commissionBps: Math.round(Number(editingPlan.commissionPct || 0) * 100),
          entitlements: {
            maxStaff: Number(editingPlan.maxStaff || 5),
            maxDepartments: Number(editingPlan.maxDepartments || 4),
            maxMonthlyBookings: Number(editingPlan.maxMonthlyBookings || 100),
            customCatalog: Boolean(editingPlan.customCatalog),
            inventoryModule: Boolean(editingPlan.inventoryModule),
            aiCopilot: Boolean(editingPlan.aiCopilot),
            predictiveAnalytics: Boolean(editingPlan.predictiveAnalytics),
            automatedAlerts: Boolean(editingPlan.automatedAlerts),
            apiAccess: Boolean(editingPlan.apiAccess),
            multiBranch: Boolean(editingPlan.multiBranch)
          },
          isActive: Boolean(editingPlan.isActive)
        })
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to save plan');
      setFeedback(`Updated subscription plan ${editingPlan.name}.`);
      setEditingPlan(null);
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleAssignTenantSub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assigningSub) return;
    setBusy(true);
    try {
      const customBps = assigningSub.customCommPct !== '' ? Math.round(Number(assigningSub.customCommPct) * 100) : null;
      const res = await fetch('/api/admin/subscriptions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          labId: assigningSub.labId,
          planId: assigningSub.planId,
          status: assigningSub.status,
          billingCycle: assigningSub.billingCycle,
          customCommissionBps: customBps,
          notes: assigningSub.notes || undefined
        })
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Assignment failed');
      setFeedback(`Updated subscription for ${assigningSub.labName}.`);
      setAssigningSub(null);
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch('/api/admin/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: catForm.code,
          name: catForm.name,
          description: catForm.description || undefined,
          displayOrder: Number(catForm.displayOrder || 10)
        })
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to create category');
      setFeedback(`Created platform category ${catForm.name}.`);
      setCatForm({ code: '', name: '', description: '', displayOrder: '10' });
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleCategory = async (categoryId: string, isActive: boolean) => {
    const res = await fetch('/api/admin/categories', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ categoryId, isActive: !isActive })
    });
    if (res.ok) loadAll();
  };

  const handleUpdateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTicket) return;
    setBusy(true);
    try {
      const res = await fetch('/api/admin/support', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ticketId: editingTicket.id,
          status: editingTicket.status,
          priority: editingTicket.priority,
          resolutionNotes: editingTicket.resolutionNotes || undefined
        })
      });
      if (!res.ok) throw new Error('Ticket update failed');
      setFeedback(`Updated support ticket ${editingTicket.ticketReference}.`);
      setEditingTicket(null);
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-[1280px] mx-auto px-4 pt-36 pb-24 text-xs font-mono text-[var(--text-muted)]">
        Loading Super Administrator Command Center...
      </div>
    );
  }

  if (error && !authUser) {
    return (
      <div className="max-w-lg mx-auto px-4 pt-36 pb-24 text-center space-y-4">
        <div className="p-6 rounded-3xl glass border border-[var(--critical)]/40 space-y-3">
          <h1 className="text-xl font-bold text-[var(--text)]">Restricted Console</h1>
          <p className="text-xs text-[var(--critical)]">{error}</p>
          <Link href="/" className="btn-secondary-pill px-5 py-2 text-xs font-semibold inline-block">
            Return Home
          </Link>
        </div>
      </div>
    );
  }

  if (authUser?.role !== 'platform_admin') {
    return (
      <div className="max-w-lg mx-auto px-4 pt-36 pb-24 text-center space-y-4">
        <div className="p-6 rounded-3xl glass border border-[var(--critical)]/40 space-y-3">
          <h1 className="text-xl font-bold text-[var(--text)]">Restricted Console</h1>
          <p className="text-xs text-[var(--critical)]">{error || 'Platform Administrator role required.'}</p>
          <Link href="/" className="btn-secondary-pill px-5 py-2 text-xs font-semibold inline-block">
            Return Home
          </Link>
        </div>
      </div>
    );
  }

  const analytics = overview?.analytics;
  const health = overview?.systemHealth;

  return (
    <div className="max-w-[1320px] mx-auto px-3 sm:px-6 pt-28 sm:pt-36 pb-24 space-y-6">
      {/* Header */}
      <div className="rounded-[28px] glass p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-4 border border-[var(--border)] shadow-lg">
        <div className="space-y-1">
          <span className="data-tag text-[9px] px-2.5 py-0.5 rounded-full bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/30 font-sans">
            DamsX Platform Governance
          </span>
          <AccentHeading plainText="Super Administrator" accentText="Command Center." size="card" tag="h1" />
          <p className="text-xs text-[var(--text-muted)] font-mono">
            Tenant onboarding, KYC compliance, configurable plans, platform commissions, telemetry &amp; system health
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button onClick={() => setShowOnboardModal(true)} className="btn-primary-pill px-4 py-2 text-xs font-bold text-white">
            + Onboard Laboratory
          </button>
          <div className="text-xs text-[var(--text-muted)] rounded-full glass px-4 py-2 border border-[var(--border)] font-mono">
            <strong className="text-[var(--text)]">{authUser?.fullName}</strong> ({authUser?.email})
          </div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'analytics', label: 'Analytics & System Health' },
          { id: 'onboarding', label: `Onboarding & KYC (${labs.length})` },
          { id: 'subscriptions', label: 'Subscriptions & Commissions' },
          { id: 'transactions', label: 'Bookings & Transactions' },
          { id: 'categories', label: `Test Categories (${categories.length})` },
          { id: 'support', label: `Support Requests (${analytics?.openSupportTickets ?? tickets.length} open)` },
          { id: 'markets', label: `Markets (${markets.filter((m) => m.isSupported).length} active)` }
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id as AdminTab)}
            className={`px-4 py-2 rounded-full text-xs font-bold border transition ${
              tab === t.id
                ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                : 'bg-[var(--bg-raised)] text-[var(--text-muted)] border-[var(--border)] hover:text-[var(--text)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-red-500/10 border border-[var(--critical)] text-[var(--critical)] text-xs">
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-4 rounded-2xl bg-[var(--accent)]/10 border border-[var(--accent)]/30 text-[var(--accent)] text-xs font-semibold">
          {feedback}
        </div>
      )}

      {/* TAB 1: Analytics & System Health */}
      {tab === 'analytics' && analytics && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl glass p-5 border border-[var(--border)] space-y-1">
              <span className="eyebrow-label text-[10px] text-[var(--text-muted)]">Participating Facilities</span>
              <div className="text-2xl font-serif italic text-[var(--text)]">{analytics.verifiedLabs} verified</div>
              <div className="text-[11px] font-mono text-[var(--attention)]">
                {analytics.pendingLabs} pending · {analytics.suspendedLabs} suspended
              </div>
            </div>

            <div className="rounded-2xl glass p-5 border border-[var(--border)] space-y-1">
              <span className="eyebrow-label text-[10px] text-[var(--text-muted)]">Platform Bookings &amp; Patients</span>
              <div className="text-2xl font-serif italic text-[var(--accent)]">{analytics.totalBookings} bookings</div>
              <div className="text-[11px] font-mono text-[var(--text-muted)]">
                {analytics.totalPatients} patients · {analytics.releasedResults} signed reports
              </div>
            </div>

            <div className="rounded-2xl glass p-5 border border-[var(--border)] space-y-1">
              <span className="eyebrow-label text-[10px] text-[var(--text-muted)]">Platform GMV &amp; Commissions</span>
              <div className="text-2xl font-serif italic text-[var(--text)]">{ngn(analytics.grossGmvKobo)}</div>
              <div className="text-[11px] font-mono text-[var(--accent)]">
                Est. commission: {ngn(analytics.estimatedCommissionKobo)} (def {(analytics.defaultCommissionBps / 100).toFixed(2)}%)
              </div>
            </div>

            <div className="rounded-2xl glass p-5 border border-[var(--border)] space-y-1">
              <span className="eyebrow-label text-[10px] text-[var(--text-muted)]">System Health</span>
              <div className="text-2xl font-serif italic text-emerald-600 capitalize">{health?.status || 'operational'}</div>
              <div className="text-[11px] font-mono text-[var(--text-muted)]">
                DB latency: {health?.dbLatencyMs ?? 0}ms · {health?.dbEngine}
              </div>
            </div>
          </div>

          {/* Real System Health Diagnostics */}
          {health && (
            <div className="rounded-3xl glass p-6 border border-[var(--border)] space-y-4">
              <h2 className="text-base font-bold text-[var(--text)]">Live Infrastructure &amp; Integration Probes</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs font-mono">
                <div className="p-3.5 rounded-2xl bg-[var(--bg-raised)] border border-[var(--border)]">
                  <div className="text-[10px] text-[var(--text-muted)]">Database Engine &amp; Migrations</div>
                  <div className="font-bold text-[var(--text)] mt-0.5">
                    {health.dbEngine} ({health.dbLatencyMs} ms) · {health.migrationsApplied} migrations
                  </div>
                </div>
                <div className="p-3.5 rounded-2xl bg-[var(--bg-raised)] border border-[var(--border)]">
                  <div className="text-[10px] text-[var(--text-muted)]">Cryptography &amp; Active Sessions</div>
                  <div className="font-bold text-[var(--text)] mt-0.5">
                    {health.activeSigningKeys} Ed25519 keys · {health.activeSessions} sessions
                  </div>
                </div>
                <div className="p-3.5 rounded-2xl bg-[var(--bg-raised)] border border-[var(--border)]">
                  <div className="text-[10px] text-[var(--text-muted)]">Providers (Storage / Pay / AI)</div>
                  <div className="font-bold text-[var(--accent)] mt-0.5">
                    {health.storageProvider} · {health.paymentProvider}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Tenant Activity Leaderboard */}
          <div className="rounded-3xl glass p-6 border border-[var(--border)] overflow-x-auto space-y-3">
            <h2 className="text-base font-bold text-[var(--text)]">Tenant Activity &amp; Revenue Contribution</h2>
            <table className="w-full text-left text-xs border-collapse min-w-[780px]">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--text-muted)] font-mono text-[11px] uppercase">
                  <th className="py-3 px-3">Facility</th>
                  <th className="py-3 px-3">Plan / Comm</th>
                  <th className="py-3 px-3">Bookings</th>
                  <th className="py-3 px-3">Samples / Reports</th>
                  <th className="py-3 px-3">Gross GMV</th>
                  <th className="py-3 px-3">Est. Commission</th>
                  <th className="py-3 px-3 text-right">Console</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {(overview?.tenantActivity || []).map((t: any) => (
                  <tr key={t.labId} className="hover:bg-[var(--surface)]/40">
                    <td className="py-3 px-3">
                      <div className="font-bold text-[var(--text)]">{t.name}</div>
                      <div className="text-[10px] font-mono text-[var(--text-muted)] capitalize">{t.status}</div>
                    </td>
                    <td className="py-3 px-3 font-mono">
                      <span className="uppercase font-bold text-[var(--accent)]">{t.planCode}</span> · {(t.effectiveBps / 100).toFixed(2)}%
                    </td>
                    <td className="py-3 px-3 font-mono">{t.bookingsCount}</td>
                    <td className="py-3 px-3 font-mono">
                      {t.samplesCount} / {t.releasedResults}
                    </td>
                    <td className="py-3 px-3 font-mono font-bold">{ngn(t.gmvKobo)}</td>
                    <td className="py-3 px-3 font-mono text-[var(--accent)]">{ngn(t.estimatedCommissionKobo)}</td>
                    <td className="py-3 px-3 text-right">
                      <Link href={`/lab/${t.slug}/overview`} className="text-xs font-semibold text-[var(--accent)] hover:underline">
                        Inspect LabOS →
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: Onboarding & KYC Verification */}
      {tab === 'onboarding' && (
        <div className="rounded-3xl glass p-6 sm:p-8 border border-[var(--border)] space-y-5 overflow-x-auto">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-[var(--text)]">Laboratory Onboarding &amp; KYC Verification Queue</h2>
            <button onClick={() => setShowOnboardModal(true)} className="btn-primary-pill px-4 py-2 text-xs font-bold text-white">
              + Direct Onboard Lab
            </button>
          </div>

          <table className="w-full text-left text-xs border-collapse min-w-[820px]">
            <thead>
              <tr className="border-b border-[var(--border)] text-[var(--text-muted)] font-mono text-[11px] uppercase">
                <th className="py-3 px-3">Facility &amp; Contact</th>
                <th className="py-3 px-3">MLSCN / CAC</th>
                <th className="py-3 px-3">KYC Docs</th>
                <th className="py-3 px-3">Plan</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3 text-right">Governance Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {labs.map((lab) => (
                <tr key={lab.id} className="hover:bg-[var(--surface)]/40">
                  <td className="py-3.5 px-3">
                    <div className="font-bold text-[var(--text)]">
                      {lab.name}{' '}
                      {lab.isSeedDemo && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/15 text-[var(--attention)] font-normal">
                          Demo
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">{lab.address}</div>
                    <div className="text-[10px] font-mono text-[var(--text-muted)]">
                      {lab.email} · {lab.phone}
                    </div>
                  </td>
                  <td className="py-3.5 px-3 font-mono text-[11px]">
                    <div className="text-[var(--accent)] font-bold">{lab.mlscnNumber}</div>
                    <div className="text-[var(--text-muted)]">{lab.cacNumber || 'CAC pending'}</div>
                  </td>
                  <td className="py-3.5 px-3 font-mono">
                    <button
                      onClick={() => setSelectedLabForDocs(lab)}
                      className="btn-secondary-pill px-3 py-1 text-[11px] font-semibold"
                    >
                      {lab.documents?.length || 0} docs
                    </button>
                  </td>
                  <td className="py-3.5 px-3 font-mono text-[11px] uppercase">{lab.subscription?.planCode}</td>
                  <td className="py-3.5 px-3">
                    <span
                      className={`data-tag text-[9px] px-2.5 py-0.5 rounded-full border capitalize ${
                        lab.status === 'verified'
                          ? 'bg-[var(--accent)]/15 text-[var(--accent)] border-[var(--accent)]/30'
                          : lab.status === 'suspended'
                            ? 'bg-red-500/15 text-[var(--critical)] border-[var(--critical)]/30'
                            : 'bg-amber-500/15 text-[var(--attention)] border-[var(--attention)]/30'
                      }`}
                    >
                      {lab.status}
                    </span>
                  </td>
                  <td className="py-3.5 px-3 text-right space-x-2 whitespace-nowrap">
                    {lab.status !== 'verified' && (
                      <button
                        disabled={busy}
                        onClick={() => updateLabStatus(lab.id, 'verified')}
                        className="btn-primary-pill px-3.5 py-1.5 text-[11px] font-bold text-white"
                      >
                        Approve &amp; Verify
                      </button>
                    )}
                    {lab.status === 'verified' && (
                      <button
                        disabled={busy}
                        onClick={() => updateLabStatus(lab.id, 'suspended')}
                        className="btn-secondary-pill px-3.5 py-1.5 text-[11px] text-[var(--critical)] font-semibold"
                      >
                        Suspend
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 3: Configurable Subscriptions & Commissions */}
      {tab === 'subscriptions' && subsData && (
        <div className="space-y-6">
          {/* Global Commission Control */}
          <form onSubmit={handleSaveDefaultComm} className="rounded-3xl glass p-6 border border-[var(--border)] flex flex-wrap items-center justify-between gap-4 text-xs">
            <div>
              <h2 className="text-base font-bold text-[var(--text)]">Global Commission Fallback Rate</h2>
              <p className="text-[var(--text-muted)]">Applied when a tenant lacks a plan-specific or custom commission override.</p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                step="0.1"
                min="0"
                max="50"
                value={defaultCommPct}
                onChange={(e) => setDefaultCommPct(e.target.value)}
                className="w-24 px-3 py-2 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] font-mono font-bold text-[var(--text)]"
              />
              <span className="font-mono text-[var(--text-muted)]">%</span>
              <button type="submit" disabled={busy} className="btn-primary-pill px-4 py-2 font-bold text-white">
                Save Rate
              </button>
            </div>
          </form>

          {/* Configurable Plan Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {(subsData.plans || []).map((p: any) => (
              <div key={p.id} className="rounded-3xl glass p-5 border border-[var(--border)] flex flex-col justify-between space-y-4 text-xs">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-mono uppercase text-[10px] font-bold text-[var(--accent)]">{p.code}</span>
                    <span className="font-mono text-[11px] font-bold text-[var(--gold)]">
                      {(p.commissionBps / 100).toFixed(2)}% comm
                    </span>
                  </div>
                  <h3 className="text-base font-extrabold text-[var(--text)]">{p.name}</h3>
                  <div className="text-xl font-serif italic text-[var(--text)]">
                    {p.monthlyPriceKobo === 0 ? 'Free / Trial' : `${ngn(p.monthlyPriceKobo)}/mo`}
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">{p.description}</p>
                  <div className="pt-2 space-y-1 font-mono text-[11px] text-[var(--text-muted)]">
                    <div>Max Staff: {p.entitlements?.maxStaff}</div>
                    <div>Max Depts: {p.entitlements?.maxDepartments}</div>
                    <div>Max Bookings/mo: {p.entitlements?.maxMonthlyBookings}</div>
                    <div>AI Copilot: {p.entitlements?.aiCopilot ? 'Enabled' : 'Disabled'}</div>
                    <div>Predictive Analytics: {p.entitlements?.predictiveAnalytics ? 'Enabled' : 'Disabled'}</div>
                  </div>
                </div>
                <button
                  onClick={() =>
                    setEditingPlan({
                      ...p,
                      monthlyNgn: String(p.monthlyPriceKobo / 100),
                      annualNgn: String(p.annualPriceKobo / 100),
                      commissionPct: String((p.commissionBps / 100).toFixed(2)),
                      ...p.entitlements
                    })
                  }
                  className="btn-secondary-pill w-full py-2 text-xs font-semibold"
                >
                  Configure Entitlements
                </button>
              </div>
            ))}
          </div>

          {/* Per-Tenant Subscription Assignment */}
          <div className="rounded-3xl glass p-6 border border-[var(--border)] overflow-x-auto space-y-3">
            <h2 className="text-base font-bold text-[var(--text)]">Tenant Plan &amp; Commission Overrides</h2>
            <table className="w-full text-left text-xs border-collapse min-w-[740px]">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--text-muted)] font-mono text-[11px] uppercase">
                  <th className="py-3 px-3">Laboratory</th>
                  <th className="py-3 px-3">Plan</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3">Effective Comm %</th>
                  <th className="py-3 px-3 text-right">Manage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {(subsData.tenantSubscriptions || []).map((s: any) => (
                  <tr key={s.labId}>
                    <td className="py-3 px-3 font-bold text-[var(--text)]">{s.labName}</td>
                    <td className="py-3 px-3 font-mono uppercase text-[var(--accent)] font-bold">{s.planName}</td>
                    <td className="py-3 px-3 font-mono capitalize">{s.status}</td>
                    <td className="py-3 px-3 font-mono">
                      {(s.effectiveCommissionBps / 100).toFixed(2)}%
                      {s.customCommissionBps !== null && (
                        <span className="ml-1.5 text-[10px] text-[var(--gold)]">(Custom Override)</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right">
                      <button
                        onClick={() =>
                          setAssigningSub({
                            ...s,
                            planId: s.planId || subsData.plans?.[0]?.id || '',
                            customCommPct: s.customCommissionBps !== null ? String((s.customCommissionBps / 100).toFixed(2)) : ''
                          })
                        }
                        className="btn-secondary-pill px-3.5 py-1.5 text-[11px] font-semibold"
                      >
                        Change Plan / Comm
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: Platform Bookings & Transactions Monitor */}
      {tab === 'transactions' && overview && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="min-w-0 rounded-3xl glass p-5 sm:p-6 border border-[var(--border)] overflow-x-auto space-y-3">
            <h2 className="text-base font-bold text-[var(--text)]">Recent Cross-Tenant Bookings</h2>
            <table className="w-full text-left text-xs border-collapse min-w-[460px]">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--text-muted)] font-mono text-[10px] uppercase">
                  <th className="py-2.5 px-2">Ref &amp; Lab</th>
                  <th className="py-2.5 px-2">Patient</th>
                  <th className="py-2.5 px-2">Stage</th>
                  <th className="py-2.5 px-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {(overview.recentBookings || []).map((b: any) => (
                  <tr key={b.id}>
                    <td className="py-2.5 px-2">
                      <div className="font-mono font-bold text-[var(--accent)]">{b.reference}</div>
                      <div className="text-[10px] text-[var(--text-muted)]">{b.labName}</div>
                    </td>
                    <td className="py-2.5 px-2">{b.patientName}</td>
                    <td className="py-2.5 px-2 font-mono text-[10px]">{b.status}</td>
                    <td className="py-2.5 px-2 font-mono font-bold text-right">{ngn(b.totalKobo)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="min-w-0 rounded-3xl glass p-5 sm:p-6 border border-[var(--border)] overflow-x-auto space-y-3">
            <h2 className="text-base font-bold text-[var(--text)]">Recent Payment Settlements &amp; Commissions</h2>
            <table className="w-full text-left text-xs border-collapse min-w-[480px]">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--text-muted)] font-mono text-[10px] uppercase">
                  <th className="py-2.5 px-2">Reference &amp; Lab</th>
                  <th className="py-2.5 px-2">Channel / Status</th>
                  <th className="py-2.5 px-2 text-right">Amount</th>
                  <th className="py-2.5 px-2 text-right">Comm</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {(overview.recentTransactions || []).map((t: any) => (
                  <tr key={t.id}>
                    <td className="py-2.5 px-2">
                      <div className="font-mono font-bold text-[var(--text)]">{t.transactionReference}</div>
                      <div className="text-[10px] text-[var(--text-muted)]">{t.labName}</div>
                    </td>
                    <td className="py-2.5 px-2 font-mono text-[10px] uppercase">
                      {t.provider} · {t.status}
                    </td>
                    <td className="py-2.5 px-2 font-mono font-bold text-right">{ngn(t.amountKobo)}</td>
                    <td className="py-2.5 px-2 font-mono text-[var(--accent)] text-right">{ngn(t.commissionKobo)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: Platform-Wide Test Categories */}
      {tab === 'categories' && (
        <div className="rounded-3xl glass p-6 sm:p-8 border border-[var(--border)] space-y-5">
          <h2 className="text-base font-bold text-[var(--text)]">Platform Diagnostic Categories</h2>
          <form onSubmit={handleCreateCategory} className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
            <input
              required
              placeholder="Code (e.g. IMM)"
              value={catForm.code}
              onChange={(e) => setCatForm({ ...catForm, code: e.target.value })}
              className="px-3 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] font-mono uppercase text-[var(--text)]"
            />
            <input
              required
              placeholder="Category Name"
              value={catForm.name}
              onChange={(e) => setCatForm({ ...catForm, name: e.target.value })}
              className="px-3 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
            />
            <input
              placeholder="Description"
              value={catForm.description}
              onChange={(e) => setCatForm({ ...catForm, description: e.target.value })}
              className="px-3 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-[var(--text)]"
            />
            <button type="submit" disabled={busy} className="btn-primary-pill px-4 py-2.5 font-bold text-white">
              + Add Category
            </button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {categories.map((c) => (
              <div key={c.id} className="p-4 rounded-2xl bg-[var(--bg-raised)] border border-[var(--border)] flex justify-between gap-2 text-xs">
                <div>
                  <div className="font-mono font-bold text-[var(--accent)]">{c.code}</div>
                  <div className="font-bold text-[var(--text)]">{c.name}</div>
                  {c.description && <p className="text-[11px] text-[var(--text-muted)] mt-0.5">{c.description}</p>}
                </div>
                <button
                  onClick={() => handleToggleCategory(c.id, c.isActive)}
                  className={`h-fit px-2.5 py-1 rounded-full text-[10px] font-semibold ${
                    c.isActive ? 'bg-[var(--accent)]/15 text-[var(--accent)]' : 'bg-red-500/15 text-[var(--critical)]'
                  }`}
                >
                  {c.isActive ? 'Active' : 'Inactive'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 6: Support Requests */}
      {tab === 'support' && (
        <div className="rounded-3xl glass p-6 sm:p-8 border border-[var(--border)] space-y-4">
          <h2 className="text-base font-bold text-[var(--text)]">Support Requests &amp; Escalations</h2>
          {tickets.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-8 text-center">No support requests logged.</p>
          ) : (
            <div className="space-y-3">
              {tickets.map((t) => (
                <div key={t.id} className="p-4 rounded-2xl bg-[var(--bg-raised)] border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-[var(--accent)]">{t.ticketReference}</span>
                      <span className="font-bold text-sm text-[var(--text)]">{t.subject}</span>
                      <span className="px-2 py-0.5 rounded-full bg-[var(--surface)] border border-[var(--border)] font-mono text-[10px] uppercase">
                        {t.priority} · {t.status}
                      </span>
                    </div>
                    <p className="text-[var(--text-muted)]">{t.description}</p>
                    {t.resolutionNotes && (
                      <p className="text-[11px] text-emerald-600 font-mono">Resolution: {t.resolutionNotes}</p>
                    )}
                  </div>
                  <button
                    onClick={() => setEditingTicket({ ...t })}
                    className="btn-secondary-pill px-4 py-1.5 text-xs font-semibold whitespace-nowrap"
                  >
                    Manage Ticket
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* KYC Documents Inspection Modal */}
      {selectedLabForDocs && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-xl rounded-3xl glass bg-[var(--bg-raised)] p-6 border border-[var(--border)] space-y-4 shadow-2xl text-xs">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-[var(--text)]">KYC Documents — {selectedLabForDocs.name}</h3>
                <p className="font-mono text-[11px] text-[var(--text-muted)]">MLSCN: {selectedLabForDocs.mlscnNumber}</p>
              </div>
              <button onClick={() => setSelectedLabForDocs(null)} className="btn-secondary-pill px-3 py-1">
                Close
              </button>
            </div>
            {(selectedLabForDocs.documents || []).length === 0 ? (
              <p className="text-[var(--text-muted)] py-6 text-center">No compliance files uploaded by this facility yet.</p>
            ) : (
              <div className="space-y-2.5">
                {selectedLabForDocs.documents.map((doc: any) => (
                  <div key={doc.id} className="p-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-[var(--text)]">{doc.fileName}</div>
                      <div className="text-[10px] font-mono text-[var(--text-muted)]">
                        {doc.documentType} · {Math.round(doc.sizeBytes / 1024)} KB · Status: {doc.reviewStatus}
                      </div>
                    </div>
                    <div className="flex gap-1.5">
                      <a
                        href={`/api/admin/labs/${selectedLabForDocs.id}/documents/${doc.id}`}
                        className="btn-secondary-pill px-2.5 py-1 text-[11px] font-semibold"
                      >
                        Download
                      </a>
                      <button
                        onClick={() => reviewKycDoc(doc.id, 'verified')}
                        className="btn-primary-pill px-2.5 py-1 text-[11px] font-bold text-white"
                      >
                        Verify
                      </button>
                      <button
                        onClick={() => reviewKycDoc(doc.id, 'rejected')}
                        className="px-2.5 py-1 rounded-full bg-red-500/15 text-[var(--critical)] text-[11px] font-bold"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 7: Markets & International Expansion */}
      {tab === 'markets' && (
        <div className="rounded-3xl glass p-6 sm:p-8 border border-[var(--border)] space-y-5 overflow-x-auto">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-[var(--text)]">International Markets, Tax &amp; Regulatory Config</h2>
            <p className="text-xs text-[var(--text-muted)]">
              Nigeria is the active launch market. International expansion blueprints remain hidden from patient booking UIs until explicitly activated here.
            </p>
          </div>

          <table className="w-full text-left text-xs border-collapse min-w-[820px]">
            <thead>
              <tr className="border-b border-[var(--border)] text-[var(--text-muted)] font-mono text-[11px] uppercase">
                <th className="py-3 px-3">Country &amp; Currency</th>
                <th className="py-3 px-3">Timezone &amp; Format</th>
                <th className="py-3 px-3">Regulatory Body</th>
                <th className="py-3 px-3">Tax &amp; Unit System</th>
                <th className="py-3 px-3">Gateways</th>
                <th className="py-3 px-3 text-right">Market Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {markets.map((m: any) => (
                <tr key={m.countryCode} className="hover:bg-[var(--surface)]/40">
                  <td className="py-3.5 px-3">
                    <div className="font-bold text-[var(--text)]">
                      {m.countryName} ({m.countryCode})
                      {m.isDefault && (
                        <span className="ml-2 text-[9px] px-1.5 py-0.5 rounded bg-[var(--accent)]/15 text-[var(--accent)] font-mono">
                          Launch Market
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-mono text-[var(--text-muted)]">
                      {m.currencyCode} ({m.currencySymbol}) · {m.locale}
                    </div>
                  </td>
                  <td className="py-3.5 px-3 font-mono text-[11px]">
                    <div>{m.timezone}</div>
                    <div className="text-[var(--text-muted)]">{m.dateFormat}</div>
                  </td>
                  <td className="py-3.5 px-3 text-[11px]">
                    <div className="font-bold text-[var(--text)]">{m.regulatoryConfig?.bodyCode}</div>
                    <div className="text-[var(--text-muted)]">{m.regulatoryConfig?.licenseLabel}</div>
                  </td>
                  <td className="py-3.5 px-3 font-mono text-[11px]">
                    <div>
                      {m.taxConfig?.taxName} {(Number(m.taxConfig?.rateBps || 0) / 100).toFixed(1)}%
                      {m.taxConfig?.medicalExempt ? ' (Med Exempt)' : ''}
                    </div>
                    <div className="text-[var(--text-muted)]">Units: {m.defaultUnitSystem}</div>
                  </td>
                  <td className="py-3.5 px-3 font-mono text-[11px]">
                    {(m.paymentProviders || []).join(', ')}
                  </td>
                  <td className="py-3.5 px-3 text-right">
                    <button
                      disabled={busy || m.isDefault}
                      onClick={async () => {
                        setBusy(true);
                        setFeedback(null);
                        try {
                          const res = await fetch('/api/admin/markets', {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ countryCode: m.countryCode, isSupported: !m.isSupported })
                          });
                          const body = await res.json();
                          if (!res.ok) throw new Error(body.error || 'Failed to update market');
                          setFeedback(`${m.countryName} is now ${!m.isSupported ? 'ACTIVE' : 'STAGED (hidden)'}.`);
                          await loadAll();
                        } catch (err: any) {
                          setError(err.message);
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-bold border transition ${
                        m.isSupported
                          ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30'
                          : 'bg-[var(--bg-raised)] text-[var(--text-muted)] border-[var(--border)] hover:text-[var(--text)]'
                      } disabled:opacity-50`}
                    >
                      {m.isDefault ? 'Active Default' : m.isSupported ? 'Active (Pause)' : 'Staged (Activate)'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Direct Lab Onboarding Modal */}
      {showOnboardModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleOnboardSubmit}
            className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-3xl glass bg-[var(--bg-raised)] p-6 border border-[var(--border)] space-y-4 shadow-2xl text-xs"
          >
            <h3 className="text-lg font-extrabold text-[var(--text)]">Onboard Participating Laboratory</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                placeholder="Facility Name"
                value={onboardForm.facilityName}
                onChange={(e) => setOnboardForm({ ...onboardForm, facilityName: e.target.value })}
                className="px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] sm:col-span-2"
              />
              <input
                required
                placeholder="MLSCN Licence Number"
                value={onboardForm.mlscnNumber}
                onChange={(e) => setOnboardForm({ ...onboardForm, mlscnNumber: e.target.value })}
                className="px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
              />
              <input
                placeholder="CAC Number (optional)"
                value={onboardForm.cacNumber}
                onChange={(e) => setOnboardForm({ ...onboardForm, cacNumber: e.target.value })}
                className="px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
              />
              <input
                required
                placeholder="Lab Director Name"
                value={onboardForm.directorName}
                onChange={(e) => setOnboardForm({ ...onboardForm, directorName: e.target.value })}
                className="px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
              />
              <input
                required
                type="email"
                placeholder="Official Owner Email"
                value={onboardForm.email}
                onChange={(e) => setOnboardForm({ ...onboardForm, email: e.target.value })}
                className="px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
              />
              <input
                required
                placeholder="Phone"
                value={onboardForm.phone}
                onChange={(e) => setOnboardForm({ ...onboardForm, phone: e.target.value })}
                className="px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
              />
              <input
                required
                type="password"
                minLength={8}
                placeholder="Initial Owner Password (min 8)"
                value={onboardForm.ownerPassword}
                onChange={(e) => setOnboardForm({ ...onboardForm, ownerPassword: e.target.value })}
                className="px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
              />
              <input
                required
                placeholder="State"
                value={onboardForm.state}
                onChange={(e) => setOnboardForm({ ...onboardForm, state: e.target.value })}
                className="px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
              />
              <input
                required
                placeholder="LGA"
                value={onboardForm.lga}
                onChange={(e) => setOnboardForm({ ...onboardForm, lga: e.target.value })}
                className="px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
              />
              <input
                required
                placeholder="Physical Street Address"
                value={onboardForm.address}
                onChange={(e) => setOnboardForm({ ...onboardForm, address: e.target.value })}
                className="px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] sm:col-span-2"
              />
              <select
                value={onboardForm.planCode}
                onChange={(e) => setOnboardForm({ ...onboardForm, planCode: e.target.value })}
                className="px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
              >
                {(subsData?.plans || []).map((p: any) => (
                  <option key={p.code} value={p.code}>
                    {p.name}
                  </option>
                ))}
              </select>
              <select
                value={onboardForm.initialStatus}
                onChange={(e) => setOnboardForm({ ...onboardForm, initialStatus: e.target.value })}
                className="px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
              >
                <option value="verified">Approve &amp; Verify Immediately</option>
                <option value="pending">Create Pending Verification</option>
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowOnboardModal(false)} className="btn-secondary-pill px-4 py-2 font-semibold">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="btn-primary-pill px-5 py-2 font-bold text-white">
                {busy ? 'Onboarding...' : 'Create Laboratory'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Configure Plan Entitlements Modal */}
      {editingPlan && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSavePlan}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl glass bg-[var(--bg-raised)] p-5 sm:p-6 border border-[var(--border)] space-y-4 shadow-2xl text-xs"
          >
            <h3 className="text-base font-extrabold text-[var(--text)]">Configure Plan: {editingPlan.name}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                placeholder="Plan Name"
                value={editingPlan.name}
                onChange={(e) => setEditingPlan({ ...editingPlan, name: e.target.value })}
                className="px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] sm:col-span-2"
              />
              <label className="space-y-1">
                <span>Monthly Price (₦)</span>
                <input
                  type="number"
                  value={editingPlan.monthlyNgn}
                  onChange={(e) => setEditingPlan({ ...editingPlan, monthlyNgn: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
                />
              </label>
              <label className="space-y-1">
                <span>Commission (%)</span>
                <input
                  type="number"
                  step="0.1"
                  value={editingPlan.commissionPct}
                  onChange={(e) => setEditingPlan({ ...editingPlan, commissionPct: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
                />
              </label>
              <label className="space-y-1">
                <span>Max Staff</span>
                <input
                  type="number"
                  value={editingPlan.maxStaff}
                  onChange={(e) => setEditingPlan({ ...editingPlan, maxStaff: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
                />
              </label>
              <label className="space-y-1">
                <span>Max Departments</span>
                <input
                  type="number"
                  value={editingPlan.maxDepartments}
                  onChange={(e) => setEditingPlan({ ...editingPlan, maxDepartments: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
                />
              </label>
              <label className="flex items-center gap-2 col-span-2">
                <input
                  type="checkbox"
                  checked={Boolean(editingPlan.aiCopilot)}
                  onChange={(e) => setEditingPlan({ ...editingPlan, aiCopilot: e.target.checked })}
                />
                Enable DamsX AI Operations Copilot
              </label>
              <label className="flex items-center gap-2 col-span-2">
                <input
                  type="checkbox"
                  checked={Boolean(editingPlan.predictiveAnalytics)}
                  onChange={(e) => setEditingPlan({ ...editingPlan, predictiveAnalytics: e.target.checked })}
                />
                Enable Predictive Demand &amp; Workload Analytics
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingPlan(null)} className="btn-secondary-pill px-4 py-2 font-semibold">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="btn-primary-pill px-5 py-2 font-bold text-white">
                Save Plan Config
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Assign Tenant Subscription Modal */}
      {assigningSub && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleAssignTenantSub}
            className="w-full max-w-md rounded-3xl glass bg-[var(--bg-raised)] p-6 border border-[var(--border)] space-y-4 shadow-2xl text-xs"
          >
            <h3 className="text-base font-extrabold text-[var(--text)]">Subscription: {assigningSub.labName}</h3>
            <div className="space-y-3">
              <select
                value={assigningSub.planId}
                onChange={(e) => setAssigningSub({ ...assigningSub, planId: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
              >
                {(subsData?.plans || []).map((p: any) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({(p.commissionBps / 100).toFixed(2)}% default)
                  </option>
                ))}
              </select>
              <select
                value={assigningSub.status}
                onChange={(e) => setAssigningSub({ ...assigningSub, status: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
              >
                <option value="trialing">Trialing</option>
                <option value="active">Active</option>
                <option value="past_due">Past Due</option>
                <option value="suspended">Suspended</option>
                <option value="cancelled">Cancelled</option>
              </select>
              <input
                type="number"
                step="0.1"
                placeholder="Custom Commission % override (blank = plan default)"
                value={assigningSub.customCommPct}
                onChange={(e) => setAssigningSub({ ...assigningSub, customCommPct: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAssigningSub(null)} className="btn-secondary-pill px-4 py-2 font-semibold">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="btn-primary-pill px-5 py-2 font-bold text-white">
                Save Assignment
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Manage Support Ticket Modal */}
      {editingTicket && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleUpdateTicket}
            className="w-full max-w-md rounded-3xl glass bg-[var(--bg-raised)] p-6 border border-[var(--border)] space-y-4 shadow-2xl text-xs"
          >
            <h3 className="text-base font-extrabold text-[var(--text)]">
              {editingTicket.ticketReference}: {editingTicket.subject}
            </h3>
            <div className="space-y-3">
              <select
                value={editingTicket.status}
                onChange={(e) => setEditingTicket({ ...editingTicket, status: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
              >
                <option value="open">Open</option>
                <option value="in_progress">In Progress</option>
                <option value="resolved">Resolved</option>
                <option value="closed">Closed</option>
              </select>
              <select
                value={editingTicket.priority}
                onChange={(e) => setEditingTicket({ ...editingTicket, priority: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
              >
                <option value="low">Low Priority</option>
                <option value="medium">Medium Priority</option>
                <option value="high">High Priority</option>
                <option value="urgent">Urgent</option>
              </select>
              <textarea
                rows={3}
                placeholder="Resolution / escalation notes..."
                value={editingTicket.resolutionNotes || ''}
                onChange={(e) => setEditingTicket({ ...editingTicket, resolutionNotes: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingTicket(null)} className="btn-secondary-pill px-4 py-2 font-semibold">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="btn-primary-pill px-5 py-2 font-bold text-white">
                Save Ticket
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
