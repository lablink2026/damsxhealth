import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withTenantContext } from '@/db/rls';
import { resolveTenantAccess } from '@/modules/tenancy/service';
import { getNotificationProvider } from '@/modules/notifications';
import { recordAuditLog } from '@/modules/audit/logger';
import { getClientIp } from '@/modules/security/rate-limit';
import {
  computeDocumentHash,
  ensureSigningKeyRegistered,
  generateVerificationToken,
  signDocumentHash
} from '@/modules/results/crypto';
import { evaluateResultFlag, ResultValueInputSchema } from '../route';

const ResultWorkflowSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('update_draft'),
    clinicalNotes: z.string().trim().max(600).optional(),
    values: z.array(ResultValueInputSchema).min(1)
  }),
  z.object({
    action: z.literal('validate'),
    validationNotes: z.string().trim().max(400).optional()
  }),
  z.object({
    action: z.literal('release'),
    clinicalNotes: z.string().trim().max(600).optional()
  }),
  z.object({
    action: z.literal('amend'),
    reason: z.string().trim().min(5, 'Amendment reason is required').max(400),
    clinicalNotes: z.string().trim().max(600).optional(),
    values: z.array(ResultValueInputSchema).min(1)
  })
]);

export async function PATCH(
  req: NextRequest,
  context: { params: { slug: string; resultId: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug);
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, user, membership, permissions, isPlatformAdmin } = access;
  const hasPerm = (p: Parameters<typeof permissions.includes>[0]) =>
    isPlatformAdmin || permissions.includes(p);

  try {
    const json = await req.json().catch(() => null);
    const parsed = ResultWorkflowSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid result workflow payload' },
        { status: 400 }
      );
    }

    const d = parsed.data;

    if (d.action === 'update_draft' && !hasPerm('lab:results.enter')) {
      return NextResponse.json({ error: 'Permission denied: lab:results.enter required' }, { status: 403 });
    }
    if (d.action === 'validate' && !hasPerm('lab:results.validate')) {
      return NextResponse.json(
        { error: 'Permission denied: QA validation privilege (lab:results.validate) required' },
        { status: 403 }
      );
    }
    if ((d.action === 'release' || d.action === 'amend') && !hasPerm('lab:results.release')) {
      return NextResponse.json(
        { error: 'Permission denied: Authorised signatory privilege (lab:results.release) required' },
        { status: 403 }
      );
    }

    const ip = getClientIp(req);
    if (d.action === 'release' || d.action === 'amend') {
      await ensureSigningKeyRegistered(db);
    }

    const outcome = await withTenantContext(
      db,
      isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
      async (scopedDb) => {
        const rRes = await scopedDb.query<{
          id: string;
          booking_id: string;
          booking_ref: string;
          sample_id: string | null;
          patient_id: string;
          patient_user_id: string;
          patient_name: string;
          patient_email: string | null;
          patient_phone: string | null;
          patient_sex: string;
          test_id: string;
          test_code: string;
          test_name: string;
          status: string;
          version_number: number;
          clinical_notes: string | null;
        }>(
          `SELECT r.id, r.booking_id, b.reference AS booking_ref, r.sample_id,
                  r.patient_id, pt.user_id AS patient_user_id, u.full_name AS patient_name,
                  u.email AS patient_email, u.phone AS patient_phone, pt.sex AS patient_sex,
                  r.test_id, t.code AS test_code, t.name AS test_name,
                  r.status, r.version_number, r.clinical_notes
           FROM results r
           JOIN bookings b ON b.id = r.booking_id
           JOIN patients pt ON pt.id = r.patient_id
           JOIN users u ON u.id = pt.user_id
           JOIN tests t ON t.id = r.test_id
           WHERE r.id = $1 AND r.lab_id = $2
           FOR UPDATE`,
          [context.params.resultId, lab.id]
        );

        const row = rRes.rows[0];
        if (!row) {
          return { errorStatus: 404, error: 'Result record not found in this laboratory' } as const;
        }

        // Helper for replacing values with reference-range auto-flagging
        const replaceValues = async (rawValues: z.infer<typeof ResultValueInputSchema>[]) => {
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
             FROM reference_ranges WHERE test_id = $1 AND lab_id = $2`,
            [row.test_id, lab.id]
          );

          await scopedDb.query('DELETE FROM result_values WHERE result_id = $1 AND lab_id = $2', [row.id, lab.id]);

          let criticalFound = false;
          const saved: any[] = [];

          for (const v of rawValues) {
            const matchedRange =
              rrRes.rows.find(
                (rr) =>
                  rr.parameter_name.toLowerCase() === v.parameterName.toLowerCase() &&
                  (rr.sex === row.patient_sex || rr.sex === 'all')
              ) ||
              rrRes.rows.find((rr) => rr.parameter_name.toLowerCase() === v.parameterName.toLowerCase());

            const numVal =
              v.numericValue !== undefined
                ? v.numericValue
                : /^-?\d+(\.\d+)?$/.test(v.value.trim())
                  ? Number(v.value.trim())
                  : null;

            const flag = evaluateResultFlag(v.value, numVal, v.flag, matchedRange);
            if (flag === 'critical') criticalFound = true;

            const refText =
              v.referenceRangeText ||
              matchedRange?.text_reference ||
              (matchedRange?.low_value !== null && matchedRange?.high_value !== null && matchedRange
                ? `${matchedRange.low_value} - ${matchedRange.high_value}${matchedRange.unit ? ` ${matchedRange.unit}` : ''}`
                : null);

            await scopedDb.query(
              `INSERT INTO result_values (
                 lab_id, result_id, parameter_name, value, numeric_value, unit, flag, reference_range_text
               )
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
              [lab.id, row.id, v.parameterName, v.value, numVal, v.unit || matchedRange?.unit || null, flag, refText]
            );
            saved.push({ parameterName: v.parameterName, value: v.value, unit: v.unit || matchedRange?.unit || null, flag, referenceRangeText: refText });
          }

          return { criticalFound, saved };
        };

        if (d.action === 'update_draft') {
          if (['approved', 'amended'].includes(row.status)) {
            return {
              errorStatus: 400,
              error: 'Released results cannot be edited as drafts; use Amendment instead.'
            } as const;
          }
          const { criticalFound } = await replaceValues(d.values);
          await scopedDb.query(
            `UPDATE results
             SET status = 'draft',
                 scientist_id = $2,
                 clinical_notes = COALESCE($3, clinical_notes),
                 critical_flag = $4,
                 entered_at = CURRENT_TIMESTAMP,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1`,
            [row.id, user.id, d.clinicalNotes || null, criticalFound]
          );

          return {
            errorStatus: null,
            status: 'draft',
            verificationToken: null,
            notify: null,
            audit: {
              action: 'RESULT_DRAFT_UPDATED',
              description: `Updated draft result ${row.test_code} for ${row.booking_ref}`
            },
            row
          } as const;
        }

        if (d.action === 'validate') {
          if (['approved', 'amended'].includes(row.status)) {
            return { errorStatus: 400, error: 'Result is already released' } as const;
          }
          const valCountRes = await scopedDb.query<{ cnt: number }>(
            'SELECT COUNT(*)::int AS cnt FROM result_values WHERE result_id = $1',
            [row.id]
          );
          if ((valCountRes.rows[0]?.cnt ?? 0) === 0) {
            return { errorStatus: 400, error: 'Cannot validate an empty result without parameter values' } as const;
          }

          await scopedDb.query(
            `UPDATE results
             SET status = 'reviewed',
                 validated_by = $2,
                 validated_at = CURRENT_TIMESTAMP,
                 validation_notes = COALESCE($3, validation_notes),
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1`,
            [row.id, user.id, d.validationNotes || null]
          );

          if (row.sample_id) {
            await scopedDb.query(
              `UPDATE samples SET current_stage = 'validated', updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
              [row.sample_id]
            );
            await scopedDb.query(
              `INSERT INTO sample_events (lab_id, sample_id, stage, actor_id, actor_name, notes)
               VALUES ($1, $2, 'validated', $3, $4, $5)`,
              [lab.id, row.sample_id, user.id, user.fullName, d.validationNotes || `QA validated ${row.test_code}`]
            );
          }

          return {
            errorStatus: null,
            status: 'reviewed',
            verificationToken: null,
            notify: null,
            audit: {
              action: 'RESULT_VALIDATED',
              description: `Validated result ${row.test_code} for ${row.booking_ref}`
            },
            row
          } as const;
        }

        // release or amend -> cryptographic Ed25519 signing + QR verification token
        if (d.action === 'release' && ['approved', 'amended'].includes(row.status)) {
          return { errorStatus: 400, error: 'Result is already authorized and released' } as const;
        }
        if (d.action === 'amend' && !['approved', 'amended'].includes(row.status)) {
          return { errorStatus: 400, error: 'Only previously released results can be amended' } as const;
        }

        let currentValues: any[] = [];
        let criticalFound = false;

        if (d.action === 'amend') {
          const rep = await replaceValues(d.values);
          currentValues = rep.saved;
          criticalFound = rep.criticalFound;
        } else {
          const rvRes = await scopedDb.query<{
            parameter_name: string;
            value: string;
            unit: string | null;
            flag: string;
            reference_range_text: string | null;
          }>(
            `SELECT parameter_name, value, unit, flag, reference_range_text
             FROM result_values WHERE result_id = $1 ORDER BY created_at ASC`,
            [row.id]
          );
          if (rvRes.rows.length === 0) {
            return { errorStatus: 400, error: 'Cannot release a report with zero measured parameter values' } as const;
          }
          currentValues = rvRes.rows.map((v) => ({
            parameterName: v.parameter_name,
            value: v.value,
            unit: v.unit,
            flag: v.flag,
            referenceRangeText: v.reference_range_text
          }));
          criticalFound = currentValues.some((v) => v.flag === 'critical');
        }

        const nextVersion = d.action === 'amend' ? row.version_number + 1 : row.version_number;
        const signedIso = new Date().toISOString();
        const approverLicense = membership?.licenseNumber || lab.mlscnNumber;

        const payloadString = JSON.stringify({
          labId: lab.id,
          bookingReference: row.booking_ref,
          patientId: row.patient_id,
          testCode: row.test_code,
          versionNumber: nextVersion,
          values: currentValues,
          approverName: user.fullName,
          approverLicense,
          signedAt: signedIso
        });
        const docHash = computeDocumentHash(payloadString);
        const sig = signDocumentHash(docHash);
        const newToken = generateVerificationToken();

        if (d.action === 'amend') {
          await scopedDb.query(
            `UPDATE verification_tokens
             SET status = 'superseded',
                 superseded_by_token = $2
             WHERE result_id = $1 AND status = 'valid'`,
            [row.id, newToken]
          );
        }

        const finalStatus = d.action === 'amend' ? 'amended' : 'approved';
        const reportUrl = `/api/labs/${lab.slug}/results/${row.id}/report`;

        await scopedDb.query(
          `UPDATE results
           SET status = $2,
               version_number = $3,
               approver_id = $4,
               approver_name = $5,
               approver_license_number = $6,
               validated_by = COALESCE(validated_by, $4),
               validated_at = COALESCE(validated_at, $7),
               released_by = $4,
               released_at = $7,
               signed_at = $7,
               pdf_url = $8,
               pdf_sha256_hash = $9,
               critical_flag = $10,
               clinical_notes = COALESCE($11, clinical_notes),
               validation_notes = COALESCE($12, validation_notes),
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [
            row.id,
            finalStatus,
            nextVersion,
            user.id,
            user.fullName,
            approverLicense,
            signedIso,
            reportUrl,
            docHash,
            criticalFound,
            d.clinicalNotes || null,
            d.action === 'amend' ? `Amended v${nextVersion}: ${d.reason}` : null
          ]
        );

        await scopedDb.query(
          `INSERT INTO result_signatures (lab_id, result_id, key_id, algorithm, signature_hex, pdf_hash_hex, signed_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [lab.id, row.id, sig.keyId, sig.algorithm, sig.signatureHex, docHash, signedIso]
        );

        await scopedDb.query(
          `INSERT INTO verification_tokens (lab_id, result_id, token, status)
           VALUES ($1, $2, $3, 'valid')`,
          [lab.id, row.id, newToken]
        );

        if (row.sample_id) {
          await scopedDb.query(
            `UPDATE samples SET current_stage = 'released', updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
            [row.sample_id]
          );
          await scopedDb.query(
            `INSERT INTO sample_events (lab_id, sample_id, stage, actor_id, actor_name, notes)
             VALUES ($1, $2, 'released', $3, $4, $5)`,
            [
              lab.id,
              row.sample_id,
              user.id,
              user.fullName,
              d.action === 'amend'
                ? `Amended & re-signed v${nextVersion} (${newToken})`
                : `Authorized & released (${newToken})`
            ]
          );
        }

        // Check if all ordered items on booking now have approved/amended results -> promote booking to results_ready
        const pendingItemsRes = await scopedDb.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt
           FROM booking_items bi
           LEFT JOIN results r ON r.booking_id = bi.booking_id AND r.test_id = bi.test_id AND r.status IN ('approved', 'amended')
           WHERE bi.booking_id = $1 AND r.id IS NULL`,
          [row.booking_id]
        );
        if ((pendingItemsRes.rows[0]?.cnt ?? 0) === 0) {
          await scopedDb.query(
            `UPDATE bookings SET status = 'results_ready', updated_at = CURRENT_TIMESTAMP WHERE id = $1 AND status != 'cancelled'`,
            [row.booking_id]
          );
        }

        return {
          errorStatus: null,
          status: finalStatus,
          verificationToken: newToken,
          notify: {
            title: d.action === 'amend' ? 'Amended Laboratory Report Released' : 'Laboratory Results Ready',
            message:
              d.action === 'amend'
                ? `${lab.name} released an amended v${nextVersion} report for ${row.test_name} (${row.booking_ref}). Verify at /verify/${newToken}`
                : `Your signed report for ${row.test_name} (${row.booking_ref}) from ${lab.name} is ready. Verify at /verify/${newToken}`
          },
          audit: {
            action: d.action === 'amend' ? 'RESULT_AMENDED' : 'RESULT_RELEASED',
            description:
              d.action === 'amend'
                ? `Amended v${nextVersion} result ${row.test_code} (${row.booking_ref}) token=${newToken}: ${d.reason}`
                : `Signed & released result ${row.test_code} (${row.booking_ref}) token=${newToken}`
          },
          row
        } as const;
      }
    );

    if (outcome.errorStatus) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.errorStatus });
    }

    if (outcome.notify) {
      await db.query(
        `INSERT INTO notifications (user_id, lab_id, event, title, message, channel, status)
         VALUES ($1, $2, 'results_ready', $3, $4, 'in_app', 'sent')`,
        [outcome.row.patient_user_id, lab.id, outcome.notify.title, outcome.notify.message]
      );
      await getNotificationProvider().send({
        recipient: {
          userId: outcome.row.patient_user_id,
          name: outcome.row.patient_name,
          email: outcome.row.patient_email,
          phone: outcome.row.patient_phone
        },
        event: 'results_ready',
        title: outcome.notify.title,
        message: outcome.notify.message,
        channels: ['sms']
      });
    }

    await recordAuditLog(db, {
      labId: lab.id,
      actorId: user.id,
      actorRole: membership?.subRole || user.role,
      action: outcome.audit.action,
      entityType: 'result',
      entityId: outcome.row.id,
      description: outcome.audit.description,
      ipAddress: ip
    });

    return NextResponse.json({
      updated: true,
      status: outcome.status,
      verificationToken: outcome.verificationToken
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to process result workflow' }, { status: 500 });
  }
}
