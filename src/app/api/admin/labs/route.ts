import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '../../../../db/client';
import { ensureDemoBootstrapped } from '../../../../db/bootstrap';
import { withTenantContext } from '../../../../db/rls';
import { requireAuth } from '../../../../modules/auth/session';
import { hashPassword, normalizePhone } from '../../../../modules/auth/service';
import { recordAuditLog } from '../../../../modules/audit/logger';
import { getClientIp } from '../../../../modules/security/rate-limit';

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req, ['platform_admin']);
    if (auth.errorResponse || !auth.user) return auth.errorResponse!;

    const db = await getDb();
    await ensureDemoBootstrapped(db);

    const data = await withTenantContext(db, { isPlatformAdmin: true }, async (adminDb) => {
      const labsRes = await adminDb.query<{
        id: string;
        name: string;
        slug: string;
        mlscn_number: string;
        cac_number: string | null;
        address: string;
        state: string;
        lga: string;
        phone: string;
        email: string;
        country_code: string;
        currency_code: string;
        verification_status: string;
        onboarding_notes: string | null;
        rejection_reason: string | null;
        verified_at: string | null;
        suspended_at: string | null;
        is_seed_demo: boolean;
        created_at: string;
        plan_code: string | null;
        plan_name: string | null;
        subscription_status: string | null;
        commission_bps: number | null;
        custom_commission_bps: number | null;
        bookings_count: number;
        staff_count: number;
        revenue_kobo: number;
      }>(
        `SELECT
           l.id, l.name, l.slug, l.mlscn_number, l.cac_number, l.address, l.state, l.lga,
           l.phone, l.email,
           COALESCE(l.country_code, 'NG') AS country_code,
           COALESCE(l.currency_code, 'NGN') AS currency_code,
           l.verification_status, l.onboarding_notes, l.rejection_reason,
           l.verified_at, l.suspended_at,
           COALESCE(l.is_seed_demo, false) AS is_seed_demo,
           l.created_at,
           sp.code AS plan_code, sp.name AS plan_name, ls.status AS subscription_status,
           sp.commission_bps, ls.custom_commission_bps,
           (SELECT COUNT(*)::int FROM bookings b WHERE b.lab_id = l.id) AS bookings_count,
           (SELECT COUNT(*)::int FROM memberships m WHERE m.lab_id = l.id AND m.is_active = true) AS staff_count,
           (SELECT COALESCE(SUM(p.amount_kobo), 0)::bigint FROM payments p WHERE p.lab_id = l.id AND p.status = 'successful') AS revenue_kobo
         FROM labs l
         LEFT JOIN lab_subscriptions ls ON ls.lab_id = l.id
         LEFT JOIN subscription_plans sp ON sp.id = ls.plan_id
         ORDER BY CASE WHEN l.verification_status = 'pending' THEN 0 ELSE 1 END, l.created_at DESC`
      );

      const docsRes = await adminDb.query<{
        id: string;
        lab_id: string;
        document_type: string;
        file_name: string;
        mime_type: string;
        size_bytes: number;
        review_status: string;
        review_notes: string | null;
        created_at: string;
      }>(
        `SELECT id, lab_id, document_type, file_name, mime_type, size_bytes, review_status, review_notes, created_at
         FROM lab_onboarding_documents
         ORDER BY created_at DESC`
      );

      const docsByLab = new Map<string, any[]>();
      for (const d of docsRes.rows) {
        const list = docsByLab.get(d.lab_id) || [];
        list.push({
          id: d.id,
          documentType: d.document_type,
          fileName: d.file_name,
          mimeType: d.mime_type,
          sizeBytes: d.size_bytes,
          reviewStatus: d.review_status,
          reviewNotes: d.review_notes,
          createdAt: d.created_at
        });
        docsByLab.set(d.lab_id, list);
      }

      return labsRes.rows.map((l) => ({
        id: l.id,
        name: l.name,
        slug: l.slug,
        mlscnNumber: l.mlscn_number,
        cacNumber: l.cac_number,
        address: `${l.address}, ${l.lga}, ${l.state}`,
        rawAddress: l.address,
        state: l.state,
        lga: l.lga,
        phone: l.phone,
        email: l.email,
        countryCode: l.country_code,
        currencyCode: l.currency_code,
        status: l.verification_status,
        onboardingNotes: l.onboarding_notes,
        rejectionReason: l.rejection_reason,
        verifiedAt: l.verified_at,
        suspendedAt: l.suspended_at,
        isSeedDemo: l.is_seed_demo,
        submittedAt: l.created_at,
        subscription: {
          planCode: l.plan_code || 'trial',
          planName: l.plan_name || 'Free / Trial',
          status: l.subscription_status || 'trialing',
          commissionBps: l.custom_commission_bps ?? l.commission_bps ?? 500
        },
        activity: {
          bookingsCount: l.bookings_count,
          staffCount: l.staff_count,
          revenueKobo: Number(l.revenue_kobo)
        },
        documents: docsByLab.get(l.id) || []
      }));
    });

    return NextResponse.json({ labs: data });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to load onboarding queue' }, { status: 500 });
  }
}

