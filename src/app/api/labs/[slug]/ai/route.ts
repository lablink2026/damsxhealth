import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { resolveTenantAccess } from '@/modules/tenancy/service';
import { getAIProviderStatus } from '@/modules/ai';
import { gatherAuthorizedCopilotSnapshot, runOperationsCopilot } from '@/modules/ai/copilot';
import { redactDirectIdentifiers } from '@/modules/ai/redaction';
import { computeDocumentHash } from '@/modules/results/crypto';
import { checkRateLimit, getClientIp } from '@/modules/security/rate-limit';
import { recordAuditLog } from '@/modules/audit/logger';
import { getLabEntitlements } from '@/modules/subscriptions/service';

export async function GET(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:ai.use');
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, permissions, isPlatformAdmin } = access;
  const hasPerm = (p: Parameters<typeof permissions.includes>[0]) =>
    isPlatformAdmin || permissions.includes(p);

  try {
    const [providerStatus, entitlement, snapshot, historyRes] = await Promise.all([
      Promise.resolve(getAIProviderStatus()),
      getLabEntitlements(db, lab.id),
      gatherAuthorizedCopilotSnapshot({
        db,
        labId: lab.id,
        labName: lab.name,
        currencyCode: lab.currencyCode,
        permissions,
        isPlatformAdmin
      }),
      db.query<{
        id: string;
        intent: string | null;
        actor_role: string | null;
        output_summary: string;
        model: string;
        provider: string | null;
        sources_used: string[] | null;
        recommendations: string[] | null;
        latency_ms: number | null;
        red_flag_triggered: boolean;
        user_feedback: string | null;
        created_at: string;
      }>(
        `SELECT id, intent, actor_role, output_summary, model, provider,
                sources_used, recommendations, latency_ms, red_flag_triggered,
                user_feedback, created_at
         FROM ai_interactions
         WHERE lab_id = $1 AND feature = 'operations_copilot'
         ORDER BY created_at DESC
         LIMIT 25`,
        [lab.id]
      )
    ]);

    const suggestedPrompts = [
      'How many samples are currently awaiting processing?',
      'Which department has the highest pending workload?',
      'Which tests have the longest turnaround times?',
      'What were our busiest days this month?',
      'Which operational areas need attention?'
    ];
    if (hasPerm('lab:inventory.read')) {
      suggestedPrompts.splice(3, 0, 'Which reagents are approaching expiry or low stock?');
    }
    if (hasPerm('lab:finance.read')) {
      suggestedPrompts.push('Summarize net revenue, outstanding balances, and unreconciled transactions.');
    }

    return NextResponse.json({
      providerStatus,
      entitlement: {
        planCode: entitlement.planCode,
        planName: entitlement.planName,
        aiCopilotIncluded: Boolean(entitlement.entitlements.aiCopilot)
      },
      suggestedPrompts,
      snapshot,
      history: historyRes.rows.map((h) => ({
        id: h.id,
        intent: h.intent || 'general_operations',
        actorRole: h.actor_role || 'staff',
        summary: h.output_summary,
        model: h.model,
        provider: h.provider || 'mock',
        sourcesUsed: h.sources_used || [],
        recommendations: h.recommendations || [],
        latencyMs: h.latency_ms,
        governanceBlocked: h.red_flag_triggered,
        userFeedback: h.user_feedback,
        createdAt: h.created_at
      }))
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to load AI Operations Copilot' }, { status: 500 });
  }
}

const AskCopilotSchema = z.object({
  question: z.string().trim().min(3, 'Please enter an operational question').max(800)
});

export async function POST(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:ai.use');
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, user, membership, permissions, isPlatformAdmin } = access;
  const startedAt = Date.now();

  try {
    const json = await req.json().catch(() => null);
    const parsed = AskCopilotSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid AI Copilot question' },
        { status: 400 }
      );
    }

    const rate = await checkRateLimit(db, `ai_copilot:${lab.id}:${user.id}`, 40, 60);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Rate limit reached. Try again in ${rate.retryAfterSeconds}s.` },
        { status: 429 }
      );
    }

    const sanitizedPrompt = redactDirectIdentifiers(parsed.data.question);
    const copilotResult = await runOperationsCopilot({
      db,
      labId: lab.id,
      labSlug: lab.slug,
      labName: lab.name,
      currencyCode: lab.currencyCode,
      permissions,
      isPlatformAdmin,
      question: sanitizedPrompt
    });

    const latencyMs = Math.max(1, Date.now() - startedAt);
    const actorRole = membership?.subRole || user.role;

    const insRes = await db.query<{ id: string }>(
      `INSERT INTO ai_interactions (
         user_id, lab_id, feature, prompt_hash, input_category, output_summary,
         model, latency_ms, red_flag_triggered, actor_role, intent, provider,
         sources_used, recommendations, governance_disclaimer
       )
       VALUES ($1, $2, 'operations_copilot', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14)
       RETURNING id`,
      [
        user.id,
        lab.id,
        computeDocumentHash(sanitizedPrompt),
        copilotResult.intent,
        copilotResult.answer.slice(0, 600),
        copilotResult.provider,
        latencyMs,
        copilotResult.governanceBlocked,
        actorRole,
        copilotResult.intent,
        copilotResult.provider.split(':')[0] || 'mock',
        JSON.stringify(copilotResult.sourcesUsed),
        JSON.stringify(copilotResult.recommendations),
        copilotResult.disclaimer
      ]
    );

    await recordAuditLog(db, {
      labId: lab.id,
      actorId: user.id,
      actorRole,
      action: copilotResult.governanceBlocked ? 'AI_GOVERNANCE_BLOCKED' : 'AI_COPILOT_QUERY',
      entityType: 'ai_interaction',
      entityId: insRes.rows[0].id,
      description: `AI Copilot query intent=${copilotResult.intent} sources=${copilotResult.sourcesUsed.join(',')}`,
      ipAddress: getClientIp(req)
    });

    return NextResponse.json({
      interactionId: insRes.rows[0].id,
      ...copilotResult,
      latencyMs
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'AI Copilot request failed' }, { status: 500 });
  }
}

const FeedbackSchema = z.object({
  interactionId: z.string().uuid(),
  feedback: z.enum(['helpful', 'flagged_inaccurate'])
});

export async function PATCH(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:ai.use');
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, user, membership } = access;

  try {
    const json = await req.json().catch(() => null);
    const parsed = FeedbackSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid AI feedback payload' }, { status: 400 });
    }

    const upd = await db.query<{ id: string }>(
      `UPDATE ai_interactions
       SET user_feedback = $3
       WHERE id = $1 AND lab_id = $2
       RETURNING id`,
      [parsed.data.interactionId, lab.id, parsed.data.feedback]
    );

    if (!upd.rows[0]) {
      return NextResponse.json({ error: 'AI interaction record not found in this laboratory' }, { status: 404 });
    }

    await recordAuditLog(db, {
      labId: lab.id,
      actorId: user.id,
      actorRole: membership?.subRole || user.role,
      action: 'AI_FEEDBACK_RECORDED',
      entityType: 'ai_interaction',
      entityId: upd.rows[0].id,
      description: `Marked AI Copilot response as ${parsed.data.feedback}`,
      ipAddress: getClientIp(req)
    });

    return NextResponse.json({ updated: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to save feedback' }, { status: 500 });
  }
}
