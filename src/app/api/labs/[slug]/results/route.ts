import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withTenantContext } from '@/db/rls';
import { resolveTenantAccess } from '@/modules/tenancy/service';
import { recordAuditLog } from '@/modules/audit/logger';
import { getClientIp } from '@/modules/security/rate-limit';

export function evaluateResultFlag(
  valueStr: string,
  numericVal: number | null,
  explicitFlag: 'normal' | 'abnormal' | 'critical' | undefined,
  refRange?: {
    low_value: string | null;
    high_value: string | null;
    critical_low: string | null;
    critical_high: string | null;
  }
): 'normal' | 'abnormal' | 'critical' {
  if (explicitFlag === 'critical') return 'critical';

  const parsedNum =
    numericVal !== null && Number.isFinite(numericVal)
      ? numericVal
      : /^-?\d+(\.\d+)?$/.test(valueStr.trim())
        ? Number(valueStr.trim())
        : null;

  if (parsedNum !== null && refRange) {
    const critLow = refRange.critical_low !== null ? Number(refRange.critical_low) : null;
    const critHigh = refRange.critical_high !== null ? Number(refRange.critical_high) : null;
    if ((critLow !== null && parsedNum <= critLow) || (critHigh !== null && parsedNum >= critHigh)) {
      return 'critical';
    }
    const low = refRange.low_value !== null ? Number(refRange.low_value) : null;
    const high = refRange.high_value !== null ? Number(refRange.high_value) : null;
    if ((low !== null && parsedNum < low) || (high !== null && parsedNum > high)) {
      return 'abnormal';
    }
  }

  return explicitFlag || 'normal';
}

