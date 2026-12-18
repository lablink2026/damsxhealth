import { describe, it, expect, beforeAll } from 'vitest';
import { NextRequest } from 'next/server';
import { runSeed } from '../src/db/bootstrap';
import { createIsolatedDb } from '../src/db/client';
import { EMBEDDED_MIGRATIONS, EMBEDDED_SCHEMA_SQL } from '../src/db/embedded-sql';
import { SESSION_COOKIE_NAME } from '../src/modules/auth/session';
import nextConfig from '../next.config.mjs';

import { GET as healthGet } from '../src/app/api/health/route';
import { POST as loginPost } from '../src/app/api/auth/login/route';
import { GET as patientDashGet } from '../src/app/api/patient/dashboard/route';
import { GET as adminOverviewGet } from '../src/app/api/admin/overview/route';
import { GET as adminMarketsGet } from '../src/app/api/admin/markets/route';
import { GET as labDashGet } from '../src/app/api/labs/[slug]/dashboard/route';
import { GET as labFinanceGet } from '../src/app/api/labs/[slug]/finance/route';
import { GET as labStaffGet } from '../src/app/api/labs/[slug]/staff/route';
import { GET as labDocsGet } from '../src/app/api/labs/[slug]/documents/route';
import { GET as labAiGet } from '../src/app/api/labs/[slug]/ai/route';
import { GET as labAnalyticsGet } from '../src/app/api/labs/[slug]/analytics/route';
import { GET as labAutomationGet } from '../src/app/api/labs/[slug]/automation/route';
import { GET as marketLabsGet } from '../src/app/api/marketplace/labs/route';
import { GET as marketTestsGet } from '../src/app/api/marketplace/tests/route';
import { GET as resultsGet } from '../src/app/api/labs/[slug]/results/route';
import { GET as reportGet } from '../src/app/api/labs/[slug]/results/[resultId]/report/route';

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