const AdminOnboardLabSchema = z.object({
  facilityName: z.string().trim().min(3).max(200),
  mlscnNumber: z.string().trim().min(3).max(100),
  cacNumber: z.string().trim().max(100).optional(),
  directorName: z.string().trim().min(2).max(150),
  email: z.string().trim().email(),
  phone: z.string().trim().min(7).max(40),
  state: z.string().trim().min(2).max(100),
  lga: z.string().trim().min(2).max(100),
  address: z.string().trim().min(5).max(300),
  countryCode: z.string().trim().length(2).default('NG'),
  currencyCode: z.string().trim().length(3).default('NGN'),
  initialStatus: z.enum(['verified', 'pending']).default('verified'),
  planCode: z.string().trim().min(2).max(40).default('starter'),
  customCommissionBps: z.number().int().min(0).max(5000).optional().nullable(),
  ownerPassword: z.string().min(8).max(128).optional()
});

function slugifyName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56);
  return `${base || 'lab'}-${Math.random().toString(36).slice(2, 6)}`;
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth(req, ['platform_admin']);
    if (auth.errorResponse || !auth.user) return auth.errorResponse!;

    const json = await req.json().catch(() => null);
    const parsed = AdminOnboardLabSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid laboratory onboarding payload' },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const db = await getDb();
    await ensureDemoBootstrapped(db);

    const email = d.email.toLowerCase();
    const phone = normalizePhone(d.phone);
    const slug = slugifyName(d.facilityName);

    const created = await withTenantContext(db, { isPlatformAdmin: true }, async (adminDb) => {
      const labRes = await adminDb.query<{ id: string; slug: string; name: string; verification_status: string }>(
        `INSERT INTO labs (
           name, slug, mlscn_number, cac_number, verification_status,
           address, state, lga, phone, email, country_code, currency_code,
           verified_by, verified_at, is_seed_demo
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, false)
         RETURNING id, slug, name, verification_status`,
        [
          d.facilityName,
          slug,
          d.mlscnNumber,
          d.cacNumber || null,
          d.initialStatus,
          d.address,
          d.state,
          d.lga,
          phone,
          email,
          d.countryCode.toUpperCase(),
          d.currencyCode.toUpperCase(),
          d.initialStatus === 'verified' ? auth.user!.id : null,
          d.initialStatus === 'verified' ? new Date().toISOString() : null
        ]
      );
      const lab = labRes.rows[0];

      // Attach existing or newly created lab_owner
      const existingUser = await adminDb.query<{ id: string }>(
        'SELECT id FROM users WHERE LOWER(email) = $1 LIMIT 1',
        [email]
      );
      let ownerUserId = existingUser.rows[0]?.id;
      if (!ownerUserId && d.ownerPassword) {
        const uRes = await adminDb.query<{ id: string }>(
          `INSERT INTO users (email, phone, full_name, password_hash, role)
           VALUES ($1, $2, $3, $4, 'lab_admin')
           RETURNING id`,
          [email, phone, d.directorName, hashPassword(d.ownerPassword)]
        );
        ownerUserId = uRes.rows[0].id;
      }
      if (ownerUserId) {
        await adminDb.query(
          `INSERT INTO memberships (user_id, lab_id, sub_role, license_number, is_active, can_validate_results, can_release_results)
           VALUES ($1, $2, 'lab_owner', $3, true, true, true)
           ON CONFLICT (user_id, lab_id) DO NOTHING`,
          [ownerUserId, lab.id, d.mlscnNumber]
        );
      }

      // Seed starter departments
      for (const sd of [
        { code: 'CHEM', name: 'Clinical Chemistry' },
        { code: 'HEMA', name: 'Hematology & Blood' },
        { code: 'PARA', name: 'Parasitology' },
        { code: 'SERO', name: 'Microbiology & Serology' }
      ]) {
        await adminDb.query(
          `INSERT INTO departments (lab_id, code, name) VALUES ($1, $2, $3) ON CONFLICT (lab_id, code) DO NOTHING`,
          [lab.id, sd.code, sd.name]
        );
      }

      // Assign configured subscription plan
      const planRes = await adminDb.query<{ id: string }>(
        `SELECT id FROM subscription_plans WHERE code = $1 AND is_active = true LIMIT 1`,
        [d.planCode]
      );
      if (planRes.rows[0]?.id) {
        await adminDb.query(
          `INSERT INTO lab_subscriptions (lab_id, plan_id, status, billing_cycle, custom_commission_bps, assigned_by, current_period_end)
           VALUES ($1, $2, $3, 'monthly', $4, $5, CURRENT_TIMESTAMP + INTERVAL '30 days')`,
          [
            lab.id,
            planRes.rows[0].id,
            d.planCode === 'trial' ? 'trialing' : 'active',
            d.customCommissionBps ?? null,
            auth.user!.id
          ]
        );
      }

      return lab;
    });

    await recordAuditLog(db, {
      labId: created.id,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      action: 'ADMIN_LAB_ONBOARDED',
      entityType: 'lab',
      entityId: created.id,
      description: `Super admin onboarded ${created.name} (${created.slug}) on plan ${d.planCode}`,
      ipAddress: getClientIp(req)
    });

    return NextResponse.json({ lab: created }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to onboard laboratory' }, { status: 500 });
  }
}

