import { describe, it, expect, beforeAll } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '../src/db/client';
import { runSeed } from '../src/db/bootstrap';
import { SESSION_COOKIE_NAME } from '../src/modules/auth/session';
import { getLabEntitlements } from '../src/modules/subscriptions/service';

import { POST as loginPost } from '../src/app/api/auth/login/route';
import { POST as uploadDocPost } from '../src/app/api/labs/[slug]/documents/route';
import { GET as adminOverviewGet } from '../src/app/api/admin/overview/route';
import { GET as adminLabsGet, POST as adminLabsPost, PATCH as adminLabsPatch } from '../src/app/api/admin/labs/route';
import { GET as adminDocDownloadGet } from '../src/app/api/admin/labs/[labId]/documents/[docId]/route';
import { GET as adminSubsGet, POST as adminSubsPost, PATCH as adminSubsPatch } from '../src/app/api/admin/subscriptions/route';
import { GET as adminCatsGet, POST as adminCatsPost, PATCH as adminCatsPatch } from '../src/app/api/admin/categories/route';
import { GET as adminSupportGet, PATCH as adminSupportPatch } from '../src/app/api/admin/support/route';
import { GET as userSupportGet, POST as userSupportPost } from '../src/app/api/support/route';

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

describe('Phase 6 Super Administrator Governance, Subscriptions, Categories & Health', () => {
  let adminCookie = '';
  let ownerCookie = '';
  let patientCookie = '';
  const suffix = Date.now().toString(36);

  beforeAll(async () => {
    const db = await getDb();
    await runSeed(db);

    adminCookie = await loginAs('admin@lablink.ng');
    ownerCookie = await loginAs('admin@synlabvi.ng');
    patientCookie = await loginAs('olumide.adeyemi@example.com');
  });

  it('strictly enforces platform_admin role across all /api/admin/* endpoints', async () => {
    for (const cookie of [ownerCookie, patientCookie]) {
      expect((await adminOverviewGet(makeReq('http://localhost:3000/api/admin/overview', { cookie }))).status).toBe(403);
      expect((await adminLabsGet(makeReq('http://localhost:3000/api/admin/labs', { cookie }))).status).toBe(403);
      expect((await adminSubsGet(makeReq('http://localhost:3000/api/admin/subscriptions', { cookie }))).status).toBe(403);
      expect((await adminCatsGet(makeReq('http://localhost:3000/api/admin/categories', { cookie }))).status).toBe(403);
      expect((await adminSupportGet(makeReq('http://localhost:3000/api/admin/support', { cookie }))).status).toBe(403);
    }
  });

  it('supports direct lab onboarding, private KYC download & compliance verification, and status governance', async () => {
    // 1. Lab owner uploads KYC document
    const pdfBytes = Buffer.from('%PDF-1.4\n%%MLSCN-KYC-TEST\n%%EOF');
    const fd = new FormData();
    fd.append('documentType', 'mlscn_licence');
    fd.append('file', new File([pdfBytes], 'synlab-mlscn-2026.pdf', { type: 'application/pdf' }));

    const uploadRes = await uploadDocPost(
      new NextRequest('http://localhost:3000/api/labs/synlab-vi/documents', {
        method: 'POST',
        headers: { cookie: `${SESSION_COOKIE_NAME}=${ownerCookie}` },
        body: fd
      }),
      { params: { slug: 'synlab-vi' } }
    );
    expect(uploadRes.status).toBe(201);
    const docId = (await uploadRes.json()).document.id;

    // 2. Platform admin fetches labs, verifies uploaded KYC doc appears, downloads & approves it
    const labsBody = await (await adminLabsGet(makeReq('http://localhost:3000/api/admin/labs', { cookie: adminCookie }))).json();
    const synlab = labsBody.labs.find((l: any) => l.slug === 'synlab-vi');
    expect(synlab).toBeTruthy();
    expect(synlab.documents.some((d: any) => d.id === docId)).toBe(true);

    const adminDlRes = await adminDocDownloadGet(
      makeReq(`http://localhost:3000/api/admin/labs/${synlab.id}/documents/${docId}`, { cookie: adminCookie }),
      { params: { labId: synlab.id, docId } }
    );
    expect(adminDlRes.status).toBe(200);
    expect(Buffer.from(await adminDlRes.arrayBuffer()).toString()).toContain('MLSCN-KYC-TEST');

    const reviewRes = await adminLabsPatch(
      makeReq('http://localhost:3000/api/admin/labs', {
        method: 'PATCH',
        cookie: adminCookie,
        body: {
          action: 'review_document',
          documentId: docId,
          reviewStatus: 'verified',
          reviewNotes: 'Confirmed authentic 2026 MLSCN seal'
        }
      })
    );
    expect(reviewRes.status).toBe(200);
    expect((await reviewRes.json()).document.review_status).toBe('verified');

    // 3. Super Admin directly onboards a new laboratory on professional plan
    const onboardRes = await adminLabsPost(
      makeReq('http://localhost:3000/api/admin/labs', {
        method: 'POST',
        cookie: adminCookie,
        body: {
          facilityName: `Delta Health Diagnostics ${suffix}`,
          mlscnNumber: `MLSCN/DLT/${suffix}`,
          directorName: 'Dr. Efe Okafor',
          email: `admin.delta.${suffix}@deltahealth.ng`,
          phone: '08094445556',
          state: 'Rivers',
          lga: 'Port Harcourt',
          address: '15 Aba Road, Port Harcourt',
          initialStatus: 'verified',
          planCode: 'professional',
          ownerPassword: 'DeltaOwner2026!'
        }
      })
    );
    expect(onboardRes.status).toBe(201);
    const onboarded = (await onboardRes.json()).lab;
    expect(onboarded.verification_status).toBe('verified');

    const db = await getDb();
    const ent = await getLabEntitlements(db, onboarded.id);
    expect(ent.planCode).toBe('professional');
    expect(ent.entitlements.aiCopilot).toBe(true);
  });

  it('configures plans, commissions, and per-tenant entitlement overrides dynamically without hardcoding', async () => {
    const subsRes = await adminSubsGet(
      makeReq('http://localhost:3000/api/admin/subscriptions', { cookie: adminCookie })
    );
    expect(subsRes.status).toBe(200);
    const subsBody = await subsRes.json();

    // All 4 tiers must exist cleanly
    const planCodes = subsBody.plans.map((p: any) => p.code);
    expect(planCodes).toEqual(expect.arrayContaining(['trial', 'starter', 'professional', 'enterprise']));

    // Update global default commission to 4.5% (450 bps)
    expect(
      (
        await adminSubsPost(
          makeReq('http://localhost:3000/api/admin/subscriptions', {
            method: 'POST',
            cookie: adminCookie,
            body: { action: 'update_default_commission', bps: 450 }
          })
        )
      ).status
    ).toBe(200);

    // Modify starter plan entitlement dynamically via config
    const starterPlan = subsBody.plans.find((p: any) => p.code === 'starter');
    const upsertRes = await adminSubsPost(
      makeReq('http://localhost:3000/api/admin/subscriptions', {
        method: 'POST',
        cookie: adminCookie,
        body: {
          action: 'upsert_plan',
          code: 'starter',
          name: 'Starter Plan',
          monthlyPriceKobo: starterPlan.monthlyPriceKobo,
          annualPriceKobo: starterPlan.annualPriceKobo,
          commissionBps: 350,
          entitlements: {
            ...starterPlan.entitlements,
            maxStaff: 25,
            aiCopilot: true
          },
          isActive: true
        }
      })
    );
    expect(upsertRes.status).toBe(201);

    // Assign starter plan + custom 1.25% (125 bps) + custom maxMonthlyBookings override to CarePoint Ikeja
    const CAREPOINT_ID = '33333333-3333-3333-3333-333333333333';
    const assignRes = await adminSubsPatch(
      makeReq('http://localhost:3000/api/admin/subscriptions', {
        method: 'PATCH',
        cookie: adminCookie,
        body: {
          labId: CAREPOINT_ID,
          planId: starterPlan.id,
          status: 'active',
          billingCycle: 'annual',
          customCommissionBps: 125,
          entitlementOverrides: { maxMonthlyBookings: 2500 }
        }
      })
    );
    expect(assignRes.status).toBe(200);

    const db = await getDb();
    const resolved = await getLabEntitlements(db, CAREPOINT_ID);
    expect(resolved.planCode).toBe('starter');
    expect(resolved.effectiveCommissionBps).toBe(125);
    expect(resolved.entitlements.maxStaff).toBe(25);
    expect(resolved.entitlements.aiCopilot).toBe(true);
    expect(resolved.entitlements.maxMonthlyBookings).toBe(2500);
  });

  it('delivers real platform analytics, system health probes, test categories CRUD & support workflow', async () => {
    // 1. Platform overview analytics & live system health
    const ovRes = await adminOverviewGet(makeReq('http://localhost:3000/api/admin/overview', { cookie: adminCookie }));
    expect(ovRes.status).toBe(200);
    const ovBody = await ovRes.json();
    expect(ovBody.analytics.totalLabs).toBeGreaterThanOrEqual(5);
    expect(ovBody.analytics.grossGmvKobo).toBeGreaterThan(0);
    expect(ovBody.analytics.estimatedCommissionKobo).toBeGreaterThan(0);
    expect(ovBody.systemHealth.status).toBe('operational');
    expect(ovBody.systemHealth.dbLatencyMs).toBeGreaterThanOrEqual(0);
    expect(ovBody.systemHealth.migrationsApplied).toBeGreaterThanOrEqual(5);
    expect(ovBody.systemHealth.activeSigningKeys).toBeGreaterThanOrEqual(1);

    // 2. Categories CRUD
    const catCode = `IMM${suffix.slice(-4).toUpperCase()}`;
    const catCreate = await adminCatsPost(
      makeReq('http://localhost:3000/api/admin/categories', {
        method: 'POST',
        cookie: adminCookie,
        body: { code: catCode, name: `Autoimmune & Immunology ${suffix}`, displayOrder: 20 }
      })
    );
    expect(catCreate.status).toBe(201);
    const catId = (await catCreate.json()).category.id;

    expect(
      (
        await adminCatsPatch(
          makeReq('http://localhost:3000/api/admin/categories', {
            method: 'PATCH',
            cookie: adminCookie,
            body: { categoryId: catId, isActive: false }
          })
        )
      ).status
    ).toBe(200);

    // 3. Lab submits support request -> Super Admin resolves it
    const ticketRes = await userSupportPost(
      makeReq('http://localhost:3000/api/support', {
        method: 'POST',
        cookie: ownerCookie,
        body: {
          labSlug: 'synlab-vi',
          subject: `API integration credentials ${suffix}`,
          category: 'technical',
          priority: 'high',
          description: 'Requesting LIS HL7 integration sandbox walkthrough.'
        }
      })
    );
    expect(ticketRes.status).toBe(201);
    const ticketId = (await ticketRes.json()).ticket.id;

    const myTickets = await (await userSupportGet(makeReq('http://localhost:3000/api/support', { cookie: ownerCookie }))).json();
    expect(myTickets.tickets.some((t: any) => t.id === ticketId)).toBe(true);

    const resolveRes = await adminSupportPatch(
      makeReq('http://localhost:3000/api/admin/support', {
        method: 'PATCH',
        cookie: adminCookie,
        body: {
          ticketId,
          status: 'resolved',
          resolutionNotes: 'Provided HL7 mapping guide and verified webhook secret.'
        }
      })
    );
    expect(resolveRes.status).toBe(200);
    expect((await resolveRes.json()).ticket.status).toBe('resolved');
  });
});