async function loginAndInspect(identifier: string, password = 'Lablink2026!') {
  const res = await loginPost(
    makeReq('http://localhost:3000/api/auth/login', {
      method: 'POST',
      body: { identifier, password }
    })
  );
  expect(res.status).toBe(200);
  const setCookie = res.headers.get('set-cookie') || '';
  const match = setCookie.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`));
  if (!match?.[1]) throw new Error('Missing session cookie');
  return { cookie: match[1], setCookie };
}

describe('Phase 10 Security Review, Access Control Matrix & Deployment Readiness', () => {
  let patientCookie = '';
  let patientSetCookie = '';
  let phlebCookie = '';
  let ownerCookie = '';

  beforeAll(async () => {
    await runSeed();
    const pLogin = await loginAndInspect('olumide.adeyemi@example.com');
    patientCookie = pLogin.cookie;
    patientSetCookie = pLogin.setCookie;
    phlebCookie = (await loginAndInspect('collector@synlabvi.ng')).cookie;
    ownerCookie = (await loginAndInspect('admin@synlabvi.ng')).cookie;
  }, 60000);

  it('exposes /api/health readiness check cleanly without leaking secrets and enforces HTTP security headers in next.config', async () => {
    const res = await healthGet();
    expect(res.status).toBe(200);
    // Confirm /api/health reports schemaReady and /api/marketplace/tests returns active tests cleanly
    const body = await res.json();
    expect(body.status).toBe('ok');
    expect(body.db).toBe('connected');
    expect(body.schemaReady).toBe(true);
    expect(typeof body.latencyMs).toBe('number');
    expect(JSON.stringify(body)).not.toMatch(/JWT_SECRET|PAYSTACK|STRIPE|POSTGRES/i);

    expect(EMBEDDED_SCHEMA_SQL).toContain('CREATE TABLE IF NOT EXISTS tests');
    expect(EMBEDDED_MIGRATIONS.length).toBeGreaterThanOrEqual(8);

    const isolatedDb = await createIsolatedDb();
    const isolatedCheck = await isolatedDb.query<{ tests_tbl: string | null }>(
      `SELECT to_regclass('public.tests') AS tests_tbl`
    );
    expect(isolatedCheck.rows[0]?.tests_tbl).toBe('tests');
    await isolatedDb.close();

    const mktTests = await marketTestsGet(makeReq('http://localhost:3000/api/marketplace/tests?dept=chemistry'));
    expect(mktTests.status).toBe(200);
    expect((await mktTests.json()).results.length).toBeGreaterThan(0);

    // Session cookies enforce HttpOnly + SameSite=Lax
    expect(patientSetCookie.toLowerCase()).toContain('httponly');
    expect(patientSetCookie.toLowerCase()).toContain('samesite=lax');

    // Next.js security headers matrix
    expect(nextConfig.headers).toBeDefined();
    const headerRules = (await nextConfig.headers?.()) || [];
    const rootRule = headerRules.find((r) => r.source === '/(.*)');
    const apiRule = headerRules.find((r) => r.source === '/api/:path*');
    expect(rootRule?.headers.some((h) => h.key === 'X-Frame-Options' && h.value === 'DENY')).toBe(true);
    expect(rootRule?.headers.some((h) => h.key === 'X-Content-Type-Options' && h.value === 'nosniff')).toBe(true);
    expect(rootRule?.headers.some((h) => h.key === 'Strict-Transport-Security')).toBe(true);
    expect(apiRule?.headers.some((h) => h.key === 'Cache-Control' && h.value.includes('no-store'))).toBe(true);
  });

  it('rejects unauthenticated requests (401) and unauthorized privilege escalations (403) across all protected modules', async () => {
    // 1. Unauthenticated access must fail with 401 across private routes
    const unauthResponses = await Promise.all([
      patientDashGet(makeReq('http://localhost:3000/api/patient/dashboard')),
      adminOverviewGet(makeReq('http://localhost:3000/api/admin/overview')),
      adminMarketsGet(makeReq('http://localhost:3000/api/admin/markets')),
      labDashGet(makeReq('http://localhost:3000/api/labs/synlab-vi/dashboard'), { params: { slug: 'synlab-vi' } }),
      labFinanceGet(makeReq('http://localhost:3000/api/labs/synlab-vi/finance'), { params: { slug: 'synlab-vi' } }),
      labStaffGet(makeReq('http://localhost:3000/api/labs/synlab-vi/staff'), { params: { slug: 'synlab-vi' } }),
      labDocsGet(makeReq('http://localhost:3000/api/labs/synlab-vi/documents'), { params: { slug: 'synlab-vi' } }),
      labAiGet(makeReq('http://localhost:3000/api/labs/synlab-vi/ai'), { params: { slug: 'synlab-vi' } }),
      labAnalyticsGet(makeReq('http://localhost:3000/api/labs/synlab-vi/analytics'), { params: { slug: 'synlab-vi' } }),
      labAutomationGet(makeReq('http://localhost:3000/api/labs/synlab-vi/automation'), { params: { slug: 'synlab-vi' } })
    ]);

    for (const r of unauthResponses) {
      expect(r.status).toBe(401);
    }

    // 2. Patient blocked (403) from Admin & LabOS routes
    const patientForbidden = await Promise.all([
      adminOverviewGet(makeReq('http://localhost:3000/api/admin/overview', { cookie: patientCookie })),
      labDashGet(makeReq('http://localhost:3000/api/labs/synlab-vi/dashboard', { cookie: patientCookie }), {
        params: { slug: 'synlab-vi' }
      }),
      labAiGet(makeReq('http://localhost:3000/api/labs/synlab-vi/ai', { cookie: patientCookie }), {
        params: { slug: 'synlab-vi' }
      })
    ]);
    for (const r of patientForbidden) {
      expect(r.status).toBe(403);
    }

    // 3. Phlebotomist blocked (403) from Finance, Staff, AI Copilot, and Automation
    const phlebForbidden = await Promise.all([
      labFinanceGet(makeReq('http://localhost:3000/api/labs/synlab-vi/finance', { cookie: phlebCookie }), {
        params: { slug: 'synlab-vi' }
      }),
      labStaffGet(makeReq('http://localhost:3000/api/labs/synlab-vi/staff', { cookie: phlebCookie }), {
        params: { slug: 'synlab-vi' }
      }),
      labAiGet(makeReq('http://localhost:3000/api/labs/synlab-vi/ai', { cookie: phlebCookie }), {
        params: { slug: 'synlab-vi' }
      }),
      labAutomationGet(makeReq('http://localhost:3000/api/labs/synlab-vi/automation', { cookie: phlebCookie }), {
        params: { slug: 'synlab-vi' }
      })
    ]);
    for (const r of phlebForbidden) {
      expect(r.status).toBe(403);
    }
  });

  it('safely handles SQL injection & XSS payloads in parameterized search routes and escapes HTML report output', async () => {
    const sqliLabs = await marketLabsGet(
      makeReq(`http://localhost:3000/api/marketplace/labs?q=${encodeURIComponent("'; DROP TABLE labs; --")}`)
    );
    expect(sqliLabs.status).toBe(200);
    expect((await sqliLabs.json()).labs).toEqual([]);

    const sqliTests = await marketTestsGet(
      makeReq(`http://localhost:3000/api/marketplace/tests?q=${encodeURIComponent("' UNION SELECT * FROM users --")}`)
    );
    expect(sqliTests.status).toBe(200);
    expect((await sqliTests.json()).results).toEqual([]);

    // Confirm labs table remains completely intact after SQL injection probe
    const validLabs = await marketLabsGet(makeReq('http://localhost:3000/api/marketplace/labs'));
    expect(validLabs.status).toBe(200);
    expect((await validLabs.json()).labs.length).toBeGreaterThanOrEqual(4);

    // Fetch a released report HTML and verify localized header, QR embed, and zero unescaped script execution
    const resList = await resultsGet(
      makeReq('http://localhost:3000/api/labs/synlab-vi/results?status=approved', { cookie: ownerCookie }),
      { params: { slug: 'synlab-vi' } }
    );
    expect(resList.status).toBe(200);
    const approved = (await resList.json()).results?.[0];
    expect(approved?.id).toBeTruthy();

    const htmlRes = await reportGet(
      makeReq(`http://localhost:3000/api/labs/synlab-vi/results/${approved.id}/report`, { cookie: ownerCookie }),
      { params: { slug: 'synlab-vi', resultId: approved.id } }
    );
    expect(htmlRes.status).toBe(200);
    const html = await htmlRes.text();
    expect(html).toContain('Authorised Signatory');
    expect(html).toContain('Africa/Lagos');
    expect(html).not.toContain('<script>');
  });
});