const UpdateLabStatusSchema = z.object({
  labId: z.string().uuid(),
  status: z.enum(['verified', 'suspended', 'pending']),
  mlscnNumber: z.string().trim().min(3).max(100).optional(),
  onboardingNotes: z.string().trim().max(500).optional().nullable(),
  rejectionReason: z.string().trim().max(500).optional().nullable()
});

const ReviewDocumentSchema = z.object({
  action: z.literal('review_document'),
  documentId: z.string().uuid(),
  reviewStatus: z.enum(['verified', 'rejected']),
  reviewNotes: z.string().trim().max(400).optional()
});

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireAuth(req, ['platform_admin']);
    if (auth.errorResponse || !auth.user) return auth.errorResponse!;

    const json = await req.json().catch(() => null);
    const db = await getDb();

    if (json && json.action === 'review_document') {
      const parsedDoc = ReviewDocumentSchema.safeParse(json);
      if (!parsedDoc.success) {
        return NextResponse.json({ error: 'Invalid KYC document review payload' }, { status: 400 });
      }
      const d = parsedDoc.data;

      const updatedDoc = await withTenantContext(db, { isPlatformAdmin: true }, async (adminDb) => {
        const res = await adminDb.query<{ id: string; lab_id: string; file_name: string; review_status: string }>(
          `UPDATE lab_onboarding_documents
           SET review_status = $2,
               review_notes = COALESCE($3, review_notes)
           WHERE id = $1
           RETURNING id, lab_id, file_name, review_status`,
          [d.documentId, d.reviewStatus, d.reviewNotes || null]
        );
        return res.rows[0];
      });

      if (!updatedDoc) {
        return NextResponse.json({ error: 'Compliance document not found' }, { status: 404 });
      }

      await recordAuditLog(db, {
        labId: updatedDoc.lab_id,
        actorId: auth.user.id,
        actorRole: auth.user.role,
        action: `ADMIN_KYC_${d.reviewStatus.toUpperCase()}`,
        entityType: 'lab_onboarding_document',
        entityId: updatedDoc.id,
        description: `Platform admin marked KYC document ${updatedDoc.file_name} as ${d.reviewStatus}`,
        ipAddress: getClientIp(req)
      });

      return NextResponse.json({ document: updatedDoc });
    }

    const parsed = UpdateLabStatusSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid status update payload' }, { status: 400 });
    }

    const { labId, status, mlscnNumber, onboardingNotes, rejectionReason } = parsed.data;

    const updatedRes = await db.query<{ id: string; name: string; verification_status: string; mlscn_number: string }>(
      `UPDATE labs
       SET verification_status = $2::text,
           mlscn_number = COALESCE($3::text, mlscn_number),
           onboarding_notes = COALESCE($4::text, onboarding_notes),
           rejection_reason = CASE WHEN $2::text = 'verified' THEN NULL ELSE COALESCE($5::text, rejection_reason) END,
           verified_by = CASE WHEN $2::text = 'verified' THEN $6::uuid ELSE verified_by END,
           verified_at = CASE WHEN $2::text = 'verified' THEN CURRENT_TIMESTAMP ELSE verified_at END,
           suspended_at = CASE WHEN $2::text = 'suspended' THEN CURRENT_TIMESTAMP ELSE suspended_at END,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1::uuid
       RETURNING id, name, verification_status, mlscn_number`,
      [labId, status, mlscnNumber || null, onboardingNotes ?? null, rejectionReason ?? null, auth.user.id]
    );

    if (updatedRes.rows.length === 0) {
      return NextResponse.json({ error: 'Laboratory not found' }, { status: 404 });
    }

    await recordAuditLog(db, {
      labId,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      action: `ADMIN_LAB_STATUS_${status.toUpperCase()}`,
      entityType: 'lab',
      entityId: labId,
      description: `Platform admin changed verification status for ${updatedRes.rows[0].name} to ${status}`,
      ipAddress: getClientIp(req)
    });

    return NextResponse.json({ lab: updatedRes.rows[0] });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to update lab status' }, { status: 500 });
  }
}
