import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db/client';
import { ensureDemoBootstrapped } from '@/db/bootstrap';
import { withTenantContext } from '@/db/rls';
import { requireAuth } from '@/modules/auth/session';

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req, ['patient', 'platform_admin']);
    if (auth.errorResponse || !auth.user) return auth.errorResponse!;

    const db = await getDb();
    await ensureDemoBootstrapped(db);

    // Load patient profile
    const patientRes = await db.query<{
      id: string;
      date_of_birth: string;
      sex: string;
      blood_group: string | null;
      genotype: string | null;
      address: string | null;
      state: string | null;
      lga: string | null;
    }>(
      `SELECT id, date_of_birth::text AS date_of_birth, sex, blood_group, genotype, address, state, lga
       FROM patients
       WHERE user_id = $1
       LIMIT 1`,
      [auth.user.id]
    );

    const patient = patientRes.rows[0];
    if (!patient) {
      return NextResponse.json({
        profile: {
          fullName: auth.user.fullName,
          email: auth.user.email,
          phone: auth.user.phone
        },
        dependents: [],
        bookings: [],
        results: [],
        glucoseTrends: [],
        notifications: []
      });
    }

    const dependentsRes = await db.query<{
      id: string;
      full_name: string;
      relationship: string;
      date_of_birth: string;
      sex: string;
      blood_group: string | null;
      genotype: string | null;
    }>(
      `SELECT id, full_name, relationship, date_of_birth::text AS date_of_birth, sex, blood_group, genotype
       FROM dependents
       WHERE primary_patient_id = $1
       ORDER BY created_at ASC`,
      [patient.id]
    );

    const { bookings, results } = await withTenantContext(db, { isPlatformAdmin: true }, async (adminDb) => {
      const bRes = await adminDb.query<{
        id: string;
        reference: string;
        lab_name: string;
        lab_slug: string;
        collection_type: string;
        status: string;
        payment_status: string;
        payment_method: string;
        scheduled_date: string;
        scheduled_slot: string;
        collection_address: string | null;
        total_kobo: number;
      }>(
        `SELECT b.id, b.reference, l.name AS lab_name, l.slug AS lab_slug,
                b.collection_type, b.status, COALESCE(b.payment_status, 'unpaid') AS payment_status,
                COALESCE(b.payment_method, 'paystack') AS payment_method,
                b.scheduled_date::text AS scheduled_date, b.scheduled_slot,
                b.collection_address, b.total_kobo
         FROM bookings b
         JOIN labs l ON l.id = b.lab_id
         WHERE b.patient_id = $1
         ORDER BY b.scheduled_date DESC, b.created_at DESC`,
        [patient.id]
      );

      // Only expose signed/approved results to patient portal (strict clinical release isolation)
      const rRes = await adminDb.query<{
        id: string;
        test_name: string;
        test_code: string;
        lab_name: string;
        approver_name: string | null;
        approver_license_number: string | null;
        signed_at: string | null;
        verification_token: string | null;
        parameter_name: string | null;
        value: string | null;
        numeric_value: string | null;
        unit: string | null;
        flag: string | null;
        reference_range_text: string | null;
      }>(
        `SELECT r.id, t.name AS test_name, t.code AS test_code, l.name AS lab_name,
                r.approver_name, r.approver_license_number, r.signed_at,
                vt.token AS verification_token,
                rv.parameter_name, rv.value, rv.numeric_value::text AS numeric_value,
                rv.unit, rv.flag, rv.reference_range_text
         FROM results r
         JOIN tests t ON t.id = r.test_id
         JOIN labs l ON l.id = r.lab_id
         LEFT JOIN LATERAL (
           SELECT token FROM verification_tokens
           WHERE result_id = r.id AND status = 'valid'
           ORDER BY created_at DESC LIMIT 1
         ) vt ON true
         LEFT JOIN LATERAL (
           SELECT parameter_name, value, numeric_value, unit, flag, reference_range_text
           FROM result_values
           WHERE result_id = r.id
           ORDER BY created_at ASC LIMIT 1
         ) rv ON true
         WHERE r.patient_id = $1 AND r.status IN ('approved', 'amended')
         ORDER BY r.signed_at DESC NULLS LAST, r.created_at DESC`,
        [patient.id]
      );

      return { bookings: bRes.rows, results: rRes.rows };
    });

    const notificationsRes = await db.query<{
      id: string;
      event: string;
      title: string;
      message: string;
      is_read: boolean;
      created_at: string;
    }>(
      `SELECT id, event, title, message, is_read, created_at
       FROM notifications
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 20`,
      [auth.user.id]
    );

    const birthYear = parseInt((patient.date_of_birth || '').slice(0, 4), 10);
    const ageYears = Number.isFinite(birthYear) ? new Date().getFullYear() - birthYear : null;

    const glucoseTrends = results
      .filter((r) => r.test_code === 'FBS' && r.numeric_value !== null)
      .map((r) => ({
        date: r.signed_at ? new Date(r.signed_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Recent',
        value: Number(r.numeric_value),
        flag: r.flag || 'normal',
        lab: r.lab_name,
        referenceRange: r.reference_range_text || '70 - 99 mg/dL'
      }))
      .reverse();

    return NextResponse.json({
      profile: {
        id: patient.id,
        fullName: auth.user.fullName,
        email: auth.user.email,
        phone: auth.user.phone,
        sex: patient.sex,
        ageYears,
        bloodGroup: patient.blood_group,
        genotype: patient.genotype,
        address: patient.address,
        state: patient.state,
        lga: patient.lga
      },
      dependents: dependentsRes.rows.map((d) => ({
        id: d.id,
        fullName: d.full_name,
        relationship: d.relationship,
        dateOfBirth: d.date_of_birth,
        sex: d.sex,
        bloodGroup: d.blood_group,
        genotype: d.genotype
      })),
      bookings: bookings.map((b) => ({
        id: b.id,
        reference: b.reference,
        labName: b.lab_name,
        labSlug: b.lab_slug,
        collectionType: b.collection_type,
        status: b.status,
        paymentStatus: b.payment_status,
        paymentMethod: b.payment_method,
        scheduledDate: b.scheduled_date,
        scheduledSlot: b.scheduled_slot,
        collectionAddress: b.collection_address,
        totalKobo: b.total_kobo
      })),
      results: results.map((r) => ({
        id: r.id,
        testName: r.test_name,
        testCode: r.test_code,
        labName: r.lab_name,
        approver: r.approver_name
          ? `${r.approver_name}${r.approver_license_number ? ` (${r.approver_license_number})` : ''}`
          : 'Verified MLSCN Approver',
        issuedAt: r.signed_at
          ? new Date(r.signed_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
          : 'Pending',
        token: r.verification_token,
        parameterName: r.parameter_name || r.test_name,
        value: r.value ? `${r.value}${r.unit ? ` ${r.unit}` : ''}` : 'Recorded',
        flag: r.flag || 'normal',
        referenceRange: r.reference_range_text || 'See lab report'
      })),
      glucoseTrends,
      notifications: notificationsRes.rows
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to load patient dashboard' }, { status: 500 });
  }
}
