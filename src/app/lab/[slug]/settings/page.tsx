'use client';

import React, { useEffect, useState } from 'react';
import { useLabOS } from '../../../../shared/components/LabOSShell';

export default function LabSettingsAndCompliancePage() {
  const { slug, lab, hasPermission, refreshWorkspace } = useLabOS();
  const canManage = hasPermission('lab:settings.manage');

  const [form, setForm] = useState({
    name: lab.name || '',
    phone: lab.phone || '',
    email: lab.email || '',
    address: lab.address || '',
    city: lab.city || '',
    lga: lab.lga || '',
    state: lab.state || '',
    postalCode: lab.postalCode || '',
    countryCode: lab.countryCode || 'NG',
    currencyCode: lab.currencyCode || 'NGN',
    timezone: lab.timezone || 'Africa/Lagos',
    locale: lab.locale || 'en-NG',
    dateFormat: lab.dateFormat || 'DD/MM/YYYY',
    unitSystem: lab.unitSystem || 'SI',
    regulatoryBody: lab.regulatoryBody || 'MLSCN',
    taxRateBps: String(lab.taxRateBps ?? 0),
    homeCollectionEnabled: Boolean(lab.homeCollectionEnabled),
    homeCollectionFeeNgn: String((lab.homeCollectionFeeKobo || 0) / 100),
    turnaroundSummary: lab.turnaroundSummary || '2-4 hours',
    highlights: lab.highlights || ''
  });
  const [marketConfig, setMarketConfig] = useState<any>(null);
  const [supportedMarkets, setSupportedMarkets] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [documents, setDocuments] = useState<any[]>([]);
  const [docType, setDocType] = useState('mlscn_licence');
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  const loadDocsAndMarket = async () => {
    const [docsRes, settingsRes] = await Promise.all([
      fetch(`/api/labs/${encodeURIComponent(slug)}/documents`, { cache: 'no-store' }),
      fetch(`/api/labs/${encodeURIComponent(slug)}/settings`, { cache: 'no-store' })
    ]);
    if (docsRes.ok) {
      const data = await docsRes.json();
      setDocuments(data.documents || []);
    }
    if (settingsRes.ok) {
      const sData = await settingsRes.json();
      if (sData.marketConfig) setMarketConfig(sData.marketConfig);
      if (Array.isArray(sData.supportedMarkets)) setSupportedMarkets(sData.supportedMarkets);
    }
  };

  useEffect(() => {
    loadDocsAndMarket();
  }, [slug]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    setError(null);

    try {
      const feeKobo = Math.max(0, Math.round(Number(form.homeCollectionFeeNgn || 0) * 100));
      const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.name,
          phone: form.phone,
          email: form.email,
          address: form.address,
          city: form.city || null,
          lga: form.lga,
          state: form.state,
          postalCode: form.postalCode || null,
          countryCode: form.countryCode,
          currencyCode: form.currencyCode,
          timezone: form.timezone,
          locale: form.locale,
          dateFormat: form.dateFormat,
          unitSystem: form.unitSystem,
          regulatoryBody: form.regulatoryBody,
          taxRateBps: Math.max(0, Math.min(5000, Math.round(Number(form.taxRateBps || 0)))),
          homeCollectionEnabled: form.homeCollectionEnabled,
          homeCollectionFeeKobo: feeKobo,
          turnaroundSummary: form.turnaroundSummary,
          highlights: form.highlights || null
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to save settings');
      setMessage('Facility settings saved and logged to audit trail.');
      await refreshWorkspace();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleUploadDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setUploading(true);
    setError(null);
    setMessage(null);

    try {
      const fd = new FormData();
      fd.append('documentType', docType);
      fd.append('file', file);

      const res = await fetch(`/api/labs/${encodeURIComponent(slug)}/documents`, {
        method: 'POST',
        body: fd
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed');
      setMessage(`Uploaded compliance document: ${data.document.fileName}`);
      setFile(null);
      await loadDocsAndMarket();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-[28px] glass p-6 sm:p-8 border border-[var(--border)] space-y-1">
        <span className="eyebrow-label text-[var(--accent)]">Facility Profile &amp; Governance</span>
        <h1 className="text-2xl font-extrabold text-[var(--text)]">Settings &amp; Compliance Vault</h1>
        <p className="text-xs text-[var(--text-muted)]">
          Manage marketplace configuration, home phlebotomy fees, localization metadata ({lab.countryCode} / {lab.currencyCode}), and private accreditation uploads.
        </p>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-red-500/10 border border-[var(--critical)] text-[var(--critical)] text-xs font-medium">
          {error}
        </div>
      )}
      {message && (
        <div className="p-4 rounded-2xl bg-[var(--accent)]/10 border border-[var(--accent)]/30 text-[var(--accent)] text-xs font-semibold">
          {message}
        </div>
      )}

      <form onSubmit={handleSaveSettings} className="rounded-[28px] glass p-6 sm:p-8 border border-[var(--border)] space-y-5">
        <h2 className="text-base font-bold text-[var(--text)]">Laboratory Configuration</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--text)]">Facility Name</label>
            <input
              type="text"
              disabled={!canManage}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full px-4 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)] disabled:opacity-60"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--text)]">Contact Phone</label>
            <input
              type="text"
              disabled={!canManage}
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="w-full px-4 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)] disabled:opacity-60"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--text)]">Official Email</label>
            <input
              type="email"
              disabled={!canManage}
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="w-full px-4 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)] disabled:opacity-60"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--text)]">Turnaround Summary</label>
            <input
              type="text"
              disabled={!canManage}
              value={form.turnaroundSummary}
              onChange={(e) => setForm({ ...form, turnaroundSummary: e.target.value })}
              className="w-full px-4 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)] disabled:opacity-60"
            />
          </div>

          <div className="sm:col-span-2 space-y-1.5">
            <label className="text-xs font-semibold text-[var(--text)]">Street Address</label>
            <input
              type="text"
              disabled={!canManage}
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="w-full px-4 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)] disabled:opacity-60"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--text)]">
              {marketConfig?.addressSchema?.admin1Label || 'State / Region'}
            </label>
            <input
              type="text"
              disabled={!canManage}
              value={form.state}
              onChange={(e) => setForm({ ...form, state: e.target.value })}
              className="w-full px-4 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)] disabled:opacity-60"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--text)]">
              {marketConfig?.addressSchema?.admin2Label || 'LGA / District'}
            </label>
            <input
              type="text"
              disabled={!canManage}
              value={form.lga}
              onChange={(e) => setForm({ ...form, lga: e.target.value })}
              className="w-full px-4 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)] disabled:opacity-60"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--text)]">
              {marketConfig?.addressSchema?.postalLabel || 'Postal Code'}
            </label>
            <input
              type="text"
              disabled={!canManage}
              value={form.postalCode}
              onChange={(e) => setForm({ ...form, postalCode: e.target.value })}
              placeholder="Optional"
              className="w-full px-4 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)] disabled:opacity-60"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--text)]">Home Collection Fee ({form.currencyCode || lab.currencyCode})</label>
            <input
              type="number"
              min="0"
              disabled={!canManage}
              value={form.homeCollectionFeeNgn}
              onChange={(e) => setForm({ ...form, homeCollectionFeeNgn: e.target.value })}
              className="w-full px-4 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs font-mono text-[var(--text)] disabled:opacity-60"
            />
          </div>
        </div>

        {/* Regional, Tax & Clinical Standards */}
        <div className="pt-4 border-t border-[var(--border)] space-y-4">
          <div className="space-y-0.5">
            <h3 className="text-sm font-bold text-[var(--text)]">Regional, Tax &amp; Clinical Standards</h3>
            <p className="text-[11px] text-[var(--text-muted)]">
              Configurable localization, clinical measurement units, and regulatory formatting for multi-market deployments.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text)]">Active Market</label>
              <select
                disabled={!canManage || supportedMarkets.length <= 1}
                value={form.countryCode}
                onChange={(e) => {
                  const chosen = supportedMarkets.find((m) => m.countryCode === e.target.value);
                  setForm({
                    ...form,
                    countryCode: e.target.value,
                    currencyCode: chosen?.currencyCode || form.currencyCode,
                    timezone: chosen?.timezone || form.timezone,
                    locale: chosen?.locale || form.locale,
                    dateFormat: chosen?.dateFormat || form.dateFormat,
                    unitSystem: chosen?.defaultUnitSystem || form.unitSystem,
                    regulatoryBody: chosen?.regulatoryConfig?.bodyCode || form.regulatoryBody
                  });
                }}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)] disabled:opacity-70"
              >
                {(supportedMarkets.length > 0 ? supportedMarkets : [{ countryCode: 'NG', countryName: 'Nigeria', currencyCode: 'NGN' }]).map((m: any) => (
                  <option key={m.countryCode} value={m.countryCode}>
                    {m.countryName} ({m.countryCode} · {m.currencyCode})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text)]">Timezone</label>
              <select
                disabled={!canManage}
                value={form.timezone}
                onChange={(e) => setForm({ ...form, timezone: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)] disabled:opacity-60"
              >
                <option value="Africa/Lagos">Africa/Lagos (WAT)</option>
                <option value="Africa/Accra">Africa/Accra (GMT)</option>
                <option value="Africa/Nairobi">Africa/Nairobi (EAT)</option>
                <option value="Europe/London">Europe/London (GMT/BST)</option>
                <option value="America/New_York">America/New_York (EST/EDT)</option>
                <option value="UTC">UTC</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text)]">Report Date Format</label>
              <select
                disabled={!canManage}
                value={form.dateFormat}
                onChange={(e) => setForm({ ...form, dateFormat: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs font-mono text-[var(--text)] disabled:opacity-60"
              >
                <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                <option value="YYYY-MM-DD">YYYY-MM-DD (ISO)</option>
                <option value="MM/DD/YYYY">MM/DD/YYYY</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text)]">Clinical Unit System</label>
              <select
                disabled={!canManage}
                value={form.unitSystem}
                onChange={(e) => setForm({ ...form, unitSystem: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)] disabled:opacity-60"
              >
                <option value="SI">SI Units (mmol/L, µmol/L)</option>
                <option value="conventional">Conventional Units (mg/dL, g/dL)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text)]">Interface Locale</label>
              <select
                disabled={!canManage}
                value={form.locale}
                onChange={(e) => setForm({ ...form, locale: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)] disabled:opacity-60"
              >
                <option value="en-NG">English (Nigeria)</option>
                <option value="en-GB">English (UK)</option>
                <option value="en-US">English (US)</option>
                <option value="fr">Français</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text)]">Diagnostic Tax Rate (bps)</label>
              <input
                type="number"
                min="0"
                max="5000"
                disabled={!canManage}
                value={form.taxRateBps}
                onChange={(e) => setForm({ ...form, taxRateBps: e.target.value })}
                className="w-full px-4 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs font-mono text-[var(--text)] disabled:opacity-60"
              />
            </div>
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs text-[var(--text)] cursor-pointer">
          <input
            type="checkbox"
            disabled={!canManage}
            checked={form.homeCollectionEnabled}
            onChange={(e) => setForm({ ...form, homeCollectionEnabled: e.target.checked })}
            className="accent-[var(--accent)]"
          />
          <span>Enable home phlebotomy dispatch bookings</span>
        </label>

        {canManage && (
          <button
            type="submit"
            disabled={saving}
            className="btn-primary-pill px-6 py-2.5 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
          >
            {saving ? 'Saving changes...' : 'Save Facility Settings'}
          </button>
        )}
      </form>

      {/* Private KYC Documents Vault */}
      <div id="compliance" className="rounded-[28px] glass p-6 sm:p-8 border border-[var(--border)] space-y-5">
        <div className="space-y-1">
          <h2 className="text-base font-bold text-[var(--text)]">Private Regulatory Compliance Vault</h2>
          <p className="text-xs text-[var(--text-muted)]">
            Files uploaded here are stored privately outside the public web root and accessible only to authorized facility admins and DamsX platform reviewers.
          </p>
        </div>

        {canManage && (
          <form onSubmit={handleUploadDoc} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[var(--text)]">Document Type</label>
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] text-xs text-[var(--text)] outline-none"
              >
                <option value="mlscn_licence">MLSCN Facility Licence</option>
                <option value="cac_certificate">CAC Incorporation Certificate</option>
                <option value="director_practising_licence">Director Practising Licence</option>
                <option value="facility_insurance">Indemnity / Liability Cover</option>
                <option value="other">Other Supporting Document</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[var(--text)]">File (PDF, PNG, JPG · Max 5MB)</label>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                required
                className="w-full text-xs text-[var(--text-muted)]"
              />
            </div>

            <button
              type="submit"
              disabled={uploading || !file}
              className="btn-primary-pill px-5 py-2.5 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
            >
              {uploading ? 'Uploading...' : 'Upload Document'}
            </button>
          </form>
        )}

        <div className="space-y-2">
          {documents.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">No regulatory certificates uploaded yet.</p>
          ) : (
            documents.map((doc) => (
              <div
                key={doc.id}
                className="p-3.5 rounded-xl bg-[var(--bg-raised)] border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-mono font-bold text-[var(--accent)] mr-2">{doc.documentType}</span>
                  <span className="font-semibold text-[var(--text)]">{doc.fileName}</span>
                  <span className="text-[11px] text-[var(--text-muted)] ml-2">
                    ({Math.round(doc.sizeBytes / 1024)} KB)
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="px-2 py-0.5 rounded-full bg-[var(--surface)] text-[10px] font-mono capitalize">
                    {doc.reviewStatus}
                  </span>
                  <a
                    href={`/api/labs/${encodeURIComponent(slug)}/documents/${doc.id}`}
                    className="text-xs font-bold text-[var(--accent)] hover:underline"
                  >
                    Download ↓
                  </a>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
