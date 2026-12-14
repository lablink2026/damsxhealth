import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { ensureDemoBootstrapped } from '@/db/bootstrap';
import { withTenantContext } from '@/db/rls';
import { requireAuth } from '@/modules/auth/session';
import { recordAuditLog } from '@/modules/audit/logger';
import { getClientIp } from '@/modules/security/rate-limit';

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.errorResponse || !auth.user) return auth.errorResponse!;

  const db = await getDb();
  await ensureDemoBootstrapped(db);

  const labId = auth.user.memberships?.[0]?.labId || null;

  const tickets = await withTenantContext(
    db,
    labId ? { labId } : { isPlatformAdmin: true },
    async (scopedDb) => {
      const res = await scopedDb.query<{
        id: string;
        ticket_reference: string;
        subject: string;
        category: string;
        priority: string;
        status: string;
        resolution_notes: string | null;
        created_at: string;
      }>(
        `SELECT id, ticket_reference, subject, category, priority, status, resolution_notes, created_at
         FROM support_requests
         WHERE user_id = $1 OR ($2::uuid IS NOT NULL AND lab_id = $2::uuid)
         ORDER BY created_at DESC
         LIMIT 50`,
        [auth.user!.id, labId]
      );
      return res.rows;
    }
  );

  return NextResponse.json({ tickets });
}

const SubmitTicketSchema = z.object({
  labSlug: z.string().trim().optional(),
  subject: z.string().trim().min(3).max(250),
  category: z.enum(['onboarding', 'billing', 'technical', 'compliance', 'patient_dispute']).default('technical'),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  description: z.string().trim().min(5).max(1500)
});

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.errorResponse || !auth.user) return auth.errorResponse!;

  try {
    const json = await req.json().catch(() => null);
    const parsed = SubmitTicketSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid support request' }, { status: 400 });
    }

    const d = parsed.data;
    const db = await getDb();
    await ensureDemoBootstrapped(db);

    let labId: string | null = null;
    if (d.labSlug) {
      const m = auth.user.memberships?.find((mem) => mem.labSlug === d.labSlug);
      if (!m && auth.user.role !== 'platform_admin') {
        return NextResponse.json({ error: 'Forbidden lab reference' }, { status: 403 });
      }
      if (m) labId = m.labId;
    } else if (auth.user.memberships?.[0]) {
      labId = auth.user.memberships[0].labId;
    }

    const ref = `SUP-${new Date().toISOString().slice(0, 7).replace('-', '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const created = await withTenantContext(
      db,
      labId ? { labId } : { isPlatformAdmin: true },
      async (scopedDb) => {
        const res = await scopedDb.query<{ id: string; ticket_reference: string; status: string }>(
          `INSERT INTO support_requests (lab_id, user_id, ticket_reference, subject, category, priority, status, description)
           VALUES ($1, $2, $3, $4, $5, $6, 'open', $7)
           RETURNING id, ticket_reference, status`,
          [labId, auth.user!.id, ref, d.subject, d.category, d.priority, d.description]
        );
        return res.rows[0];
      }
    );

    await recordAuditLog(db, {
      labId,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      action: 'SUPPORT_TICKET_OPENED',
      entityType: 'support_request',
      entityId: created.id,
      description: `Support ticket ${created.ticket_reference} submitted: ${d.subject}`,
      ipAddress: getClientIp(req)
    });

    return NextResponse.json({ ticket: created }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to submit support request' }, { status: 500 });
  }
}
