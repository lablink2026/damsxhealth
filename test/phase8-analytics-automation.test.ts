import { describe, it, expect, beforeAll } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '../src/db/client';
import { runSeed } from '../src/db/bootstrap';
import { withTenantContext } from '../src/db/rls';
import { SESSION_COOKIE_NAME } from '../src/modules/auth/session';

import { POST as loginPost } from '../src/app/api/auth/login/route';
import { GET as analyticsGet, POST as analyticsPost } from '../src/app/api/labs/[slug]/analytics/route';
import {
  GET as automationGet,
  POST as automationPost,
  PATCH as automationPatch
} from '../src/app/api/labs/[slug]/automation/route';
import { GET as auditGet } from '../src/app/api/labs/[slug]/audit/route';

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

describe('Phase 8 Operational Analytics, Predictive Intelligence & Workflow Automation', () => {
  let ownerCookie = '';
  let scientistCookie = '';
  let phlebotomistCookie = '';
  let patientCookie = '';

  const SYNLAB_LAB_ID = '20000000-0000-4000-8000-000000000001';
  const MEDEX_LAB_ID = '20000000-0000-4000-8000-000000000002';

  beforeAll(async () => {
    await runSeed();
    ownerCookie = await loginAs('admin@synlabvi.ng');
    scientistCookie = await loginAs('scientist@synlabvi.ng');
    phlebotomistCookie = await loginAs('collector@synlabvi.ng');
    patientCookie = await loginAs('olumide.adeyemi@example.com');
  }, 60000);

  it('enforces multi-tenant isolation at both API and PostgreSQL RLS layers for Phase 8 tables', async () => {
    // Synlab owner cannot query Medex Yaba analytics or automation
    const crossAnalytics = await analyticsGet(
      makeReq('http://localhost:3000/api/labs/medex-yaba/analytics', { cookie: ownerCookie }),
      { params: { slug: 'medex-yaba' } }
    );
    expect(crossAnalytics.status).toBe(403);

    const crossAutomation = await automationGet(
      makeReq('http://localhost:3000/api/labs/medex-yaba/automation', { cookie: ownerCookie }),
      { params: { slug: 'medex-yaba' } }
    );
    expect(crossAutomation.status).toBe(403);

    // Patient cannot access LabOS analytics or automation
    const patientAnalytics = await analyticsGet(
      makeReq('http://localhost:3000/api/labs/synlab-vi/analytics', { cookie: patientCookie }),
      { params: { slug: 'synlab-vi' } }
    );
    expect(patientAnalytics.status).toBe(403);

    // PostgreSQL RLS isolation under wrong tenant context returns 0 rows for Synlab equipment/rules
    const db = await getDb();
    await withTenantContext(db, { labId: MEDEX_LAB_ID }, async (scopedDb) => {
      const equipRows = await scopedDb.query('SELECT id FROM equipment_assets WHERE lab_id = $1', [SYNLAB_LAB_ID]);
      expect(equipRows.rows.length).toBe(0);

      const ruleRows = await scopedDb.query('SELECT id FROM automation_rules WHERE lab_id = $1', [SYNLAB_LAB_ID]);
      expect(ruleRows.rows.length).toBe(0);

      const runRows = await scopedDb.query('SELECT id FROM automation_runs WHERE lab_id = $1', [SYNLAB_LAB_ID]);
      expect(runRows.rows.length).toBe(0);
    });
  });

  it('gates financial trends by lab:finance.read and enforces transparent statistical sufficiency in forecasts', async () => {
    // Scientist has lab:overview.read and lab:inventory.read, but NOT lab:finance.read
    const sciRes = await analyticsGet(
      makeReq('http://localhost:3000/api/labs/synlab-vi/analytics', { cookie: scientistCookie }),
      { params: { slug: 'synlab-vi' } }
    );
    expect(sciRes.status).toBe(200);
    const sciData = await sciRes.json();

    expect(Array.isArray(sciData.operational.turnaroundByTest)).toBe(true);
    expect(Array.isArray(sciData.operational.departmentPerformance)).toBe(true);
    expect(sciData.operational.trends.length).toBeGreaterThan(0);
    // Revenue must be redacted (null) for roles without lab:finance.read
    for (const row of sciData.operational.trends) {
      expect(row.revenueKobo).toBeNull();
    }

    // Lab owner sees numeric revenueKobo + honest statistical sufficiency across inventory items
    const ownerRes = await analyticsGet(
      makeReq('http://localhost:3000/api/labs/synlab-vi/analytics', { cookie: ownerCookie }),
      { params: { slug: 'synlab-vi' } }
    );
    expect(ownerRes.status).toBe(200);
    const ownerData = await ownerRes.json();

    expect(ownerData.operational.trends.some((r: any) => typeof r.revenueKobo === 'number')).toBe(true);

    const forecasts = ownerData.predictive.inventoryForecasts.forecasts as Array<any>;
    const glucForecast = forecasts.find((f) => f.sku === 'RGT-CHEM-GLUC');
    expect(glucForecast).toBeDefined();
    expect(glucForecast.confidence).toBe('statistical_moving_avg');
    expect(glucForecast.dailyBurnRate).toBeGreaterThan(0);
    expect(typeof glucForecast.estimatedDaysRemaining).toBe('number');
    expect(glucForecast.predictedDepletionDate).toBeTruthy();

    // Unconsumed seeded SKU (or any SKU with < 2 consumption events) must honestly report insufficient_data
    const edtaForecast = forecasts.find((f) => f.sku === 'CON-VAC-EDTA');
    expect(edtaForecast).toBeDefined();
    expect(edtaForecast.confidence).toBe('insufficient_data');
    expect(edtaForecast.dailyBurnRate).toBeNull();
    expect(edtaForecast.estimatedDaysRemaining).toBeNull();

    // Seeded analyzers appear with overdue / due_soon / operational status computed dynamically
    const equipment = ownerData.predictive.equipmentMaintenance as Array<any>;
    expect(equipment.some((e) => e.serialNumber === 'SYN-CFG-2022-039' && e.status === 'overdue')).toBe(true);
    expect(equipment.some((e) => e.serialNumber === 'SYN-SYS-2023-084' && e.status === 'due_soon')).toBe(true);
  });

  it('allows authorized staff to register and service equipment while restricting unauthorized roles and auditing updates', async () => {
    // Phlebotomist lacks inventory.manage and settings.manage
    const deniedPost = await analyticsPost(
      makeReq('http://localhost:3000/api/labs/synlab-vi/analytics', {
        method: 'POST',
        cookie: phlebotomistCookie,
        body: {
          action: 'create_equipment',
          name: 'Unauthorized Analyzer',
          serialNumber: `SN-UNAUTH-${Date.now()}`
        }
      }),
      { params: { slug: 'synlab-vi' } }
    );
    expect(deniedPost.status).toBe(403);

    // Owner creates an analyzer and records service completion
    const serial = `SN-COAG-${Date.now()}`;
    const createRes = await analyticsPost(
      makeReq('http://localhost:3000/api/labs/synlab-vi/analytics', {
        method: 'POST',
        cookie: ownerCookie,
        body: {
          action: 'create_equipment',
          name: 'Sysmex CS-2500 Coagulation Analyzer',
          model: 'CS-2500',
          serialNumber: serial,
          maintenanceIntervalDays: 60,
          notes: 'Installed Phase 8 test unit'
        }
      }),
      { params: { slug: 'synlab-vi' } }
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created.equipment?.id).toBeTruthy();

    const serviceRes = await analyticsPost(
      makeReq('http://localhost:3000/api/labs/synlab-vi/analytics', {
        method: 'POST',
        cookie: ownerCookie,
        body: {
          action: 'mark_serviced',
          equipmentId: created.equipment.id,
          notes: 'Calibration verified with QC plasma'
        }
      }),
      { params: { slug: 'synlab-vi' } }
    );
    expect(serviceRes.status).toBe(200);
    const serviceData = await serviceRes.json();
    expect(serviceData.serviced).toBe(true);
    expect(serviceData.nextDueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('enforces automation RBAC, toggles rules, executes all active automation workflows, and logs audit & run records', async () => {
    // Phlebotomist cannot view or run workflow automation
    const deniedGet = await automationGet(
      makeReq('http://localhost:3000/api/labs/synlab-vi/automation', { cookie: phlebotomistCookie }),
      { params: { slug: 'synlab-vi' } }
    );
    expect(deniedGet.status).toBe(403);

    const deniedRun = await automationPost(
      makeReq('http://localhost:3000/api/labs/synlab-vi/automation', {
        method: 'POST',
        cookie: scientistCookie, // scientist has lab:ai.use, not lab:settings.manage
        body: { runAll: true }
      }),
      { params: { slug: 'synlab-vi' } }
    );
    expect(deniedRun.status).toBe(403);

    // Owner loads all 7 configured automation rules
    const listRes = await automationGet(
      makeReq('http://localhost:3000/api/labs/synlab-vi/automation', { cookie: ownerCookie }),
      { params: { slug: 'synlab-vi' } }
    );
    expect(listRes.status).toBe(200);
    const listData = await listRes.json();
    expect(listData.rules.length).toBe(7);

    // Owner toggles booking_notification off and back on via PATCH
    const bookingRule = listData.rules.find((r: any) => r.ruleType === 'booking_notification');
    expect(bookingRule).toBeDefined();

    const toggleOff = await automationPatch(
      makeReq('http://localhost:3000/api/labs/synlab-vi/automation', {
        method: 'PATCH',
        cookie: ownerCookie,
        body: { ruleId: bookingRule.id, isActive: false }
      }),
      { params: { slug: 'synlab-vi' } }
    );
    expect(toggleOff.status).toBe(200);
    expect((await toggleOff.json()).rule.is_active).toBe(false);

    const toggleOn = await automationPatch(
      makeReq('http://localhost:3000/api/labs/synlab-vi/automation', {
        method: 'PATCH',
        cookie: ownerCookie,
        body: { ruleId: bookingRule.id, isActive: true, channels: ['in_app', 'email'] }
      }),
      { params: { slug: 'synlab-vi' } }
    );
    expect(toggleOn.status).toBe(200);
    expect((await toggleOn.json()).rule.is_active).toBe(true);

    // Owner runs all active automation checks
    const execRes = await automationPost(
      makeReq('http://localhost:3000/api/labs/synlab-vi/automation', {
        method: 'POST',
        cookie: ownerCookie,
        body: { runAll: true }
      }),
      { params: { slug: 'synlab-vi' } }
    );
    const execData = await execRes.json();
    expect(execRes.status, JSON.stringify(execData)).toBe(200);
    expect(execData.executed).toBe(7);
    expect(Array.isArray(execData.results)).toBe(true);

    // Daily operational summary and inventory/expiry rules must persist run logs in GET /automation
    const afterRes = await automationGet(
      makeReq('http://localhost:3000/api/labs/synlab-vi/automation', { cookie: ownerCookie }),
      { params: { slug: 'synlab-vi' } }
    );
    expect(afterRes.status).toBe(200);
    const afterData = await afterRes.json();
    expect(afterData.runs.length).toBeGreaterThanOrEqual(7);
    expect(afterData.runs.some((run: any) => run.ruleType === 'daily_operational_summary' && run.alertsDispatched >= 1)).toBe(true);

    // Audit trail captures AUTOMATION_EXECUTED and EQUIPMENT_SERVICED
    const auditRes = await auditGet(
      makeReq('http://localhost:3000/api/labs/synlab-vi/audit', { cookie: ownerCookie }),
      { params: { slug: 'synlab-vi' } }
    );
    expect(auditRes.status).toBe(200);
    const auditData = await auditRes.json();
    const actions = (auditData.logs || []).map((l: any) => l.action);
    expect(actions).toContain('AUTOMATION_EXECUTED');
    expect(actions).toContain('EQUIPMENT_SERVICED');
  });
});
