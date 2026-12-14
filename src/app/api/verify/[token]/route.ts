import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '../../../../db/client';
import { ensureDemoBootstrapped } from '../../../../db/bootstrap';
import {
  getPlatformKeyPair,
  maskPatientName,
  verifyDocumentSignature
} from '../../../../modules/results/crypto';

export async function GET(
  _req: NextRequest,
  context: { params: { token: string } }
) {
  try {
    const rawToken = decodeURIComponent(context.params.token || '').trim();
    if (!rawToken) {
      return NextResponse.json({ status: 'not_found', error: 'Verification token is required' }, { status: 400 });
    }

    const db = await getDb();
    await ensureDemoBootstrapped(db);

    const tokenRes = await db.query<{
      token: string;
      token_status: 'valid' | 'superseded' | 'revoked';
      superseded_by_token: string | null;
      result_id: string;
      result_status: string;
      approver_name: string | null;
      approver_license_number: string | null;
      pdf_sha256_hash: string | null;
      signed_at: string | null;
      lab_name: string;
      lab_slug: string;
      mlscn_number: string;
      lab_verification_status: string;
      is_seed_demo: boolean;
      test_name: string;
      test_code: string;
      patient_name: string;
      patient_sex: string;
      patient_dob: string;
    }>(
      `SELECT
         vt.token,
         vt.status AS token_status,
         vt.superseded_by_token,
         r.id AS result_id,
         r.status AS result_status,
         r.approver_name,
         r.approver_license_number,
         r.pdf_sha256_hash,
         r.signed_at,
         l.name AS lab_name,
         l.slug AS lab_slug,
         l.mlscn_number,
         l.verification_status AS lab_verification_status,
         COALESCE(l.is_seed_demo, false) AS is_seed_demo,
         t.name AS test_name,
         t.code AS test_code,
         u.full_name AS patient_name,
         p.sex AS patient_sex,
         p.date_of_birth::text AS patient_dob
       FROM verification_tokens vt
       JOIN results r ON r.id = vt.result_id
       JOIN labs l ON l.id = r.lab_id
       JOIN tests t ON t.id = r.test_id
       JOIN patients p ON p.id = r.patient_id
       JOIN users u ON u.id = p.user_id
       WHERE vt.token = $1
       LIMIT 1`,
      [rawToken]
    );

    const row = tokenRes.rows[0];
    if (!row) {
      return NextResponse.json({ status: 'not_found', token: rawToken }, { status: 404 });
    }

    const valuesRes = await db.query<{
      parameter_name: string;
      value: string;
      unit: string | null;
      flag: string;
      reference_range_text: string | null;
    }>(
      `SELECT parameter_name, value, unit, flag, reference_range_text
       FROM result_values
       WHERE result_id = $1
       ORDER BY created_at ASC`,
      [row.result_id]
    );

    const sigRes = await db.query<{
      key_id: string;
      algorithm: string;
      signature_hex: string;
      pdf_hash_hex: string;
      signed_at: string;
      public_key_pem: string | null;
    }>(
      `SELECT rs.key_id, rs.algorithm, rs.signature_hex, rs.pdf_hash_hex, rs.signed_at, sk.public_key_pem
       FROM result_signatures rs
       LEFT JOIN signing_keys sk ON sk.key_id = rs.key_id
       WHERE rs.result_id = $1
       ORDER BY rs.signed_at DESC
       LIMIT 1`,
      [row.result_id]
    );

    const sig = sigRes.rows[0];
    let signatureVerified = false;
    if (sig && row.pdf_sha256_hash && sig.pdf_hash_hex === row.pdf_sha256_hash) {
      const pubKey = sig.public_key_pem || getPlatformKeyPair().publicKeyPem;
      signatureVerified = verifyDocumentSignature(sig.pdf_hash_hex, sig.signature_hex, pubKey);
    }

    // Approximate age in years without revealing exact birth date PHI
    const birthYear = parseInt((row.patient_dob || '').slice(0, 4), 10);
    const ageYears = Number.isFinite(birthYear) ? new Date().getFullYear() - birthYear : null;

    let finalStatus: 'valid' | 'superseded' | 'revoked' | 'integrity_failed' = row.token_status;
    if (row.token_status === 'valid' && !signatureVerified) {
      finalStatus = 'integrity_failed';
    }

    return NextResponse.json({
      status: finalStatus,
      token: row.token,
      supersededByToken: row.superseded_by_token,
      signatureVerified,
      isDemoRecord: row.is_seed_demo,
      laboratory: {
        name: row.lab_name,
        slug: row.lab_slug,
        mlscnNumber: row.mlscn_number,
        verificationStatus: row.lab_verification_status
      },
      approver: {
        name: row.approver_name,
        licenseNumber: row.approver_license_number
      },
      patientMasked: {
        initials: maskPatientName(row.patient_name),
        sex: row.patient_sex,
        ageYears
      },
      report: {
        testName: row.test_name,
        testCode: row.test_code,
        issuedAt: row.signed_at,
        parameters: valuesRes.rows.map((v) => ({
          parameterName: v.parameter_name,
          value: v.value,
          unit: v.unit,
          flag: v.flag,
          referenceRange: v.reference_range_text
        }))
      },
      cryptography: sig
        ? {
            algorithm: sig.algorithm,
            keyId: sig.key_id,
            documentSha256: sig.pdf_hash_hex,
            signedAt: sig.signed_at
          }
        : null
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Verification lookup failed' }, { status: 500 });
  }
}
