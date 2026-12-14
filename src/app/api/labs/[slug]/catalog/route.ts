import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withTenantContext } from '@/db/rls';
import { resolveTenantAccess } from '@/modules/tenancy/service';
import { recordAuditLog } from '@/modules/audit/logger';
import { getClientIp } from '@/modules/security/rate-limit';

export async function GET(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:catalog.read');
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, isPlatformAdmin } = access;

  try {
    const data = await withTenantContext(
      db,
      isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
      async (scopedDb) => {
        const testsRes = await scopedDb.query<{
          id: string;
          code: string;
          name: string;
          category: string;
          sample_type: string;
          price_kobo: number;
          turnaround_hours: number;
          preparation_notes: string | null;
          result_type: string;
          is_active: boolean;
          department_id: string | null;
          department_name: string | null;
          department_code: string | null;
        }>(
          `SELECT t.id, t.code, t.name, t.category, t.sample_type, t.price_kobo,
                  t.turnaround_hours, t.preparation_notes, COALESCE(t.result_type, 'numerical') AS result_type,
                  t.is_active, t.department_id, d.name AS department_name, d.code AS department_code
           FROM tests t
           LEFT JOIN departments d ON d.id = t.department_id
           WHERE t.lab_id = $1
           ORDER BY t.is_active DESC, t.name ASC`,
          [lab.id]
        );

        const rangesRes = await scopedDb.query<{
          id: string;
          test_id: string;
          parameter_name: string;
          low_value: string | null;
          high_value: string | null;
          critical_low: string | null;
          critical_high: string | null;
          unit: string | null;
          sex: string;
          age_min_months: number;
          age_max_months: number;
          text_reference: string | null;
          qualitative_options: string[] | null;
          unit_system: string;
          country_code: string | null;
        }>(
          `SELECT id, test_id, parameter_name, low_value::text, high_value::text,
                  critical_low::text, critical_high::text, unit, sex,
                  age_min_months, age_max_months, text_reference, qualitative_options,
                  COALESCE(unit_system, 'SI') AS unit_system, country_code
           FROM reference_ranges
           WHERE lab_id = $1
           ORDER BY created_at ASC`,
          [lab.id]
        );

        const rangesByTest = new Map<string, any[]>();
        for (const r of rangesRes.rows) {
          const list = rangesByTest.get(r.test_id) || [];
          list.push({
            id: r.id,
            parameterName: r.parameter_name,
            lowValue: r.low_value !== null ? Number(r.low_value) : null,
            highValue: r.high_value !== null ? Number(r.high_value) : null,
            criticalLow: r.critical_low !== null ? Number(r.critical_low) : null,
            criticalHigh: r.critical_high !== null ? Number(r.critical_high) : null,
            unit: r.unit,
            sex: r.sex,
            ageMinMonths: r.age_min_months,
            ageMaxMonths: r.age_max_months,
            textReference: r.text_reference,
            qualitativeOptions: r.qualitative_options,
            unitSystem: r.unit_system,
            countryCode: r.country_code
          });
          rangesByTest.set(r.test_id, list);
        }

        const deptsRes = await scopedDb.query<{ id: string; code: string; name: string }>(
          `SELECT id, code, name FROM departments WHERE lab_id = $1 AND is_active = true ORDER BY name ASC`,
          [lab.id]
        );

        return {
          tests: testsRes.rows.map((t) => ({
            id: t.id,
            code: t.code,
            name: t.name,
            category: t.category,
            sampleType: t.sample_type,
            priceKobo: t.price_kobo,
            turnaroundHours: t.turnaround_hours,
            preparationNotes: t.preparation_notes,
            resultType: t.result_type,
            isActive: t.is_active,
            departmentId: t.department_id,
            departmentName: t.department_name,
            departmentCode: t.department_code,
            referenceRanges: rangesByTest.get(t.id) || []
          })),
          departments: deptsRes.rows
        };
      }
    );

    return NextResponse.json(data);
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to load test catalog' }, { status: 500 });
  }
}

const CatalogPostSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create_test'),
    code: z.string().trim().min(2).max(40).transform((v) => v.toUpperCase().replace(/[^A-Z0-9_-]/g, '')),
    name: z.string().trim().min(2).max(200),
    departmentId: z.string().uuid().optional().nullable(),
    category: z.string().trim().min(2).max(100).optional(),
    sampleType: z.string().trim().min(2).max(100),
    priceKobo: z.number().int().min(0).max(50000000),
    turnaroundHours: z.number().int().min(1).max(720),
    resultType: z.enum(['numerical', 'qualitative', 'textual', 'panel']).default('numerical'),
    preparationNotes: z.string().trim().max(400).optional()
  }),
  z.object({
    action: z.literal('add_reference_range'),
    testId: z.string().uuid(),
    parameterName: z.string().trim().min(1).max(150),
    lowValue: z.number().nullable().optional(),
    highValue: z.number().nullable().optional(),
    criticalLow: z.number().nullable().optional(),
    criticalHigh: z.number().nullable().optional(),
    unit: z.string().trim().max(50).optional().nullable(),
    sex: z.enum(['all', 'male', 'female']).default('all'),
    ageMinMonths: z.number().int().min(0).max(1500).default(0),
    ageMaxMonths: z.number().int().min(0).max(1500).default(1440),
    textReference: z.string().trim().max(250).optional().nullable(),
    qualitativeOptions: z.array(z.string().trim().min(1)).optional(),
    unitSystem: z.enum(['SI', 'conventional', 'universal']).default('SI'),
    countryCode: z.string().trim().length(2).transform((v) => v.toUpperCase()).optional().nullable()
  })
]);

export async function POST(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:catalog.manage');
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, user, membership, isPlatformAdmin } = access;
  const ip = getClientIp(req);

  try {
    const json = await req.json().catch(() => null);
    const parsed = CatalogPostSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid catalog input' },
        { status: 400 }
      );
    }

    const d = parsed.data;

    const result = await withTenantContext(
      db,
      isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
      async (scopedDb) => {
        if (d.action === 'create_test') {
          let resolvedCategory = d.category || 'General Diagnostics';
          if (d.departmentId) {
            const deptRes = await scopedDb.query<{ id: string; name: string }>(
              'SELECT id, name FROM departments WHERE id = $1 AND lab_id = $2 LIMIT 1',
              [d.departmentId, lab.id]
            );
            if (!deptRes.rows[0]) {
              return { errorStatus: 400, error: 'Department does not belong to this laboratory' } as const;
            }
            if (!d.category) resolvedCategory = deptRes.rows[0].name;
          }

          const ins = await scopedDb.query<{ id: string; code: string; name: string }>(
            `INSERT INTO tests (
               lab_id, department_id, code, name, category, sample_type,
               price_kobo, turnaround_hours, preparation_notes, result_type, is_active
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, true)
             RETURNING id, code, name`,
            [
              lab.id,
              d.departmentId ?? null,
              d.code,
              d.name,
              resolvedCategory,
              d.sampleType,
              d.priceKobo,
              d.turnaroundHours,
              d.preparationNotes || null,
              d.resultType
            ]
          );
          return {
            errorStatus: null,
            status: 201,
            payload: { test: ins.rows[0] },
            audit: {
              action: 'TEST_CREATED',
              entityType: 'test',
              entityId: ins.rows[0].id,
              description: `Added test ${ins.rows[0].name} (${ins.rows[0].code})`
            }
          } as const;
        }

        // add_reference_range
        const testCheck = await scopedDb.query<{ id: string; code: string }>(
          'SELECT id, code FROM tests WHERE id = $1 AND lab_id = $2 LIMIT 1',
          [d.testId, lab.id]
        );
        if (!testCheck.rows[0]) {
          return { errorStatus: 404, error: 'Test not found in this laboratory' } as const;
        }

        const rIns = await scopedDb.query<{ id: string }>(
          `INSERT INTO reference_ranges (
             lab_id, test_id, parameter_name, low_value, high_value,
             critical_low, critical_high, unit, sex, age_min_months, age_max_months,
             text_reference, qualitative_options, unit_system, country_code
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14, $15)
           RETURNING id`,
          [
            lab.id,
            d.testId,
            d.parameterName,
            d.lowValue ?? null,
            d.highValue ?? null,
            d.criticalLow ?? null,
            d.criticalHigh ?? null,
            d.unit || null,
            d.sex,
            d.ageMinMonths,
            d.ageMaxMonths,
            d.textReference || null,
            d.qualitativeOptions ? JSON.stringify(d.qualitativeOptions) : null,
            d.unitSystem,
            d.countryCode ?? null
          ]
        );

        return {
          errorStatus: null,
          status: 201,
          payload: { rangeId: rIns.rows[0].id },
          audit: {
            action: 'REF_RANGE_ADDED',
            entityType: 'test',
            entityId: d.testId,
            description: `Added reference interval ${d.parameterName} on ${testCheck.rows[0].code}`
          }
        } as const;
      }
    );

    if (result.errorStatus) {
      return NextResponse.json({ error: result.error }, { status: result.errorStatus });
    }

    await recordAuditLog(db, {
      labId: lab.id,
      actorId: user.id,
      actorRole: membership?.subRole || user.role,
      action: result.audit.action,
      entityType: result.audit.entityType,
      entityId: result.audit.entityId,
      description: result.audit.description,
      ipAddress: ip
    });

    return NextResponse.json(result.payload, { status: result.status });
  } catch (err: any) {
    const isDup = String(err.message || '').toLowerCase().includes('unique');
    return NextResponse.json(
      { error: isDup ? 'A test with this code already exists in your catalog.' : err.message || 'Catalog update failed' },
      { status: isDup ? 409 : 500 }
    );
  }
}

const CatalogPatchSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('update_test').optional().default('update_test'),
    testId: z.string().uuid(),
    name: z.string().trim().min(2).max(200).optional(),
    departmentId: z.string().uuid().optional().nullable(),
    sampleType: z.string().trim().min(2).max(100).optional(),
    priceKobo: z.number().int().min(0).max(50000000).optional(),
    turnaroundHours: z.number().int().min(1).max(720).optional(),
    resultType: z.enum(['numerical', 'qualitative', 'textual', 'panel']).optional(),
    preparationNotes: z.string().trim().max(400).optional().nullable(),
    isActive: z.boolean().optional()
  }),
  z.object({
    action: z.literal('delete_range'),
    rangeId: z.string().uuid()
  })
]);

export async function PATCH(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:catalog.manage');
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, user, membership, isPlatformAdmin } = access;

  try {
    const json = await req.json().catch(() => null);
    const normalized = json && !json.action ? { action: 'update_test', ...json } : json;
    const parsed = CatalogPatchSchema.safeParse(normalized);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid catalog update payload' }, { status: 400 });
    }
    const d = parsed.data;

    const outcome = await withTenantContext(
      db,
      isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
      async (scopedDb) => {
        if (d.action === 'delete_range') {
          const del = await scopedDb.query<{ id: string }>(
            'DELETE FROM reference_ranges WHERE id = $1 AND lab_id = $2 RETURNING id',
            [d.rangeId, lab.id]
          );
          if (!del.rows[0]) return { errorStatus: 404, error: 'Reference range not found' } as const;
          return {
            errorStatus: null,
            audit: {
              action: 'REF_RANGE_DELETED',
              entityType: 'reference_range',
              entityId: d.rangeId,
              description: `Removed reference interval ${d.rangeId}`
            }
          } as const;
        }

        let categoryName: string | null = null;
        if (d.departmentId) {
          const dc = await scopedDb.query<{ id: string; name: string }>(
            'SELECT id, name FROM departments WHERE id = $1 AND lab_id = $2',
            [d.departmentId, lab.id]
          );
          if (!dc.rows[0]) return { errorStatus: 400, error: 'Department does not belong to this lab' } as const;
          categoryName = dc.rows[0].name;
        }

        const upd = await scopedDb.query<{ id: string; code: string; name: string }>(
          `UPDATE tests
           SET name = COALESCE($3, name),
               department_id = CASE WHEN $4::uuid IS NOT NULL THEN $4 ELSE department_id END,
               category = COALESCE($5, category),
               sample_type = COALESCE($6, sample_type),
               price_kobo = COALESCE($7, price_kobo),
               turnaround_hours = COALESCE($8, turnaround_hours),
               result_type = COALESCE($9, result_type),
               preparation_notes = CASE WHEN $10::text IS NOT NULL THEN $10 ELSE preparation_notes END,
               is_active = COALESCE($11, is_active),
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1 AND lab_id = $2
           RETURNING id, code, name`,
          [
            d.testId,
            lab.id,
            d.name ?? null,
            d.departmentId ?? null,
            categoryName,
            d.sampleType ?? null,
            d.priceKobo ?? null,
            d.turnaroundHours ?? null,
            d.resultType ?? null,
            d.preparationNotes !== undefined ? d.preparationNotes : null,
            d.isActive ?? null
          ]
        );
        if (!upd.rows[0]) return { errorStatus: 404, error: 'Test not found in catalog' } as const;

        return {
          errorStatus: null,
          audit: {
            action: 'TEST_UPDATED',
            entityType: 'test',
            entityId: upd.rows[0].id,
            description: `Updated test ${upd.rows[0].name} (${upd.rows[0].code})`
          }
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
      action: outcome.audit.action,
      entityType: outcome.audit.entityType,
      entityId: outcome.audit.entityId,
      description: outcome.audit.description,
      ipAddress: getClientIp(req)
    });

    return NextResponse.json({ updated: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to update catalog' }, { status: 500 });
  }
}
