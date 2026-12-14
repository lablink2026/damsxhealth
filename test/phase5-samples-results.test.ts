import { describe, it, expect, beforeAll } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '../src/db/client';
import { runSeed } from '../src/db/bootstrap';
import { SESSION_COOKIE_NAME } from '../src/modules/auth/session';

import { POST as loginPost } from '../src/app/api/auth/login/route';
import { POST as bookingsPatientPost } from '../src/app/api/bookings/route';
import { GET as patientDashGet } from '../src/app/api/patient/dashboard/route';
import { GET as verifyGet } from '../src/app/api/verify/[token]/route';
import { GET as samplesGet, POST as samplesPost } from '../src/app/api/labs/[slug]/samples/route';
import { PATCH as samplePatch } from '../src/app/api/labs/[slug]/samples/[sampleId]/route';
import { GET as catalogGet, POST as catalogPost, PATCH as catalogPatch } from '../src/app/api/labs/[slug]/catalog/route';
import { GET as resultsGet, POST as resultsPost } from '../src/app/api/labs/[slug]/results/route';
import { PATCH as resultPatch } from '../src/app/api/labs/[slug]/results/[resultId]/route';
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

describe('Phase 5 Sample Tracking, Test Catalog, Reference Intervals & Clinical Result Sign-Off', () => {
  let ownerCookie = '';
  let scientistCookie = '';
  let approverCookie = '';
  let phlebotomistCookie = '';
  let patientCookie = '';
  const suffix = Date.now().toString(36);

  beforeAll(async () => {
    const db = await getDb();
    await runSeed(db);

    ownerCookie = await loginAs('admin@synlabvi.ng');
    scientistCookie = await loginAs('scientist@synlabvi.ng');
    approverCookie = await loginAs('approver@synlabvi.ng');
    phlebotomistCookie = await loginAs('collector@synlabvi.ng');
    patientCookie = await loginAs('olumide.adeyemi@example.com');
  });

  it('enforces cross-tenant isolation and RBAC across samples, catalog & results routes', async () => {
    const crossCtx = { params: { slug: 'medex-yaba' } };

    expect(
      (await samplesGet(makeReq('http://localhost:3000/api/labs/medex-yaba/samples', { cookie: ownerCookie }), crossCtx)).status
    ).toBe(403);
    expect(
      (await catalogGet(makeReq('http://localhost:3000/api/labs/medex-yaba/catalog', { cookie: ownerCookie }), crossCtx)).status
    ).toBe(403);
    expect(
      (await resultsGet(makeReq('http://localhost:3000/api/labs/medex-yaba/results', { cookie: ownerCookie }), crossCtx)).status
    ).toBe(403);

    // Phlebotomist cannot access clinical results (403); Scientist cannot edit test catalog pricing (403)
    expect(
      (await resultsGet(makeReq('http://localhost:3000/api/labs/synlab-vi/results', { cookie: phlebotomistCookie }), { params: { slug: 'synlab-vi' } })).status
    ).toBe(403);
    expect(
      (
        await catalogPost(
          makeReq('http://localhost:3000/api/labs/synlab-vi/catalog', {
            method: 'POST',
            cookie: scientistCookie,
            body: {
              action: 'create_test',
              code: 'UNAUTH',
              name: 'Blocked Test',
              sampleType: 'Blood',
              priceKobo: 100000,
              turnaroundHours: 2
            }
          }),
          { params: { slug: 'synlab-vi' } }
        )
      ).status
    ).toBe(403);
  });

  it('manages test catalog items, result_type, pricing updates, and critical reference intervals', async () => {
    const ctx = { params: { slug: 'synlab-vi' } };
    const code = `K${suffix.slice(-5).toUpperCase()}`;

    const createTestRes = await catalogPost(
      makeReq('http://localhost:3000/api/labs/synlab-vi/catalog', {
        method: 'POST',
        cookie: ownerCookie,
        body: {
          action: 'create_test',
          code,
          name: `Serum Potassium (${suffix})`,
          sampleType: 'Lithium Heparin Plasma',
          priceKobo: 450000,
          turnaroundHours: 3,
          resultType: 'numerical',
          preparationNotes: 'Avoid hemolysis during draw'
        }
      }),
      ctx
    );
    expect(createTestRes.status).toBe(201);
    const createdTest = (await createTestRes.json()).test;

    // Add reference range with critical low/high thresholds
    const rangeRes = await catalogPost(
      makeReq('http://localhost:3000/api/labs/synlab-vi/catalog', {
        method: 'POST',
        cookie: ownerCookie,
        body: {
          action: 'add_reference_range',
          testId: createdTest.id,
          parameterName: 'Potassium (K+)',
          lowValue: 3.5,
          highValue: 5.1,
          criticalLow: 2.8,
          criticalHigh: 6.2,
          unit: 'mmol/L',
          sex: 'all'
        }
      }),
      ctx
    );
    expect(rangeRes.status).toBe(201);

    // Update price & turnaround
    const patchRes = await catalogPatch(
      makeReq('http://localhost:3000/api/labs/synlab-vi/catalog', {
        method: 'PATCH',
        cookie: ownerCookie,
        body: {
          action: 'update_test',
          testId: createdTest.id,
          priceKobo: 500000,
          turnaroundHours: 2
        }
      }),
      ctx
    );
    expect(patchRes.status).toBe(200);

    const listBody = await (await catalogGet(makeReq('http://localhost:3000/api/labs/synlab-vi/catalog', { cookie: ownerCookie }), ctx)).json();
    const match = listBody.tests.find((t: any) => t.id === createdTest.id);
    expect(match.priceKobo).toBe(500000);
    expect(match.turnaroundHours).toBe(2);
    expect(match.referenceRanges.length).toBe(1);
    expect(match.referenceRanges[0].criticalHigh).toBe(6.2);
  });

  it('tracks full 7-stage specimen lifecycle and rejection/recollection exceptions with role separation', async () => {
    const ctx = { params: { slug: 'synlab-vi' } };

    // Create booking first
    const bookRes = await bookingsPatientPost(
      makeReq('http://localhost:3000/api/bookings', {
        method: 'POST',
        cookie: patientCookie,
        body: {
          labSlug: 'synlab-vi',
          testCodes: ['FBS'],
          collectionType: 'walk_in',
          scheduledDate: '2026-12-26',
          scheduledSlot: '09:00 - 10:00 AM',
          paymentOption: 'pay_at_lab'
        }
      })
    );
    expect(bookRes.status).toBe(201);
    const bookingId = (await bookRes.json()).booking.id;

    // 1. Register specimen (REGISTERED)
    const regRes = await samplesPost(
      makeReq('http://localhost:3000/api/labs/synlab-vi/samples', {
        method: 'POST',
        cookie: phlebotomistCookie,
        body: {
          bookingId,
          sampleType: 'Fluoride Oxalate Plasma',
          initialStage: 'registered'
        }
      }),
      ctx
    );
    expect(regRes.status).toBe(201);
    const sampleId = (await regRes.json()).sample.id;

    // 2. Recollection requires valid reason (400 if short)
    expect(
      (
        await samplePatch(
          makeReq(`http://localhost:3000/api/labs/synlab-vi/samples/${sampleId}`, {
            method: 'PATCH',
            cookie: phlebotomistCookie,
            body: { stage: 'recollection_requested', rejectionReason: 'no' }
          }),
          { params: { slug: 'synlab-vi', sampleId } }
        )
      ).status
    ).toBe(400);

    // 3. Move through COLLECTED -> RECEIVED -> PROCESSING -> COMPLETED -> VALIDATED -> RELEASED
    const transition = async (cookie: string, stage: string) =>
      samplePatch(
        makeReq(`http://localhost:3000/api/labs/synlab-vi/samples/${sampleId}`, {
          method: 'PATCH',
          cookie,
          body: { stage }
        }),
        { params: { slug: 'synlab-vi', sampleId } }
      );

    const colRes = await transition(phlebotomistCookie, 'collected');
    expect(colRes.status, await colRes.clone().text()).toBe(200);
    // Phlebotomist cannot process bench (403)
    expect((await transition(phlebotomistCookie, 'processing')).status).toBe(403);
    const recRes = await transition(scientistCookie, 'received');
    expect(recRes.status, await recRes.clone().text()).toBe(200);
    expect((await transition(scientistCookie, 'processing')).status).toBe(200);
    expect((await transition(scientistCookie, 'completed')).status).toBe(200);
    // Scientist CANNOT validate or release specimen (403)
    expect((await transition(scientistCookie, 'validated')).status).toBe(403);
    // Approver/QA CAN validate and release
    expect((await transition(approverCookie, 'validated')).status).toBe(200);
    expect((await transition(approverCookie, 'released')).status).toBe(200);

    const sBody = await (
      await samplesGet(makeReq('http://localhost:3000/api/labs/synlab-vi/samples', { cookie: ownerCookie }), ctx)
    ).json();
    const tracked = sBody.samples.find((s: any) => s.id === sampleId);
    expect(tracked.currentStage).toBe('released');
    expect(tracked.events.length).toBeGreaterThanOrEqual(7);
  });

  it('enforces draft isolation, critical auto-flagging, duty-separated release, QR verify & amendment superseding', async () => {
    const ctx = { params: { slug: 'synlab-vi' } };

    // 1. Place FBS booking
    const bookRes = await bookingsPatientPost(
      makeReq('http://localhost:3000/api/bookings', {
        method: 'POST',
        cookie: patientCookie,
        body: {
          labSlug: 'synlab-vi',
          testCodes: ['FBS'],
          collectionType: 'walk_in',
          scheduledDate: '2026-12-27',
          scheduledSlot: '10:00 - 11:00 AM',
          paymentOption: 'pay_at_lab'
        }
      })
    );
    expect(bookRes.status).toBe(201);
    const booking = (await bookRes.json()).booking;
    const fbsTestId = booking.tests[0].id;

    // 2. Scientist enters critical glucose reading (450 mg/dL >= critical_high 400)
    const entryRes = await resultsPost(
      makeReq('http://localhost:3000/api/labs/synlab-vi/results', {
        method: 'POST',
        cookie: scientistCookie,
        body: {
          bookingId: booking.id,
          testId: fbsTestId,
          clinicalNotes: 'Repeat critical glucose verified on Cobas analyzer',
          values: [{ parameterName: 'Glucose', value: '450', unit: 'mg/dL' }]
        }
      }),
      ctx
    );
    expect(entryRes.status).toBe(201);
    const entryData = await entryRes.json();
    expect(entryData.result.status).toBe('draft');
    expect(entryData.result.criticalFlag).toBe(true);
    expect(entryData.result.values[0].flag).toBe('critical');
    const resultId = entryData.result.id;

    // Draft result MUST NOT appear on patient portal before authorized release
    const patientBefore = await (
      await patientDashGet(makeReq('http://localhost:3000/api/patient/dashboard', { cookie: patientCookie }))
    ).json();
    expect(patientBefore.results.some((r: any) => r.id === resultId)).toBe(false);

    // 3. Scientist CANNOT validate (403) or release (403)
    expect(
      (
        await resultPatch(
          makeReq(`http://localhost:3000/api/labs/synlab-vi/results/${resultId}`, {
            method: 'PATCH',
            cookie: scientistCookie,
            body: { action: 'validate' }
          }),
          { params: { slug: 'synlab-vi', resultId } }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await resultPatch(
          makeReq(`http://localhost:3000/api/labs/synlab-vi/results/${resultId}`, {
            method: 'PATCH',
            cookie: scientistCookie,
            body: { action: 'release' }
          }),
          { params: { slug: 'synlab-vi', resultId } }
        )
      ).status
    ).toBe(403);

    // 4. Approver validates and releases -> mints Ed25519 signature & QR verification token
    expect(
      (
        await resultPatch(
          makeReq(`http://localhost:3000/api/labs/synlab-vi/results/${resultId}`, {
            method: 'PATCH',
            cookie: approverCookie,
            body: { action: 'validate', validationNotes: 'Critical hyperglycemia alert phoned to patient physician' }
          }),
          { params: { slug: 'synlab-vi', resultId } }
        )
      ).status
    ).toBe(200);

    const relRes = await resultPatch(
      makeReq(`http://localhost:3000/api/labs/synlab-vi/results/${resultId}`, {
        method: 'PATCH',
        cookie: approverCookie,
        body: { action: 'release' }
      }),
      { params: { slug: 'synlab-vi', resultId } }
    );
    expect(relRes.status).toBe(200);
    const relBody = await relRes.json();
    expect(relBody.status).toBe('approved');
    const token1 = relBody.verificationToken;
    expect(token1).toMatch(/^v1_/);

    // Public QR verify endpoint confirms valid Ed25519 signature
    const ver1Res = await verifyGet(makeReq(`http://localhost:3000/api/verify/${token1}`), { params: { token: token1 } });
    expect(ver1Res.status).toBe(200);
    const ver1Body = await ver1Res.json();
    expect(ver1Body.status).toBe('valid');
    expect(ver1Body.signatureVerified).toBe(true);
    expect(ver1Body.report.parameters[0].flag).toBe('critical');

    // Printable clinical HTML report renders with QR Data URL
    const repHtmlRes = await reportGet(
      makeReq(`http://localhost:3000/api/labs/synlab-vi/results/${resultId}/report`, { cookie: ownerCookie }),
      { params: { slug: 'synlab-vi', resultId } }
    );
    expect(repHtmlRes.status).toBe(200);
    const repHtml = await repHtmlRes.text();
    expect(repHtml).toContain('data:image/png;base64');
    expect(repHtml).toContain('450');

    // Patient portal NOW shows the released report
    const patientAfter = await (
      await patientDashGet(makeReq('http://localhost:3000/api/patient/dashboard', { cookie: patientCookie }))
    ).json();
    expect(patientAfter.results.some((r: any) => r.id === resultId && r.token === token1)).toBe(true);

    // 5. Authorized signatory amends report -> supersedes token1 cleanly
    const amendRes = await resultPatch(
      makeReq(`http://localhost:3000/api/labs/synlab-vi/results/${resultId}`, {
        method: 'PATCH',
        cookie: approverCookie,
        body: {
          action: 'amend',
          reason: 'Corrected dilution factor after duplicate rerun',
          values: [{ parameterName: 'Glucose', value: '225', unit: 'mg/dL' }]
        }
      }),
      { params: { slug: 'synlab-vi', resultId } }
    );
    expect(amendRes.status).toBe(200);
    const token2 = (await amendRes.json()).verificationToken;
    expect(token2).not.toBe(token1);

    const verOld = await (await verifyGet(makeReq(`http://localhost:3000/api/verify/${token1}`), { params: { token: token1 } })).json();
    expect(verOld.status).toBe('superseded');
    expect(verOld.supersededByToken).toBe(token2);

    const verNew = await (await verifyGet(makeReq(`http://localhost:3000/api/verify/${token2}`), { params: { token: token2 } })).json();
    expect(verNew.status).toBe('valid');
    expect(verNew.signatureVerified).toBe(true);
    expect(verNew.report.parameters[0].value).toBe('225');
  });
});
