'use client';

import React, { useEffect, useState } from 'react';
import { useLabOS } from '../../../../shared/components/LabOSShell';

export default function LabAuditPage() {
  const { slug } = useLabOS();
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [entityFilter, setEntityFilter] = useState('ALL');

  useEffect(() => {
    setLoading(true);
    const qs = entityFilter !== 'ALL' ? `?entityType=${encodeURIComponent(entityFilter)}` : '';
    fetch(`/api/labs/${encodeURIComponent(slug)}/audit${qs}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { logs: [] }))
      .then((d) => setLogs(d.logs || []))
      .finally(() => setLoading(false));
  }, [slug, entityFilter]);

  return (
    <div className="space-y-6">
      <div className="rounded-[28px] glass p-6 sm:p-8 border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <span className="eyebrow-label text-[var(--accent)]">Compliance &amp; Traceability</span>
          <h1 className="text-2xl font-extrabold text-[var(--text)]">Tenant Audit Trail</h1>
          <p className="text-xs text-[var(--text-muted)]">
            Immutable activity ledger for staff roles, configuration changes, compliance documents, and clinical events.
          </p>
        </div>

        <select
          value={entityFilter}
          onChange={(e) => setEntityFilter(e.target.value)}
          className="px-4 py-2 rounded-full bg-[var(--bg-raised)] border border-[var(--border)] text-xs font-semibold text-[var(--text)] outline-none cursor-pointer"
        >
          <option value="ALL">All entity types</option>
          <option value="membership">Staff memberships</option>
          <option value="lab_invitation">Staff invitations</option>
          <option value="lab">Facility settings</option>
          <option value="department">Departments</option>
          <option value="lab_onboarding_document">KYC documents</option>
          <option value="booking">Bookings</option>
          <option value="payment">Payments</option>
        </select>
      </div>

      <div className="rounded-[28px] glass p-6 sm:p-8 border border-[var(--border)]">
        {loading ? (
          <p className="text-xs font-mono text-[var(--text-muted)]">Loading audit logs...</p>
        ) : logs.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] text-center py-8">No audit logs matched the selected filter.</p>
        ) : (
          <div className="overflow-x-auto rounded-[20px] border border-[var(--border)] bg-[var(--bg-raised)]">
            <table className="w-full text-left text-xs border-collapse min-w-[680px]">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--text-muted)] font-mono text-[11px] uppercase">
                  <th className="py-3.5 px-4">Timestamp</th>
                  <th className="py-3.5 px-4">Action</th>
                  <th className="py-3.5 px-4">Actor</th>
                  <th className="py-3.5 px-4">Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-[var(--glass)]">
                    <td className="py-3 px-4 font-mono text-[11px] text-[var(--text-muted)] whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 font-mono font-bold text-[var(--accent)] whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[var(--text)]">{log.actorName}</div>
                      <div className="text-[10px] font-mono text-[var(--text-muted)]">{log.actorRole}</div>
                    </td>
                    <td className="py-3 px-4 text-[var(--text)]">{log.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
