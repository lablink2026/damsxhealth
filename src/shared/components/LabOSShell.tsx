'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { LabPermission } from '../../modules/auth/rbac';
import type { LabSubRole } from '../../modules/auth/types';

export interface LabOSContextValue {
  slug: string;
  lab: any;
  membership: {
    id: string;
    subRole: LabSubRole;
    licenseNumber: string | null;
    canValidateResults: boolean;
    canReleaseResults: boolean;
  } | null;
  permissions: LabPermission[];
  isPlatformAdmin: boolean;
  hasPermission: (perm: LabPermission) => boolean;
  refreshWorkspace: () => Promise<void>;
}

const LabOSContext = createContext<LabOSContextValue | null>(null);

export function useLabOS() {
  const ctx = useContext(LabOSContext);
  if (!ctx) {
    throw new Error('useLabOS must be used inside LabOSShell');
  }
  return ctx;
}

export function LabOSShell({
  slug,
  children
}: {
  slug: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [workspaceData, setWorkspaceData] = useState<any>(null);
  const [workspaces, setWorkspaces] = useState<any[]>([]);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const loadWorkspace = async () => {
    try {
      const [settingsRes, wsRes] = await Promise.all([
        fetch(`/api/labs/${encodeURIComponent(slug)}/settings`, { cache: 'no-store' }),
        fetch('/api/labs/workspaces', { cache: 'no-store' })
      ]);

      if (settingsRes.status === 401) {
        router.push(`/login?next=${encodeURIComponent(pathname || `/lab/${slug}/overview`)}`);
        return;
      }

      const settingsBody = await settingsRes.json();
      if (!settingsRes.ok) {
        setError(settingsBody.error || 'Access denied to this laboratory workspace.');
        setLoading(false);
        return;
      }

      setWorkspaceData(settingsBody);
      if (wsRes.ok) {
        const wsBody = await wsRes.json();
        setWorkspaces(wsBody.workspaces || []);
      }
      setError(null);
    } catch {
      setError('Unable to connect to laboratory workspace.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    loadWorkspace();
  }, [slug]);

  if (loading) {
    return (
      <div className="max-w-[1280px] mx-auto px-4 pt-32 pb-24">
        <div className="rounded-3xl glass p-10 text-center space-y-3 border border-[var(--border)]">
          <div className="w-8 h-8 rounded-full border-2 border-[var(--accent)] border-t-transparent animate-spin mx-auto" />
          <p className="text-xs font-mono text-[var(--text-muted)]">Loading LabOS tenant workspace...</p>
        </div>
      </div>
    );
  }

  if (error || !workspaceData?.lab) {
    return (
      <div className="max-w-lg mx-auto px-4 pt-36 pb-24 text-center">
        <div className="rounded-3xl glass p-8 border border-[var(--critical)]/30 space-y-4">
          <span className="data-tag text-[10px] px-3 py-1 rounded-full bg-red-500/10 text-[var(--critical)]">
            Workspace Access Restricted
          </span>
          <h1 className="text-xl font-bold text-[var(--text)]">Unable to open laboratory console</h1>
          <p className="text-xs text-[var(--text-muted)]">{error || 'Workspace not found.'}</p>
          <div className="flex justify-center gap-3 pt-2">
            <Link href="/lab" className="btn-secondary-pill px-5 py-2 text-xs font-semibold">
              My Workspaces
            </Link>
            <Link href="/login" className="btn-primary-pill px-5 py-2 text-xs font-bold text-white">
              Sign in
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const permissions: LabPermission[] = workspaceData.permissions || [];
  const hasPermission = (perm: LabPermission) =>
    Boolean(workspaceData.isPlatformAdmin) || permissions.includes(perm);

  const lab = workspaceData.lab;
  const ctxValue: LabOSContextValue = {
    slug,
    lab,
    membership: workspaceData.membership,
    permissions,
    isPlatformAdmin: Boolean(workspaceData.isPlatformAdmin),
    hasPermission,
    refreshWorkspace: loadWorkspace
  };

  const navItems: Array<{
    label: string;
    href: string;
    show: boolean;
    badge?: string;
  }> = [
    { label: 'Overview', href: `/lab/${slug}/overview`, show: hasPermission('lab:overview.read') },
    { label: 'Analytics & Forecast', href: `/lab/${slug}/analytics`, show: hasPermission('lab:overview.read') },
    { label: 'Bookings', href: `/lab/${slug}/bookings`, show: hasPermission('lab:bookings.read') },
    { label: 'Samples', href: `/lab/${slug}/samples`, show: hasPermission('lab:samples.read') },
    { label: 'Results', href: `/lab/${slug}/results`, show: hasPermission('lab:results.read') },
    { label: 'Departments & Catalog', href: `/lab/${slug}/catalog`, show: hasPermission('lab:catalog.read') },
    { label: 'Inventory', href: `/lab/${slug}/inventory`, show: hasPermission('lab:inventory.read') },
    { label: 'Finance', href: `/lab/${slug}/finance`, show: hasPermission('lab:finance.read') },
    { label: 'Automation', href: `/lab/${slug}/automation`, show: hasPermission('lab:settings.read') || hasPermission('lab:ai.use') },
    { label: 'Staff & Roles', href: `/lab/${slug}/staff`, show: hasPermission('lab:staff.read') },
    { label: 'Audit Trail', href: `/lab/${slug}/audit`, show: hasPermission('lab:audit.read') },
    { label: 'Settings & Compliance', href: `/lab/${slug}/settings`, show: hasPermission('lab:settings.read') },
    { label: 'AI Copilot', href: `/lab/${slug}/ai`, show: hasPermission('lab:ai.use') }
  ];

  return (
    <LabOSContext.Provider value={ctxValue}>
      <div className="max-w-[1320px] mx-auto px-3 sm:px-6 pt-24 sm:pt-32 pb-20 space-y-6">
        {/* Pending / Suspended Banner */}
        {lab.verificationStatus !== 'verified' && (
          <div className="p-4 rounded-2xl bg-amber-500/10 border border-[var(--attention)]/30 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <strong className="text-[var(--attention)] uppercase font-mono mr-2">
                Status: {lab.verificationStatus}
              </strong>
              <span className="text-[var(--text)]">
                Your facility is hidden from public marketplace bookings until MLSCN compliance review is approved by a platform administrator.
              </span>
            </div>
            <Link
              href={`/lab/${slug}/settings#compliance`}
              className="text-[var(--accent)] font-bold hover:underline whitespace-nowrap"
            >
              Upload KYC docs →
            </Link>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* SaaS Left Navigation Rail — min-w-0 prevents horizontal flex overflow in CSS Grid */}
          <aside className="lg:col-span-3 min-w-0 w-full rounded-3xl glass p-4 sm:p-5 border border-[var(--border)] space-y-4 lg:space-y-5 lg:sticky lg:top-28">
            <div className="space-y-2 pb-3 lg:pb-4 border-b border-[var(--border)]">
              <div className="flex items-center justify-between gap-2">
                <span className="eyebrow-label text-[10px] text-[var(--accent)]">DamsX LabOS</span>
                <div className="flex items-center gap-2">
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full font-semibold capitalize border ${
                      lab.verificationStatus === 'verified'
                        ? 'bg-[var(--accent)]/15 text-[var(--accent)] border-[var(--accent)]/30'
                        : 'bg-amber-500/15 text-[var(--attention)] border-[var(--attention)]/30'
                    }`}
                  >
                    {lab.verificationStatus}
                  </span>
                  <button
                    type="button"
                    onClick={() => setMobileNavOpen((prev) => !prev)}
                    className="lg:hidden px-2.5 py-1 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[11px] font-semibold text-[var(--text)]"
                  >
                    {mobileNavOpen ? 'Hide Menu' : 'All Modules'}
                  </button>
                </div>
              </div>

              {workspaces.length > 1 ? (
                <select
                  value={slug}
                  onChange={(e) => router.push(`/lab/${e.target.value}/overview`)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs font-bold text-[var(--text)] outline-none cursor-pointer"
                >
                  {workspaces.map((w) => (
                    <option key={w.labId} value={w.slug}>
                      {w.name}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="font-bold text-sm text-[var(--text)] break-words">{lab.name}</div>
              )}

              <div className="text-[11px] font-mono text-[var(--text-muted)]">
                Role:{' '}
                <strong className="text-[var(--text)] capitalize">
                  {workspaceData.isPlatformAdmin
                    ? 'Platform Admin'
                    : (workspaceData.membership?.subRole || '').replace(/_/g, ' ')}
                </strong>
              </div>
            </div>

            <nav
              className={`${
                mobileNavOpen ? 'grid grid-cols-2 sm:grid-cols-3' : 'flex overflow-x-auto pb-1.5'
              } lg:flex lg:flex-col lg:overflow-visible gap-1.5 max-w-full`}
            >
              {navItems
                .filter((i) => i.show)
                .map((item) => {
                  const active = pathname === item.href || (item.href.endsWith('/overview') && pathname === `/lab/${slug}/dashboard`);
                  return (
                    <Link
                      key={item.label}
                      href={item.href}
                      onClick={() => setMobileNavOpen(false)}
                      className={`px-3 py-2 lg:px-3.5 lg:py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 shrink-0 transition ${
                        active
                          ? 'bg-[var(--accent)] text-white shadow-sm'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface)]'
                      }`}
                    >
                      <span className={mobileNavOpen ? 'truncate' : 'whitespace-nowrap'}>{item.label}</span>
                      {item.badge && (
                        <span
                          className={`text-[9px] font-mono px-1.5 py-0.5 rounded ${
                            active ? 'bg-white/20 text-white' : 'bg-[var(--surface)] text-[var(--text-muted)] border border-[var(--border)]'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </Link>
                  );
                })}
            </nav>

            <div className="hidden lg:block pt-3 border-t border-[var(--border)] space-y-2 text-[11px]">
              <Link
                href={`/labs/${slug}`}
                className="text-[var(--text-muted)] hover:text-[var(--accent)] block transition"
              >
                View public lab profile ↗
              </Link>
              <Link href="/lab" className="text-[var(--text-muted)] hover:text-[var(--accent)] block transition">
                All my workspaces
              </Link>
            </div>
          </aside>

          {/* Main Tenant Canvas */}
          <div className="lg:col-span-9 min-w-0">{children}</div>
        </div>
      </div>
    </LabOSContext.Provider>
  );
}
