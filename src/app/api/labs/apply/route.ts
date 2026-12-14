import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { ensureDemoBootstrapped } from '@/db/bootstrap';
import { hashPassword, normalizePhone } from '@/modules/auth/service';
import { getNotificationProvider } from '@/modules/notifications';
import { recordAuditLog } from '@/modules/audit/logger';
import { checkRateLimit, getClientIp } from '@/modules/security/rate-limit';

const ApplyLabSchema = z.object({
  facilityName: z.string().trim().min(3, 'Facility name is required').max(200),
  licenseNumber: z.string().trim().min(4, 'MLSCN / regulatory licence number is required').max(100),
  cacNumber: z.string().trim().max(100).optional(),
  directorName: z.string().trim().min(3, 'Laboratory director name is required').max(150),
  email: z.string().trim().email('Valid official email is required'),
  phone: z.string().trim().min(7, 'Valid phone number is required').max(30),
  state: z.string().trim().min(2).max(100),
  lga: z.string().trim().max(100).optional(),
  address: z.string().trim().min(5, 'Physical laboratory address is required').max(300),
  homePhlebotomy: z.boolean().default(true),
  adminPassword: z.string().min(8).max(128).optional()
});

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${base || 'lab'}-${suffix}`;
}

export async function POST(req: NextRequest) {
  try {
    const json = await req.json().catch(() => null);
    const parsed = ApplyLabSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid application form details' },
        { status: 400 }
      );
    }

    const db = await getDb();
    await ensureDemoBootstrapped(db);

    const ip = getClientIp(req);
    const rate = await checkRateLimit(db, `lab_apply:${ip}`, 5, 600);
    if (!rate.allowed) {
      return NextResponse.json({ error: 'Too many submissions. Please try again shortly.' }, { status: 429 });
    }

    const d = parsed.data;
    const email = d.email.toLowerCase();
    const phone = normalizePhone(d.phone);
    const slug = slugify(d.facilityName);

    const created = await db.withTransaction(async (tx) => {
      const labRes = await tx.query<{ id: string; slug: string }>(
        `INSERT INTO labs (
           name, slug, mlscn_number, cac_number, verification_status,
           address, state, lga, phone, email, home_collection_enabled,
           home_collection_fee_kobo, is_seed_demo
         )
         VALUES ($1, $2, $3, $4, 'pending', $5, $6, $7, $8, $9, $10, $11, false)
         RETURNING id, slug`,
        [
          d.facilityName,
          slug,
          d.licenseNumber,
          d.cacNumber || null,
          d.address,
          d.state,
          d.lga || d.state,
          phone,
          email,
          d.homePhlebotomy,
          d.homePhlebotomy ? 350000 : 0
        ]
      );

      const lab = labRes.rows[0];

      // Create or attach applicant lab_admin user if email is not already registered
      const existingUser = await tx.query<{ id: string }>(
        'SELECT id FROM users WHERE LOWER(email) = $1 LIMIT 1',
        [email]
      );

      let adminUserId = existingUser.rows[0]?.id;
      if (!adminUserId && d.adminPassword) {
        const uRes = await tx.query<{ id: string }>(
          `INSERT INTO users (email, phone, full_name, password_hash, role)
           VALUES ($1, $2, $3, $4, 'lab_admin')
           RETURNING id`,
          [email, phone, d.directorName, hashPassword(d.adminPassword)]
        );
        adminUserId = uRes.rows[0].id;
      }

      if (adminUserId) {
        await tx.query(
          `INSERT INTO memberships (user_id, lab_id, sub_role, license_number)
           VALUES ($1, $2, 'lab_owner', $3)
           ON CONFLICT (user_id, lab_id) DO NOTHING`,
          [adminUserId, lab.id, d.licenseNumber]
        );
      }

      // Seed baseline diagnostic departments for new facility cleanly
      const starterDepts = [
        { code: 'CHEM', name: 'Clinical Chemistry' },
        { code: 'HEMA', name: 'Hematology & Blood' },
        { code: 'PARA', name: 'Parasitology' },
        { code: 'SERO', name: 'Microbiology & Serology' }
      ];
      for (const sd of starterDepts) {
        await tx.query(
          `INSERT INTO departments (lab_id, code, name)
           VALUES ($1, $2, $3)
           ON CONFLICT (lab_id, code) DO NOTHING`,
          [lab.id, sd.code, sd.name]
        );
      }

      // Attach configurable free/trial plan when subscription_plans exists
      const trialPlanRes = await tx.query<{ id: string }>(
        `SELECT id FROM subscription_plans WHERE code = 'trial' AND is_active = true LIMIT 1`
      );
      if (trialPlanRes.rows[0]?.id) {
        await tx.query(
          `INSERT INTO lab_subscriptions (lab_id, plan_id, status, billing_cycle, trial_ends_at, current_period_end)
           VALUES ($1, $2, 'trialing', 'monthly', CURRENT_TIMESTAMP + INTERVAL '14 days', CURRENT_TIMESTAMP + INTERVAL '14 days')
           ON CONFLICT (lab_id) DO NOTHING`,
          [lab.id, trialPlanRes.rows[0].id]
        );
      }

      return { labId: lab.id, slug: lab.slug, adminUserId: adminUserId ?? null };
    });

    await getNotificationProvider().send({
      recipient: { name: d.directorName, email, phone },
      event: 'booking_confirmed',
      title: 'Laboratory Application Received',
      message: `Application received for ${d.facilityName} (${d.licenseNumber}). Status: pending verification.`,
      channels: ['email']
    });

    await recordAuditLog(db, {
      labId: created.labId,
      actorId: created.adminUserId,
      actorRole: 'lab_applicant',
      action: 'LAB_APPLICATION_SUBMITTED',
      entityType: 'lab',
      entityId: created.labId,
      description: `Onboarding application submitted for ${d.facilityName} (${d.licenseNumber})`,
      ipAddress: ip
    });

    return NextResponse.json(
      {
        application: {
          labId: created.labId,
          slug: created.slug,
          facilityName: d.facilityName,
          status: 'pending'
        }
      },
      { status: 201 }
    );
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to submit application' }, { status: 500 });
  }
}
