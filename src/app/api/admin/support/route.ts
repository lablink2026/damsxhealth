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
  const auth = await requireAuth(req, ['platform_admin']);
  if (auth.errorResponse || !auth.user) return auth.errorResponse!;

  try {
    const db = await getDb();
    await ensureDemoBootstrapped(db);

    const statusFilter = new URL(req.url).searchParams.get('status')?.trim();

    const tickets = await withTenantContext(db, { isPlatformAdmin: true }, async (adminDb) => {
      const filters: string[] = ['1=1'];
      const params: any[] = [];
      if (statusFilter && statusFilter !== 'ALL') {
        params.push(statusFilter);
        filters.push(`sr.status = $${params.length}`);
      }

      const res = await adminDb.query<{
        id: string;
        lab_id: string | null;
        lab_name: string | null;
        user_id: string | null;
        requester_name: string | null;
        requester_email: string | null;
        ticket_reference: string;
        subject: string;
        category: string;
        priority: string;
        status: string;
        description: string;
        resolution_notes: string | null;
        resolved_at: string | null;
        created_at: string;
      }>(
        `SELECT sr.id, sr.lab_id, l.name AS lab_name, sr.user_id,
                u.full_name AS requester_name, u.email AS requester_email,
                sr.ticket_reference, sr.subject, sr.category, sr.priority, sr.status,
                sr.description, sr.resolution_notes, sr.resolved_at, sr.created_at
         FROM support_requests sr
         LEFT JOIN labs l ON l.id = sr.lab_id
         LEFT JOIN users u ON u.id = sr.user_id
         WHERE ${filters.join(' AND ')}
         ORDER BY CASE sr.status WHEN 'open' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END, sr.created_at DESC
         LIMIT 100`,
        params
      );

      return res.rows.map((t) => ({
        id: t.id,
        labId: t.lab_id,
        labName: t.lab_name,
        userId: t.user_id,
        requesterName: t.requester_name,
        requesterEmail: t.requester_email,
        ticketReference: t.ticket_reference,
        subject: t.subject,
        category: t.category,
        priority: t.priority,
        status: t.status,
        description: t.description,
        resolutionNotes: t.resolution_notes,
        resolvedAt: t.resolved_at,
        createdAt: t.created_at
      }));
    });

    return NextResponse.json({ tickets });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to load support requests' }, { status: 500 });
  }
}

const UpdateTicketSchema = z.object({
  ticketId: z.string().uuid(),
  status: z.enum(['open', 'in_progress', 'resolved', 'closed']).optional(),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
  resolutionNotes: z.string().trim().max(800).optional()
});

export async function PATCH(req: NextRequest) {
  const auth = await requireAuth(req, ['platform_admin']);
  if (auth.errorResponse || !auth.user) return auth.errorResponse!;

  try {
    const json = await req.json().catch(() => null);
    const parsed = UpdateTicketSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid support ticket update' }, { status: 400 });
    }

    const d = parsed.data;
    const db = await getDb();

    const updated = await withTenantContext(db, { isPlatformAdmin: true }, async (adminDb) => {
      const res = await adminDb.query<{ id: string; lab_id: string | null; ticket_reference: string; status: string }>(
        `UPDATE support_requests
         SET status = COALESCE($2::text, status),
             priority = COALESCE($3::text, priority),
             resolution_notes = COALESCE($4::text, resolution_notes),
             assigned_to = COALESCE(assigned_to, $5::uuid),
             resolved_at = CASE WHEN $2::text IN ('resolved', 'closed') THEN CURRENT_TIMESTAMP ELSE resolved_at END,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1::uuid
         RETURNING id, lab_id, ticket_reference, status`,
        [d.ticketId, d.status ?? null, d.priority ?? null, d.resolutionNotes ?? null, auth.user!.id]
      );
      return res.rows[0];
    });

    if (!updated) {
      return NextResponse.json({ error: 'Support request not found' }, { status: 404 });
    }

    await recordAuditLog(db, {
      labId: updated.lab_id,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      action: 'ADMIN_SUPPORT_UPDATED',
      entityType: 'support_request',
      entityId: updated.id,
      description: `Updated ticket ${updated.ticket_reference} (status=${updated.status})`,
      ipAddress: getClientIp(req)
    });

    return NextResponse.json({ ticket: updated });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to update ticket' }, { status: 500 });
  }
}

const CreateAdminTicketSchema = z.object({
  labId: z.string().uuid().optional().nullable(),
  subject: z.string().trim().min(3).max(250),
  category: z.enum(['onboarding', 'billing', 'technical', 'compliance', 'patient_dispute']).default('technical'),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  description: z.string().trim().min(5).max(1500)
});

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req, ['platform_admin']);
  if (auth.errorResponse || !auth.user) return auth.errorResponse!;

  try {
    const json = await req.json().catch(() => null);
    const parsed = CreateAdminTicketSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid ticket payload' }, { status: 400 });
    }
    const d = parsed.data;
    const db = await getDb();
    const ref = `SUP-${new Date().toISOString().slice(0, 7).replace('-', '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const ticket = await withTenantContext(db, { isPlatformAdmin: true }, async (adminDb) => {
      const res = await adminDb.query<{ id: string; ticket_reference: string }>(
        `INSERT INTO support_requests (lab_id, user_id, ticket_reference, subject, category, priority, status, description)
         VALUES ($1, $2, $3, $4, $5, $6, 'open', $7)
         RETURNING id, ticket_reference`,
        [d.labId ?? null, auth.user!.id, ref, d.subject, d.category, d.priority, d.description]
      );
      return res.rows[0];
    });

    return NextResponse.json({ ticket }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to create ticket' }, { status: 500 });
  }
}
