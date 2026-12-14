import { describe, it, expect, beforeAll } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '../src/db/client';
import { runSeed } from '../src/db/bootstrap';

import { GET as getLabs } from '../src/app/api/marketplace/labs/route';
import { GET as getTests } from '../src/app/api/marketplace/tests/route';
import { GET as verifyReport } from '../src/app/api/verify/[token]/route';
import { POST as postAi } from '../src/app/api/ai/route';
import { POST as loginPost } from '../src/app/api/auth/login/route';
import { GET as patientDashboardGet } from '../src/app/api/patient/dashboard/route';
import { GET as adminLabsGet, PATCH as adminLabsPatch } from '../src/app/api/admin/labs/route';
import { POST as applyLabPost } from '../src/app/api/labs/apply/route';
import { POST as bookingsPost } from '../src/app/api/bookings/route';
import { POST as webhookPost } from '../src/app/api/webhooks/paystack/route';
import { SESSION_COOKIE_NAME } from '../src/modules/auth/session';

function makeReq(url: string, opts?: { method?: string; body?: any; cookie?: string; headers?: Record<string, string> }) {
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

describe('Phase 2 Real API Route Handlers Integration Suite', () => {
  beforeAll(async () => {
    const db = await getDb();
    await runSeed(db);
  });

  it('GET /api/marketplace/labs and /api/marketplace/tests query real seeded DB records', async () => {
    const labsRes = await getLabs(makeReq('http://localhost:3000/api/marketplace/labs'));
    expect(labsRes.status).toBe(200);
    const labsJson = await labsRes.json();
    expect(labsJson.labs.length).toBeGreaterThanOrEqual(4);
    expect(labsJson.labs[0].isSeedDemo).toBe(true);

    const testsRes = await getTests(makeReq('http://localhost:3000/api/marketplace/tests?dept=chemistry&sort=price_asc'));
    expect(testsRes.status).toBe(200);
    const testsJson = await testsRes.json();
    expect(testsJson.results.length).toBeGreaterThan(10);
  });

  it('GET /api/verify/[token] verifies Ed25519 signature & rejects unknown tokens', async () => {
    const validRes = await verifyReport(
      makeReq('http://localhost:3000/api/verify/verify-tok-hist-fbs-3'),
      { params: { token: 'verify-tok-hist-fbs-3' } }
    );
    expect(validRes.status).toBe(200);
    const validBody = await validRes.json();
    expect(validBody.status).toBe('valid');
    expect(validBody.signatureVerified).toBe(true);
    expect(validBody.patientMasked.initials).toBe('O. A.');

    const supRes = await verifyReport(
      makeReq('http://localhost:3000/api/verify/verify-tok-hist-fbs-superseded'),
      { params: { token: 'verify-tok-hist-fbs-superseded' } }
    );
    const supBody = await supRes.json();
    expect(supBody.status).toBe('superseded');
    expect(supBody.supersededByToken).toBe('verify-tok-hist-fbs-3');

    const badRes = await verifyReport(
      makeReq('http://localhost:3000/api/verify/tok_fake_arbitrary_123'),
      { params: { token: 'tok_fake_arbitrary_123' } }
    );
    expect(badRes.status).toBe(404);
  });

  it('POST /api/ai handles homepage { query } contract safely and returns tests + disclaimer', async () => {
    const res = await postAi(
      makeReq('http://localhost:3000/api/ai', {
        method: 'POST',
        body: { query: 'High fever, chills, body weakness and headache', feature: 'smart_test_finder' }
      })
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.isEmergency).toBe(false);
    expect(json.recommendedTests.length).toBeGreaterThan(0);
    expect(json.disclaimer).toContain('DISCLAIMER');
  });

  it('Enforces strict auth + RBAC on patient dashboard & admin queue, and persists booking + webhook', async () => {
    // 1. Unauthenticated /api/patient/dashboard returns 401
    const unauthDash = await patientDashboardGet(makeReq('http://localhost:3000/api/patient/dashboard'));
    expect(unauthDash.status).toBe(401);

    // 2. Patient login issues httpOnly session cookie
    const loginRes = await loginPost(
      makeReq('http://localhost:3000/api/auth/login', {
        method: 'POST',
        body: { identifier: 'olumide.adeyemi@example.com', password: 'Lablink2026!' }
      })
    );
    expect(loginRes.status).toBe(200);
    const cookieVal = loginRes.cookies.get(SESSION_COOKIE_NAME)?.value;
    expect(cookieVal).toBeTruthy();

    // 3. Authenticated patient loads real dashboard
    const dashRes = await patientDashboardGet(
      makeReq('http://localhost:3000/api/patient/dashboard', { cookie: cookieVal })
    );
    expect(dashRes.status).toBe(200);
    const dashJson = await dashRes.json();
    expect(dashJson.profile.fullName).toBe('Olumide Adeyemi');
    expect(dashJson.results.length).toBeGreaterThanOrEqual(3);

    // 4. Patient cannot access admin queue (403)
    const forbiddenAdmin = await adminLabsGet(
      makeReq('http://localhost:3000/api/admin/labs', { cookie: cookieVal })
    );
    expect(forbiddenAdmin.status).toBe(403);

    // 5. Patient places real booking -> DB writes -> Paystack webhook marks paid idempotently
    const bookRes = await bookingsPost(
      makeReq('http://localhost:3000/api/bookings', {
        method: 'POST',
        cookie: cookieVal,
        body: {
          labSlug: 'synlab-vi',
          testCodes: ['FBS', 'FBC'],
          collectionType: 'walk_in',
          scheduledDate: '2026-12-22',
          scheduledSlot: '08:30 - 09:30 AM',
          paymentOption: 'paystack'
        }
      })
    );
    expect(bookRes.status).toBe(201);
    const bookJson = await bookRes.json();
    expect(bookJson.booking.paymentReference).toBeTruthy();
    expect(bookJson.authorizationUrl).toContain('/checkout/mock-paystack');

    const webhookPayload = JSON.stringify({
      event: 'charge.success',
      data: {
        reference: bookJson.booking.paymentReference,
        amount: bookJson.booking.totalKobo,
        channel: 'card'
      }
    });

    const wh1 = await webhookPost(
      makeReq('http://localhost:3000/api/webhooks/paystack', {
        method: 'POST',
        body: webhookPayload,
        headers: { 'x-paystack-signature': 'mock_valid_signature' }
      })
    );
    expect(wh1.status).toBe(200);
    const wh1Json = await wh1.json();
    expect(wh1Json.status).toBe('success');

    // Replay same webhook -> persistent DB idempotency
    const wh2 = await webhookPost(
      makeReq('http://localhost:3000/api/webhooks/paystack', {
        method: 'POST',
        body: webhookPayload,
        headers: { 'x-paystack-signature': 'mock_valid_signature' }
      })
    );
    expect(wh2.status).toBe(200);
    const wh2Json = await wh2.json();
    expect(wh2Json.message).toBe('Event already processed');
  });

  it('POST /api/labs/apply creates pending lab and Platform Admin verifies it via /api/admin/labs', async () => {
    const applyRes = await applyLabPost(
      makeReq('http://localhost:3000/api/labs/apply', {
        method: 'POST',
        body: {
          facilityName: 'Lekki Specialist Diagnostics Test',
          licenseNumber: 'MLSCN/LAB/2026/8888',
          cacNumber: 'RC-778899',
          directorName: 'Dr. Tunde Adewale',
          email: `director-${Date.now()}@lekkidiag.ng`,
          phone: `+234809${Math.floor(1000000 + Math.random() * 8999999)}`,
          state: 'Lagos',
          lga: 'Eti-Osa',
          address: '22 Admiralty Road, Lekki',
          homePhlebotomy: true
        }
      })
    );
    expect(applyRes.status).toBe(201);
    const applyJson = await applyRes.json();
    expect(applyJson.application.status).toBe('pending');

    // Login as Platform Admin
    const adminLogin = await loginPost(
      makeReq('http://localhost:3000/api/auth/login', {
        method: 'POST',
        body: { identifier: 'admin@lablink.ng', password: 'Lablink2026!' }
      })
    );
    expect(adminLogin.status).toBe(200);
    const adminCookie = adminLogin.cookies.get(SESSION_COOKIE_NAME)?.value;

    const patchRes = await adminLabsPatch(
      makeReq('http://localhost:3000/api/admin/labs', {
        method: 'PATCH',
        cookie: adminCookie,
        body: { labId: applyJson.application.labId, status: 'verified' }
      })
    );
    expect(patchRes.status).toBe(200);
    const patchJson = await patchRes.json();
    expect(patchJson.lab.verification_status).toBe('verified');
  });
});