export async function GET(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:results.read');
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, isPlatformAdmin } = access;
  const { searchParams } = new URL(req.url);
  const statusFilter = searchParams.get('status')?.trim();
  const flagFilter = searchParams.get('flag')?.trim();
  const q = searchParams.get('q')?.trim();

  try {
    const data = await withTenantContext(
      db,
      isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
      async (scopedDb) => {
        const filters: string[] = ['r.lab_id = $1'];
        const params: any[] = [lab.id];

        if (statusFilter && statusFilter !== 'ALL') {
          params.push(statusFilter);
          filters.push(`r.status = $${params.length}`);
        }
        if (flagFilter === 'critical') {
          filters.push('COALESCE(r.critical_flag, false) = true');
        }
        if (q) {
          params.push(`%${q}%`);
          filters.push(`(b.reference ILIKE $${params.length} OR u.full_name ILIKE $${params.length} OR t.name ILIKE $${params.length} OR t.code ILIKE $${params.length})`);
        }

        const resultsRes = await scopedDb.query<{
          id: string;
          booking_id: string;
          booking_ref: string;
          sample_id: string | null;
          sample_barcode: string | null;
          test_id: string;
          test_code: string;
          test_name: string;
          result_type: string;
          patient_name: string;
          patient_sex: string;
          status: string;
          version_number: number;
          critical_flag: boolean;
          clinical_notes: string | null;
          validation_notes: string | null;
          scientist_name: string | null;
          validated_by_name: string | null;
          validated_at: string | null;
          approver_name: string | null;
          approver_license_number: string | null;
          signed_at: string | null;
          released_at: string | null;
          verification_token: string | null;
          created_at: string;
        }>(
          `SELECT
             r.id, r.booking_id, b.reference AS booking_ref,
             r.sample_id, s.sample_barcode,
             r.test_id, t.code AS test_code, t.name AS test_name,
             COALESCE(r.result_type, t.result_type, 'numerical') AS result_type,
             u.full_name AS patient_name, pt.sex AS patient_sex,
             r.status, r.version_number, COALESCE(r.critical_flag, false) AS critical_flag,
             r.clinical_notes, r.validation_notes,
             sci.full_name AS scientist_name,
             val.full_name AS validated_by_name, r.validated_at,
             r.approver_name, r.approver_license_number, r.signed_at, r.released_at,
             vt.token AS verification_token, r.created_at
           FROM results r
           JOIN bookings b ON b.id = r.booking_id
           JOIN patients pt ON pt.id = r.patient_id
           JOIN users u ON u.id = pt.user_id
           JOIN tests t ON t.id = r.test_id
           LEFT JOIN samples s ON s.id = r.sample_id
           LEFT JOIN users sci ON sci.id = r.scientist_id
           LEFT JOIN users val ON val.id = r.validated_by
           LEFT JOIN LATERAL (
             SELECT token FROM verification_tokens
             WHERE result_id = r.id AND status = 'valid'
             ORDER BY created_at DESC LIMIT 1
           ) vt ON true
           WHERE ${filters.join(' AND ')}
           ORDER BY COALESCE(r.critical_flag, false) DESC, r.created_at DESC
           LIMIT 100`,
          params
        );

        const resultIds = resultsRes.rows.map((r) => r.id);
        const valuesMap = new Map<string, any[]>();
        if (resultIds.length > 0) {
          const valRes = await scopedDb.query<{
            id: string;
            result_id: string;
            parameter_name: string;
            value: string;
            numeric_value: string | null;
            unit: string | null;
            flag: string;
            reference_range_text: string | null;
          }>(
            `SELECT id, result_id, parameter_name, value, numeric_value::text, unit, flag, reference_range_text
             FROM result_values
             WHERE result_id = ANY($1::uuid[])
             ORDER BY created_at ASC`,
            [resultIds]
          );
          for (const v of valRes.rows) {
            const arr = valuesMap.get(v.result_id) || [];
            arr.push({
              id: v.id,
              parameterName: v.parameter_name,
              value: v.value,
              numericValue: v.numeric_value !== null ? Number(v.numeric_value) : null,
              unit: v.unit,
              flag: v.flag,
              referenceRangeText: v.reference_range_text
            });
            valuesMap.set(v.result_id, arr);
          }
        }

        // Load reference ranges for lab tests to assist result entry
        const rrRes = await scopedDb.query<{
          test_id: string;
          parameter_name: string;
          low_value: string | null;
          high_value: string | null;
          critical_low: string | null;
          critical_high: string | null;
          unit: string | null;
          sex: string;
          text_reference: string | null;
        }>(
          `SELECT test_id, parameter_name, low_value::text, high_value::text,
                  critical_low::text, critical_high::text, unit, sex, text_reference
           FROM reference_ranges
           WHERE lab_id = $1`,
          [lab.id]
        );
        const rrByTest = new Map<string, any[]>();
        for (const rr of rrRes.rows) {
          const list = rrByTest.get(rr.test_id) || [];
          const rangeText =
            rr.text_reference ||
            (rr.low_value !== null && rr.high_value !== null
              ? `${rr.low_value} - ${rr.high_value}${rr.unit ? ` ${rr.unit}` : ''}`
              : rr.high_value !== null
                ? `< ${rr.high_value}${rr.unit ? ` ${rr.unit}` : ''}`
                : '');
          list.push({
            parameterName: rr.parameter_name,
            lowValue: rr.low_value !== null ? Number(rr.low_value) : null,
            highValue: rr.high_value !== null ? Number(rr.high_value) : null,
            criticalLow: rr.critical_low !== null ? Number(rr.critical_low) : null,
            criticalHigh: rr.critical_high !== null ? Number(rr.critical_high) : null,
            unit: rr.unit,
            sex: rr.sex,
            rangeText
          });
          rrByTest.set(rr.test_id, list);
        }

        // Ordered booking items that don't have a result entry yet
        const pendingOrdersRes = await scopedDb.query<{
          booking_id: string;
          booking_ref: string;
          booking_status: string;
          patient_name: string;
          patient_sex: string;
          test_id: string;
          test_code: string;
          test_name: string;
          result_type: string;
          sample_id: string | null;
          sample_barcode: string | null;
        }>(
          `SELECT b.id AS booking_id, b.reference AS booking_ref, b.status AS booking_status,
                  u.full_name AS patient_name, pt.sex AS patient_sex,
                  t.id AS test_id, t.code AS test_code, t.name AS test_name,
                  COALESCE(t.result_type, 'numerical') AS result_type,
                  s.id AS sample_id, s.sample_barcode
           FROM booking_items bi
           JOIN bookings b ON b.id = bi.booking_id
           JOIN patients pt ON pt.id = b.patient_id
           JOIN users u ON u.id = pt.user_id
           JOIN tests t ON t.id = bi.test_id
           LEFT JOIN LATERAL (
             SELECT id, sample_barcode FROM samples
             WHERE booking_id = b.id AND current_stage NOT IN ('rejected', 'recollection_requested')
             ORDER BY created_at DESC LIMIT 1
           ) s ON true
           LEFT JOIN results r ON r.booking_id = b.id AND r.test_id = bi.test_id
           WHERE bi.lab_id = $1
             AND b.status != 'cancelled'
             AND r.id IS NULL
           ORDER BY b.created_at DESC
           LIMIT 40`,
          [lab.id]
        );

        return {
          results: resultsRes.rows.map((r) => ({
            id: r.id,
            bookingId: r.booking_id,
            bookingReference: r.booking_ref,
            sampleId: r.sample_id,
            sampleBarcode: r.sample_barcode,
            testId: r.test_id,
            testCode: r.test_code,
            testName: r.test_name,
            resultType: r.result_type,
            patientName: r.patient_name,
            patientSex: r.patient_sex,
            status: r.status,
            versionNumber: r.version_number,
            criticalFlag: r.critical_flag,
            clinicalNotes: r.clinical_notes,
            validationNotes: r.validation_notes,
            scientistName: r.scientist_name,
            validatedByName: r.validated_by_name,
            validatedAt: r.validated_at,
            approverName: r.approver_name,
            approverLicenseNumber: r.approver_license_number,
            signedAt: r.signed_at,
            releasedAt: r.released_at,
            verificationToken: r.verification_token,
            values: valuesMap.get(r.id) || [],
            expectedRanges: rrByTest.get(r.test_id) || [],
            createdAt: r.created_at
          })),
          pendingOrders: pendingOrdersRes.rows.map((p) => ({
            bookingId: p.booking_id,
            bookingReference: p.booking_ref,
            bookingStatus: p.booking_status,
            patientName: p.patient_name,
            patientSex: p.patient_sex,
            testId: p.test_id,
            testCode: p.test_code,
            testName: p.test_name,
            resultType: p.result_type,
            sampleId: p.sample_id,
            sampleBarcode: p.sample_barcode,
            expectedRanges: rrByTest.get(p.test_id) || []
          }))
        };
      }
    );

    return NextResponse.json(data);
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to load laboratory results' }, { status: 500 });
  }
}

