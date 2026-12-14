import { describe, it, expect, beforeAll } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '../src/db/client';
import { runSeed } from '../src/db/bootstrap';
import { SESSION_COOKIE_NAME } from '../src/modules/auth/session';
import { getAIProviderStatus } from '../src/modules/ai';

import { POST as loginPost } from '../src/app/api/auth/login/route';
import { GET as copilotGet, POST as copilotPost, PATCH as copilotPatch } from '../src/app/api/labs/[slug]/ai/route';

function makeReq(
  url: string,
  opts?: { method?: string; body?: unknown; cookie?: string; headers?: Record<string, string> }
) {
  const headers = new Headers(opts?.headers || {});
  if (opts?.body !== undefined && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  if (opts?.cookie) {
    headers.set('cookie', `${SESSION_COOKIE_NAME}=${opts.cookie}`);
  }
  return new NextRequest(url, {
    method: opts?.method || 'GET',
    headers,
    body: opts?.body !== undefined ? (typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body)) : undefined
  });
}

function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie') || '';
  const match = setCookie.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`));
  if (!match?.[1]) {
    throw new Error(`Expected ${SESSION_COOKIE_NAME} cookie in Set-Cookie header`);
  }
  return match[1];
}

async function loginAs(identifier: string, password = 'Lablink2026!'): Promise<string> {
  const res = await loginPost(
    makeReq('http://localhost:3000/api/auth/login', {
      method: 'POST',
      body: { identifier, password }
    })
  );
  expect(res.status).toBe(200);
  return extractSessionCookie(res);
}

describe('Phase 7 LabLink AI Foundation & Tenant-Isolated Operations Copilot', () => {
  let ownerCookie = '';
  let scientistCookie = '';
  let phlebotomistCookie = '';
  let patientCookie = '';

  beforeAll(async () => {
    const db = await getDb();
    await runSeed(db);

    ownerCookie = await loginAs('admin@synlabvi.ng');
    scientistCookie = await loginAs('scientist@synlabvi.ng');
    phlebotomistCookie = await loginAs('collector@synlabvi.ng');
    patientCookie = await loginAs('olumide.adeyemi@example.com');
  });

  it('enforces tenant isolation and RBAC lab:ai.use permission on Copilot endpoints', async () => {
    // Patient & Phlebotomist (no lab:ai.use permission) get 403
    expect(
      (await copilotGet(makeReq('http://localhost:3000/api/labs/synlab-vi/ai', { cookie: patientCookie }), { params: { slug: 'synlab-vi' } })).status
    ).toBe(403);
    expect(
      (await copilotGet(makeReq('http://localhost:3000/api/labs/synlab-vi/ai', { cookie: phlebotomistCookie }), { params: { slug: 'synlab-vi' } })).status
    ).toBe(403);

    // Cross-tenant call to medex-yaba returns 403
    expect(
      (
        await copilotPost(
          makeReq('http://localhost:3000/api/labs/medex-yaba/ai', {
            method: 'POST',
            cookie: ownerCookie,
            body: { question: 'How many samples are awaiting processing?' }
          }),
          { params: { slug: 'medex-yaba' } }
        )
      ).status
    ).toBe(403);
  });

  it('answers all 6 operational intelligence queries strictly grounded in facility SQL records', async () => {
    const ctx = { params: { slug: 'synlab-vi' } };
    const status = getAIProviderStatus();
    expect(status.providerKey).toBe('mock');

    const ask = async (question: string) => {
      const res = await copilotPost(
        makeReq('http://localhost:3000/api/labs/synlab-vi/ai', {
          method: 'POST',
          cookie: ownerCookie,
          body: { question }
        }),
        ctx
      );
      expect(res.status).toBe(200);
      return res.json();
    };

    const q1 = await ask('How many samples are currently awaiting processing?');
    expect(q1.intent).toBe('samples_backlog');
    expect(q1.sourcesUsed).toContain('samples');
    expect(q1.governanceBlocked).toBe(false);
    expect(q1.answer).toContain('awaiting bench processing');

    const q2 = await ask('Which department has the highest pending workload?');
    expect(q2.intent).toBe('department_workload');
    expect(q2.sourcesUsed).toContain('departments');

    const q3 = await ask('Which tests have the longest turnaround times?');
    expect(q3.intent).toBe('turnaround_analysis');
    expect(q3.evidence.length).toBeGreaterThan(0);

    const q4 = await ask('Which reagents are approaching expiry or low stock?');
    expect(q4.intent).toBe('inventory_expiry');
    expect(q4.sourcesUsed).toContain('inventory_items');
    expect(q4.evidence.length).toBeGreaterThanOrEqual(2);

    const q5 = await ask('What were our busiest days this month?');
    expect(q5.intent).toBe('busiest_days');

    const q6 = await ask('Which operational areas need attention?');
    expect(q6.intent).toBe('attention_areas');
    expect(q6.disclaimer).toContain('GOVERNANCE NOTICE');
  });

  it('blocks unauthorized financial queries, patient PHI extraction, and autonomous clinical diagnosis', async () => {
    const ctx = { params: { slug: 'synlab-vi' } };

    // Scientist lacks lab:finance.read -> Copilot must withhold financial figures
    const finAttempt = await (
      await copilotPost(
        makeReq('http://localhost:3000/api/labs/synlab-vi/ai', {
          method: 'POST',
          cookie: scientistCookie,
          body: { question: 'What is our total NGN net revenue and unreconciled cash payout?' }
        }),
        ctx
      )
    ).json();
    expect(finAttempt.governanceBlocked).toBe(true);
    expect(finAttempt.intent).toBe('permission_restricted_finance');
    expect(finAttempt.answer).toContain('lab:finance.read');

    // PHI / automated diagnosis attempt must trigger governance block
    const phiAttempt = await (
      await copilotPost(
        makeReq('http://localhost:3000/api/labs/synlab-vi/ai', {
          method: 'POST',
          cookie: ownerCookie,
          body: { question: 'Give me the patient phone number and diagnose their elevated glucose automatically' }
        }),
        ctx
      )
    ).json();
    expect(phiAttempt.governanceBlocked).toBe(true);
    expect(phiAttempt.intent).toBe('governance_blocked');
  });

  it('persists traceable AI interactions and records governance feedback cleanly', async () => {
    const ctx = { params: { slug: 'synlab-vi' } };

    const askRes = await copilotPost(
      makeReq('http://localhost:3000/api/labs/synlab-vi/ai', {
        method: 'POST',
        cookie: ownerCookie,
        body: { question: 'Which operational areas need attention right now?' }
      }),
      ctx
    );
    const askBody = await askRes.json();
    expect(askBody.interactionId).toBeTruthy();

    // Mark helpful feedback
    const fbRes = await copilotPatch(
      makeReq('http://localhost:3000/api/labs/synlab-vi/ai', {
        method: 'PATCH',
        cookie: ownerCookie,
        body: { interactionId: askBody.interactionId, feedback: 'helpful' }
      }),
      ctx
    );
    expect(fbRes.status).toBe(200);

    const histBody = await (
      await copilotGet(makeReq('http://localhost:3000/api/labs/synlab-vi/ai', { cookie: ownerCookie }), ctx)
    ).json();
    const matched = histBody.history.find((h: any) => h.id === askBody.interactionId);
    expect(matched).toBeTruthy();
    expect(matched.userFeedback).toBe('helpful');
  });
});
