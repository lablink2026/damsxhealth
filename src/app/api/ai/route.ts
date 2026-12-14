import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '../../../db/client';
import { ensureDemoBootstrapped } from '../../../db/bootstrap';
import { getAIProvider } from '../../../modules/ai';
import { redactDirectIdentifiers } from '../../../modules/ai/redaction';
import { getAuthenticatedUser } from '../../../modules/auth/session';
import { computeDocumentHash } from '../../../modules/results/crypto';
import { checkRateLimit, getClientIp } from '../../../modules/security/rate-limit';

const AIRequestSchema = z.object({
  prompt: z.string().trim().max(1500).optional(),
  query: z.string().trim().max(1500).optional(),
  feature: z.enum(['smart_test_finder', 'result_explainer', 'nl_search', 'general']).optional()
});

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  try {
    const json = await req.json().catch(() => null);
    const parsed = AIRequestSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid AI request payload' }, { status: 400 });
    }

    const rawInput = (parsed.data.prompt || parsed.data.query || '').trim();
    if (!rawInput) {
      return NextResponse.json({ error: 'Missing prompt or query text' }, { status: 400 });
    }

    const feature = parsed.data.feature || (parsed.data.query ? 'smart_test_finder' : 'general');
    const db = await getDb();
    await ensureDemoBootstrapped(db);

    const ip = getClientIp(req);
    const rate = await checkRateLimit(db, `ai:${ip}`, 30, 60);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Rate limit reached. Please wait ${rate.retryAfterSeconds}s.` },
        { status: 429 }
      );
    }

    const user = await getAuthenticatedUser(req);

    // 1. Redact direct personal identifiers (NDPA 2023 compliance)
    const sanitizedText = redactDirectIdentifiers(rawInput);

    // 2. Prefix feature intent so provider routes accurately without altering caller prompts
    const prefixedPrompt =
      feature === 'smart_test_finder' && !sanitizedText.toLowerCase().includes('smart test finder')
        ? `Smart Test Finder: ${sanitizedText}`
        : feature === 'result_explainer' && !sanitizedText.toLowerCase().includes('result explainer')
          ? `Result Explainer: ${sanitizedText}`
          : sanitizedText;

    // 3. Call LLM Provider with non-diagnostic guardrails
    const aiProvider = getAIProvider();
    const completion = await aiProvider.complete(prefixedPrompt);

    let parsedResponse: Record<string, any> = {};
    try {
      parsedResponse = JSON.parse(completion);
    } catch {
      parsedResponse = { text: completion };
    }

    const disclaimer =
      parsedResponse.disclaimer ||
      'DISCLAIMER: Informational and assistive only. Not a medical diagnosis. Consult a qualified medical practitioner.';

    const isEmergency = Boolean(parsedResponse.isEmergency);
    const message = parsedResponse.emergencyEscalation || parsedResponse.message || parsedResponse.explanation || '';
    const latencyMs = Math.max(1, Date.now() - startedAt);

    // 4. Audit log AI interaction without storing raw PHI text
    await db.query(
      `INSERT INTO ai_interactions (user_id, lab_id, feature, prompt_hash, input_category, output_summary, model, latency_ms, red_flag_triggered)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        user?.id ?? null,
        user?.labId ?? null,
        feature,
        computeDocumentHash(sanitizedText),
        isEmergency ? 'emergency_red_flag' : feature,
        String(parsedResponse.summary || parsedResponse.explanation || parsedResponse.emergencyEscalation || 'ok').slice(0, 400),
        aiProvider.name,
        latencyMs,
        isEmergency
      ]
    );

    return NextResponse.json({
      feature,
      isEmergency,
      isCritical: Boolean(parsedResponse.isCritical),
      message,
      summary: parsedResponse.summary || parsedResponse.statusDescription || parsedResponse.explanation || '',
      recommendedTests: Array.isArray(parsedResponse.recommendedTests) ? parsedResponse.recommendedTests : [],
      explanation: parsedResponse.explanation || parsedResponse.statusDescription || '',
      whatItMeans: parsedResponse.whatItMeans || '',
      suggestedNextSteps: parsedResponse.suggestedNextSteps || parsedResponse.action || '',
      disclaimer,
      result: parsedResponse
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'AI request failed' }, { status: 500 });
  }
}
