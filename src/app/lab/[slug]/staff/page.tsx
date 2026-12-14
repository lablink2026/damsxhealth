'use client';

import React, { useEffect, useState } from 'react';
import { useLabOS } from '../../../../shared/components/LabOSShell';

export default function LabStaffPage() {
  const { slug, hasPermission } = useLabOS();
  const [loading, setLoading] = useState(true);
  const [staff, setStaff] = useState<any[]>([]);
  const [invitations, setInvitations] = useState<any[]>([]);
  const [rolesCatalog, setRolesCatalog] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [devInviteLink, setDevInviteLink] = useState<string | null>(null);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteForm, setInviteForm] = useState({
    fullName: '',
    email: '',
    subRole: 'scientist',
    licenseNumber: ''
  });
  const [submitting, setSubmitting] = useState(false);

  const canManage = hasPermission('lab:staff.manage');

  const loadStaff = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/staff`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load staff roster');
      setStaff(data.staff || []);
      setInvitations(data.invitations || []);
      setRolesCatalog(data.rolesCatalog || []);
      setError(null);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStaff();
  }, [slug]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setFeedback(null);
    setDevInviteLink(null);

    try {
      const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/staff`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(inviteForm)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to send invitation');
      setFeedback(`Invitation sent to ${data.invitation.email}.`);
      if (data.devInviteUrl) setDevInviteLink(data.devInviteUrl);
      setInviteForm({ fullName: '', email: '', subRole: 'scientist', licenseNumber: '' });
      setInviteOpen(false);
      await loadStaff();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRoleUpdate = async (membershipId: string, patch: Record<string, any>) => {
    setError(null);
    setFeedback(null);
    const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/staff`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'update_member', membershipId, ...patch })
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Failed to update role');
      return;
    }
    setFeedback('Staff membership updated and audited.');
    await loadStaff();
  };

  const handleRevokeInvite = async (invitationId: string) => {
    const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/staff`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'revoke_invitation', invitationId })
    });
    if (res.ok) {
      setFeedback('Pending invitation revoked.');
      await loadStaff();
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-[28px] glass p-6 sm:p-8 border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <span className="eyebrow-label text-[var(--accent)]">8-Role RBAC &amp; Team Access</span>
          <h1 className="text-2xl font-extrabold text-[var(--text)]">Staff &amp; Role Management</h1>
          <p className="text-xs text-[var(--text-muted)]">
            Enforce separation between clinical scientists, QA approvers, receptionists, phlebotomists, and finance officers.
          </p>
        </div>

        {canManage && (
          <button
            onClick={() => setInviteOpen(!inviteOpen)}
            className="btn-primary-pill px-5 py-2.5 text-xs font-bold text-white cursor-pointer self-start sm:self-auto"
          >
            {inviteOpen ? 'Close Invite Form' : '+ Invite Staff Member'}
          </button>
        )}
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-red-500/10 border border-[var(--critical)] text-[var(--critical)] text-xs font-medium">
          {error}
        </div>
      )}

      {feedback && (
        <div className="p-4 rounded-2xl bg-[var(--accent)]/10 border border-[var(--accent)]/30 text-[var(--text)] text-xs space-y-2">
          <div className="font-semibold text-[var(--accent)]">{feedback}</div>
          {devInviteLink && (
            <div className="font-mono text-[11px]">
              Dev Invitation Link:{' '}
              <a href={devInviteLink} className="underline font-bold text-[var(--accent)]">
                {devInviteLink}
              </a>
            </div>
          )}
        </div>
      )}

      {/* Invite Form */}
      {inviteOpen && canManage && (
        <form
          onSubmit={handleInvite}
          className="rounded-3xl glass p-6 sm:p-8 border border-[var(--border)] space-y-4 shadow-lg"
        >
          <h2 className="text-base font-bold text-[var(--text)]">Send Staff Workspace Invitation</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text)]">Full Name *</label>
              <input
                type="text"
                required
                value={inviteForm.fullName}
                onChange={(e) => setInviteForm({ ...inviteForm, fullName: e.target.value })}
                placeholder="e.g. Amina Bello, MLS"
                className="w-full px-4 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)] outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text)]">Work Email *</label>
              <input
                type="email"
                required
                value={inviteForm.email}
                onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })}
                placeholder="amina@laboratory.ng"
                className="w-full px-4 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)] outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text)]">Assigned Lab Role *</label>
              <select
                value={inviteForm.subRole}
                onChange={(e) => setInviteForm({ ...inviteForm, subRole: e.target.value })}
                className="w-full px-4 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)] outline-none"
              >
                {rolesCatalog.map((r) => (
                  <option key={r.role} value={r.role}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text)]">Practising / MLSCN Licence (Optional)</label>
              <input
                type="text"
                value={inviteForm.licenseNumber}
                onChange={(e) => setInviteForm({ ...inviteForm, licenseNumber: e.target.value })}
                placeholder="MLSCN/MLS/2023/XXXX"
                className="w-full px-4 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs font-mono text-[var(--text)] outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setInviteOpen(false)}
              className="btn-secondary-pill px-4 py-2 text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="btn-primary-pill px-6 py-2 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
            >
              {submitting ? 'Sending...' : 'Create & Send Invite'}
            </button>
          </div>
        </form>
      )}

      {/* Active Team Table */}
      <div className="rounded-[28px] glass p-6 sm:p-8 border border-[var(--border)] space-y-4">
        <h2 className="text-base font-bold text-[var(--text)]">Workspace Team ({staff.length})</h2>
        {loading ? (
          <p className="text-xs font-mono text-[var(--text-muted)]">Loading staff roster...</p>
        ) : (
          <div className="overflow-x-auto rounded-[20px] border border-[var(--border)] bg-[var(--bg-raised)]">
            <table className="w-full text-left text-xs border-collapse min-w-[680px]">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--text-muted)] font-mono text-[11px] uppercase">
                  <th className="py-3.5 px-4">Staff Member</th>
                  <th className="py-3.5 px-4">Role</th>
                  <th className="py-3.5 px-4">Licence</th>
                  <th className="py-3.5 px-4">Status</th>
                  {canManage && <th className="py-3.5 px-4 text-right">Controls</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {staff.map((m) => (
                  <tr key={m.membershipId}>
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-[var(--text)]">{m.fullName}</div>
                      <div className="text-[11px] font-mono text-[var(--text-muted)]">{m.email || m.phone}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      {canManage ? (
                        <select
                          value={m.subRole}
                          onChange={(e) => handleRoleUpdate(m.membershipId, { subRole: e.target.value })}
                          className="px-2.5 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-xs font-semibold text-[var(--text)] outline-none cursor-pointer"
                        >
                          {rolesCatalog.map((r) => (
                            <option key={r.role} value={r.role}>
                              {r.label}
                            </option>
                          ))}
                          {m.subRole === 'approver' && <option value="approver">Clinical Approver</option>}
                        </select>
                      ) : (
                        <span className="font-semibold text-[var(--text)]">{m.roleLabel}</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-[11px] text-[var(--accent)]">
                      {m.licenseNumber || '—'}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`text-[10px] px-2.5 py-0.5 rounded-full font-semibold ${
                          m.isActive
                            ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                            : 'bg-red-500/15 text-[var(--critical)]'
                        }`}
                      >
                        {m.isActive ? 'Active' : 'Suspended'}
                      </span>
                    </td>
                    {canManage && (
                      <td className="py-3.5 px-4 text-right">
                        <button
                          onClick={() => handleRoleUpdate(m.membershipId, { isActive: !m.isActive })}
                          className="btn-secondary-pill px-3 py-1 text-[11px] cursor-pointer"
                        >
                          {m.isActive ? 'Deactivate' : 'Reactivate'}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Pending Invitations */}
      {invitations.length > 0 && (
        <div className="rounded-[28px] glass p-6 border border-[var(--border)] space-y-3">
          <h2 className="text-sm font-bold text-[var(--text)]">Staff Invitations ({invitations.length})</h2>
          <div className="space-y-2">
            {invitations.map((inv) => (
              <div
                key={inv.id}
                className="p-3.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-bold text-[var(--text)]">{inv.fullName}</span> ({inv.email}) ·{' '}
                  <span className="text-[var(--accent)] font-semibold">{inv.roleLabel}</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono text-[11px] capitalize text-[var(--text-muted)]">{inv.status}</span>
                  {canManage && inv.status === 'pending' && (
                    <button
                      onClick={() => handleRevokeInvite(inv.id)}
                      className="text-[11px] font-semibold text-[var(--critical)] hover:underline cursor-pointer"
                    >
                      Revoke
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Role Permissions Reference Matrix */}
      <div className="rounded-3xl bg-[var(--surface)] p-6 border border-[var(--border)] space-y-3">
        <h3 className="text-sm font-bold text-[var(--text)]">Role Capabilities Reference</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {rolesCatalog.map((r) => (
            <div key={r.role} className="p-3.5 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-1">
              <div className="font-bold text-[var(--text)]">{r.label}</div>
              <p className="text-[11px] text-[var(--text-muted)]">{r.description}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
