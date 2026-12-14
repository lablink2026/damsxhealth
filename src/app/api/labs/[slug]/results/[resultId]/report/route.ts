import { NextRequest, NextResponse } from 'next/server';
import { withTenantContext } from '@/db/rls';
import { resolveTenantAccess } from '@/modules/tenancy/service';
import { generateVerificationQRCode } from '@/modules/results/crypto';
import { formatLocalizedDate, getMarketConfigByCountry, SupportedDateFormat } from '@/modules/i18n/config';
import { getLocalizedMessages } from '@/modules/i18n/messages';

function esc(str: string | null | undefined): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function GET(
  req: NextRequest,
  context: { params: { slug: string; resultId: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:results.read');
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, isPlatformAdmin } = access;

  try {
    const record = await withTenantContext(
      db,
      isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
      async (scopedDb) => {
        const res = await scopedDb.query<{
          id: string;
          status: string;
          version_number: number;
          booking_ref: string;
          patient_name: string;
          patient_sex: string;
          test_code: string;
          test_name: string;
          sample_barcode: string | null;
          approver_name: string | null;
          approver_license_number: string | null;
          pdf_sha256_hash: string | null;
          signed_at: string | null;
          clinical_notes: string | null;
          token: string | null;
        }>(
          `SELECT r.id, r.status, r.version_number, b.reference AS booking_ref,
                  u.full_name AS patient_name, pt.sex AS patient_sex,
                  t.code AS test_code, t.name AS test_name, s.sample_barcode,
                  r.approver_name, r.approver_license_number, r.pdf_sha256_hash,
                  r.signed_at, r.clinical_notes, vt.token
           FROM results r
           JOIN bookings b ON b.id = r.booking_id
           JOIN patients pt ON pt.id = r.patient_id
           JOIN users u ON u.id = pt.user_id
           JOIN tests t ON t.id = r.test_id
           LEFT JOIN samples s ON s.id = r.sample_id
           LEFT JOIN LATERAL (
             SELECT token FROM verification_tokens
             WHERE result_id = r.id AND status = 'valid'
             ORDER BY created_at DESC LIMIT 1
           ) vt ON true
           WHERE r.id = $1 AND r.lab_id = $2
           LIMIT 1`,
          [context.params.resultId, lab.id]
        );
        const r = res.rows[0];
        if (!r) return null;

        const valRes = await scopedDb.query<{
          parameter_name: string;
          value: string;
          unit: string | null;
          flag: string;
          reference_range_text: string | null;
        }>(
          `SELECT parameter_name, value, unit, flag, reference_range_text
           FROM result_values WHERE result_id = $1 ORDER BY created_at ASC`,
          [r.id]
        );

        return { ...r, values: valRes.rows };
      }
    );

    if (!record) {
      return NextResponse.json({ error: 'Report not found' }, { status: 404 });
    }
    if (!['approved', 'amended'].includes(record.status)) {
      return NextResponse.json({ error: 'Report is not yet authorized for release' }, { status: 400 });
    }

    const marketConfig = await getMarketConfigByCountry(db, lab.countryCode);
    const messages = getLocalizedMessages(lab.locale);
    const signedAtFormatted = formatLocalizedDate(record.signed_at, {
      timezone: lab.timezone,
      dateFormat: (lab.dateFormat as SupportedDateFormat) || marketConfig.dateFormat,
      includeTime: true,
      locale: lab.locale
    });
    const verifyUrl = record.token ? `${req.nextUrl.origin}/verify/${record.token}` : `${req.nextUrl.origin}/verify`;
    const qrDataUrl = await generateVerificationQRCode(verifyUrl);

    const rowsHtml = record.values
      .map(
        (v) => `
        <tr>
          <td>${esc(v.parameter_name)}</td>
          <td><strong>${esc(v.value)}</strong> ${esc(v.unit)}</td>
          <td>${esc(v.reference_range_text || '—')}</td>
          <td class="flag-${esc(v.flag)}">${esc(v.flag.toUpperCase())}</td>
        </tr>`
      )
      .join('');

    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${esc(record.test_name)} — ${esc(record.booking_ref)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #18181b; max-width: 820px; margin: 32px auto; padding: 24px; }
    .hdr { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #512C7A; padding-bottom: 16px; }
    .lab { font-size: 20px; font-weight: 800; color: #512C7A; }
    .meta { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px 24px; margin: 20px 0; font-size: 13px; background: #faf7fc; padding: 14px; border-radius: 10px; }
    table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 13px; }
    th, td { border-bottom: 1px solid #e4e4e7; padding: 10px 8px; text-align: left; }
    th { font-size: 11px; text-transform: uppercase; color: #71717a; }
    .flag-critical { color: #dc2626; font-weight: 800; }
    .flag-abnormal { color: #d97706; font-weight: 700; }
    .flag-normal { color: #059669; font-weight: 600; }
    .ftr { margin-top: 28px; display: flex; justify-content: space-between; align-items: center; border-top: 1px solid #e4e4e7; padding-top: 16px; font-size: 12px; }
    @media print { .no-print { display: none; } body { margin: 0; } }
  </style>
</head>
<body>
  <div class="no-print" style="margin-bottom: 16px; text-align: right;">
    <button onclick="window.print()" style="padding: 8px 16px; background: #512C7A; color: #fff; border: 0; border-radius: 999px; cursor: pointer; font-weight: 700;">Print / Save PDF</button>
  </div>
  <div class="hdr">
    <div>
      <div class="lab">${esc(lab.name)}</div>
      <div style="font-size:12px;color:#52525b;">${esc(lab.address)}, ${esc(lab.lga)}, ${esc(lab.state)}</div>
      <div style="font-size:11px;color:#52525b;">MLSCN Reg: ${esc(lab.mlscnNumber)} · Tel: ${esc(lab.phone)}</div>
    </div>
    <div style="text-align:right;">
      <div style="font-size:11px;text-transform:uppercase;color:#71717a;">${esc(messages.clinicalReportHeader)}</div>
      <div style="font-weight:700;font-size:14px;">${esc(record.test_name)} (${esc(record.test_code)})</div>
      <div style="font-size:11px;color:#512C7A;">Status: ${esc(record.status.toUpperCase())} · v${record.version_number} · ${esc(lab.unitSystem)} Units</div>
    </div>
  </div>
  <div class="meta">
    <div><strong>Patient:</strong> ${esc(record.patient_name)} (${esc(record.patient_sex)})</div>
    <div><strong>Booking Ref:</strong> ${esc(record.booking_ref)}</div>
    <div><strong>Specimen Barcode:</strong> ${esc(record.sample_barcode || 'N/A')}</div>
    <div><strong>Signed At (${esc(lab.timezone)}):</strong> ${esc(signedAtFormatted)}</div>
  </div>
  <table>
    <thead><tr><th>Parameter</th><th>Result</th><th>Reference Interval</th><th>Flag</th></tr></thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  ${record.clinical_notes ? `<p style="margin-top:16px;font-size:12px;"><strong>Clinical Notes:</strong> ${esc(record.clinical_notes)}</p>` : ''}
  <p style="margin-top:12px;font-size:11px;color:#52525b;">${esc(messages.medicalDisclaimer)}</p>
  <div class="ftr">
    <div>
      <div><strong>${esc(messages.authorizedReleaseLabel)}:</strong> ${esc(record.approver_name)}</div>
      <div>${esc(lab.regulatoryBody || marketConfig.regulatoryConfig.bodyCode)} Licence: ${esc(record.approver_license_number)}</div>
      <div style="font-family:monospace;font-size:10px;color:#71717a;margin-top:6px;">SHA-256: ${esc(record.pdf_sha256_hash)}</div>
      <div style="font-size:10px;color:#71717a;">Verify via DamsX Health Technology: ${esc(verifyUrl)}</div>
    </div>
    <img src="${qrDataUrl}" alt="Verification QR" width="96" height="96" />
  </div>
</body>
</html>`;

    return new NextResponse(html, {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' }
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to render report' }, { status: 500 });
  }
}