export const ResultValueInputSchema = z.object({
  parameterName: z.string().trim().min(1).max(150),
  value: z.string().trim().min(1).max(100),
  numericValue: z.number().nullable().optional(),
  unit: z.string().trim().max(50).optional().nullable(),
  flag: z.enum(['normal', 'abnormal', 'critical']).optional(),
  referenceRangeText: z.string().trim().max(150).optional().nullable()
});

const EnterResultSchema = z.object({
  bookingId: z.string().uuid(),
  testId: z.string().uuid(),
  sampleId: z.string().uuid().optional().nullable(),
  clinicalNotes: z.string().trim().max(600).optional(),
  values: z.array(ResultValueInputSchema).min(1, 'At least one measured parameter value is required')
});

export async function POST(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:results.enter');
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, user, membership, isPlatformAdmin } = access;
  const ip = getClientIp(req);

  try {
    const json = await req.json().catch(() => null);
    const parsed = EnterResultSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid result entry payload' },
        { status: 400 }
      );
    }

    const d = parsed.data;

    const outcome = await withTenantContext(
      db,
      isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
      async (scopedDb) => {
        const bRes = await scopedDb.query<{
          id: string;
          reference: string;
          patient_id: string;
          patient_sex: string;
          status: string;
        }>(
          `SELECT b.id, b.reference, b.patient_id, pt.sex AS patient_sex, b.status
           FROM bookings b
           JOIN patients pt ON pt.id = b.patient_id
           WHERE b.id = $1 AND b.lab_id = $2
           LIMIT 1`,
          [d.bookingId, lab.id]
        );
        const booking = bRes.rows[0];
        if (!booking) return { errorStatus: 404, error: 'Booking not found in this laboratory' } as const;
        if (booking.status === 'cancelled') {
          return { errorStatus: 400, error: 'Cannot enter results for a cancelled booking' } as const;
        }

        const tRes = await scopedDb.query<{ id: string; code: string; name: string; result_type: string }>(
          `SELECT id, code, name, COALESCE(result_type, 'numerical') AS result_type
           FROM tests WHERE id = $1 AND lab_id = $2 LIMIT 1`,
          [d.testId, lab.id]
        );
        const test = tRes.rows[0];
        if (!test) return { errorStatus: 404, error: 'Test not found in this laboratory' } as const;

        if (d.sampleId) {
          const sCheck = await scopedDb.query('SELECT id FROM samples WHERE id = $1 AND lab_id = $2', [d.sampleId, lab.id]);
          if (!sCheck.rows[0]) {
            return { errorStatus: 400, error: 'Specimen does not belong to this laboratory' } as const;
          }
        }

        const existingRes = await scopedDb.query<{ id: string; status: string }>(
          'SELECT id, status FROM results WHERE booking_id = $1 AND test_id = $2 AND lab_id = $3 LIMIT 1',
          [d.bookingId, d.testId, lab.id]
        );
        if (existingRes.rows[0] && ['approved', 'amended'].includes(existingRes.rows[0].status)) {
          return {
            errorStatus: 400,
            error: 'Result has already been authorized and released. Use the Amendment workflow to issue a revision.'
          } as const;
        }

        // Load reference ranges for automatic normal/abnormal/critical flagging
        const rrRes = await scopedDb.query<{
          parameter_name: string;
          low_value: string | null;
          high_value: string | null;
          critical_low: string | null;
          critical_high: string | null;
          unit: string | null;
          sex: string;
          text_reference: string | null;
        }>(
          `SELECT parameter_name, low_value::text, high_value::text,
                  critical_low::text, critical_high::text, unit, sex, text_reference
           FROM reference_ranges
           WHERE test_id = $1 AND lab_id = $2`,
          [d.testId, lab.id]
        );

        const evaluatedValues = d.values.map((v) => {
          const matchedRange =
            rrRes.rows.find(
              (rr) =>
                rr.parameter_name.toLowerCase() === v.parameterName.toLowerCase() &&
                (rr.sex === booking.patient_sex || rr.sex === 'all')
            ) ||
            rrRes.rows.find((rr) => rr.parameter_name.toLowerCase() === v.parameterName.toLowerCase());

          const numVal =
            v.numericValue !== undefined
              ? v.numericValue
              : /^-?\d+(\.\d+)?$/.test(v.value.trim())
                ? Number(v.value.trim())
                : null;

          const flag = evaluateResultFlag(v.value, numVal, v.flag, matchedRange);
          const refText =
            v.referenceRangeText ||
            matchedRange?.text_reference ||
            (matchedRange?.low_value !== null && matchedRange?.high_value !== null && matchedRange
              ? `${matchedRange.low_value} - ${matchedRange.high_value}${matchedRange.unit ? ` ${matchedRange.unit}` : ''}`
              : null);

          return {
            parameterName: v.parameterName,
            value: v.value,
            numericValue: numVal,
            unit: v.unit || matchedRange?.unit || null,
            flag,
            referenceRangeText: refText
          };
        });

        const hasCritical = evaluatedValues.some((v) => v.flag === 'critical');

        let resultId: string;
        if (existingRes.rows[0]) {
          resultId = existingRes.rows[0].id;
          await scopedDb.query(
            `UPDATE results
             SET scientist_id = $2,
                 sample_id = COALESCE($3, sample_id),
                 status = 'draft',
                 clinical_notes = COALESCE($4, clinical_notes),
                 critical_flag = $5,
                 entered_at = CURRENT_TIMESTAMP,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1`,
            [resultId, user.id, d.sampleId ?? null, d.clinicalNotes || null, hasCritical]
          );
          await scopedDb.query('DELETE FROM result_values WHERE result_id = $1 AND lab_id = $2', [resultId, lab.id]);
        } else {
          const ins = await scopedDb.query<{ id: string }>(
            `INSERT INTO results (
               lab_id, booking_id, patient_id, test_id, sample_id,
               scientist_id, status, result_type, clinical_notes, critical_flag, entered_at
             )
             VALUES ($1, $2, $3, $4, $5, $6, 'draft', $7, $8, $9, CURRENT_TIMESTAMP)
             RETURNING id`,
            [
              lab.id,
              booking.id,
              booking.patient_id,
              test.id,
              d.sampleId ?? null,
              user.id,
              test.result_type,
              d.clinicalNotes || null,
              hasCritical
            ]
          );
          resultId = ins.rows[0].id;
        }

        for (const ev of evaluatedValues) {
          await scopedDb.query(
            `INSERT INTO result_values (
               lab_id, result_id, parameter_name, value, numeric_value, unit, flag, reference_range_text
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [lab.id, resultId, ev.parameterName, ev.value, ev.numericValue, ev.unit, ev.flag, ev.referenceRangeText]
          );
        }

        if (d.sampleId) {
          await scopedDb.query(
            `UPDATE samples
             SET current_stage = CASE WHEN current_stage IN ('registered', 'collected', 'received', 'received_at_lab', 'processing') THEN 'completed' ELSE current_stage END,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1 AND lab_id = $2`,
            [d.sampleId, lab.id]
          );
          await scopedDb.query(
            `INSERT INTO sample_events (lab_id, sample_id, stage, actor_id, actor_name, notes)
             VALUES ($1, $2, 'completed', $3, $4, $5)`,
            [lab.id, d.sampleId, user.id, user.fullName, `Draft results entered for ${test.code}; awaiting validation`]
          );
        }

        return {
          errorStatus: null,
          resultId,
          bookingRef: booking.reference,
          testCode: test.code,
          hasCritical,
          evaluatedValues
        } as const;
      }
    );

    if (outcome.errorStatus) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.errorStatus });
    }

    await recordAuditLog(db, {
      labId: lab.id,
      actorId: user.id,
      actorRole: membership?.subRole || user.role,
      action: outcome.hasCritical ? 'RESULT_DRAFT_CRITICAL' : 'RESULT_ENTERED',
      entityType: 'result',
      entityId: outcome.resultId,
      description: `Entered draft results for ${outcome.testCode} on ${outcome.bookingRef} (critical=${outcome.hasCritical})`,
      ipAddress: ip
    });

    return NextResponse.json(
      {
        result: {
          id: outcome.resultId,
          status: 'draft',
          criticalFlag: outcome.hasCritical,
          values: outcome.evaluatedValues
        }
      },
      { status: 201 }
    );
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to save draft result' }, { status: 500 });
  }
}
