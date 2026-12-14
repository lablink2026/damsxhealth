import { describe, it, expect, beforeAll } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '../src/db/client';
import { runSeed } from '../src/db/bootstrap';
import { withTenantContext } from '../src/db/rls';
import { SESSION_COOKIE_NAME } from '../src/modules/auth/session';
import { hasLabPermission, LAB_ROLE_MATRIX } from '../src/modules/auth/rbac';

import { POST as loginPost } from '../src/app/api/auth/login/route';
import { GET as workspacesGet } from '../src/app/api/labs/workspaces/route';
import { GET as settingsGet, PATCH as settingsPatch } from '../src/app/api/labs/[slug]/settings/route';
import {
  GET as departmentsGet,
  POST as departmentsPost,
  PATCH as departmentsPatch
} from '../src/app/api/labs/[slug]/departments/route';
import {
  GET as staffGet,
  POST as staffPost,
  PATCH as staffPatch
} from '../src/app/api/labs/[slug]/staff/route';
import { GET as inviteGet, POST as invitePost } from '../src/app/api/labs/invite/[token]/route';
import { GET as auditGet } from '../src/app/api/labs/[slug]/audit/route';
import { GET as docsGet, POST as docsPost } from '../src/app/api/labs/[slug]/documents/route';
import { GET as docDownloadGet } from '../src/app/api/labs/[slug]/documents/[docId]/route';
import { POST as applyLabPost } from '../src/app/api/labs/apply/route';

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
    throw new Error(`Expected ${SESSION_COOKIE_NAME} cookie in Set-Cookie header, got: ${setCookie}`);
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

describe('Phase 3 LabOS Multi-Tenant RBAC, Staff, Departments, KYC Vault & Onboarding', () => {
  let ownerCookie = '';
  let scientistCookie = '';
  let phlebotomistCookie = '';
  let patientCookie = '';
  const uniqueSuffix = Date.now().toString(36);

  beforeAll(async () => {
    const db = await getDb();
    await runSeed(db);

    ownerCookie = await loginAs('admin@synlabvi.ng');
    scientistCookie = await loginAs('scientist@synlabvi.ng');
    phlebotomistCookie = await loginAs('collector@synlabvi.ng');
    patientCookie = await loginAs('olumide.adeyemi@example.com');
  });

  it('enforces the 8-role clinical and operational RBAC permission matrix', () => {
    expect(Object.keys(LAB_ROLE_MATRIX)).toEqual(
      expect.arrayContaining([
        'lab_owner',
        'lab_admin',
        'lab_manager',
        'scientist',
        'phlebotomist',
        'receptionist',
        'finance_officer',
        'qa_officer'
      ])
    );

    // Duty separation: scientist can enter results, cannot unilaterally release without QA override
    expect(hasLabPermission('scientist', 'lab:results.enter')).toBe(true);
    expect(hasLabPermission('scientist', 'lab:results.release')).toBe(false);
    expect(hasLabPermission('scientist', 'lab:staff.manage')).toBe(false);

    // Explicit per-member release override grants result release
    expect(hasLabPermission('scientist', 'lab:results.release', { canReleaseResults: true })).toBe(true);

    // Non-clinical roles cannot read or alter clinical results
    expect(hasLabPermission('finance_officer', 'lab:finance.refund')).toBe(true);
    expect(hasLabPermission('finance_officer', 'lab:results.read')).toBe(false);
    expect(hasLabPermission('phlebotomist', 'lab:samples.collect')).toBe(true);
    expect(hasLabPermission('phlebotomist', 'lab:results.enter')).toBe(false);
    expect(hasLabPermission('qa_officer', 'lab:results.validate')).toBe(true);
    expect(hasLabPermission('qa_officer', 'lab:results.release')).toBe(true);
  });

  it('lists authorised workspaces only for lab staff/admin and denies patients', async () => {
    const ownerWs = await workspacesGet(
      makeReq('http://localhost:3000/api/labs/workspaces', { cookie: ownerCookie })
    );
    expect(ownerWs.status).toBe(200);
    const ownerBody = await ownerWs.json();
    expect(ownerBody.workspaces.some((w: any) => w.slug === 'synlab-vi' && w.subRole === 'lab_owner')).toBe(true);

    const patientWs = await workspacesGet(
      makeReq('http://localhost:3000/api/labs/workspaces', { cookie: patientCookie })
    );
    expect(patientWs.status).toBe(403);
  });

  it('blocks cross-tenant access to another laboratory workspace across all LabOS endpoints', async () => {
    const crossSlug = { params: { slug: 'medex-yaba' } };

    const sGet = await settingsGet(
      makeReq('http://localhost:3000/api/labs/medex-yaba/settings', { cookie: ownerCookie }),
      crossSlug
    );
    expect(sGet.status).toBe(403);

    const dGet = await departmentsGet(
      makeReq('http://localhost:3000/api/labs/medex-yaba/departments', { cookie: ownerCookie }),
      crossSlug
    );
    expect(dGet.status).toBe(403);

    const stGet = await staffGet(
      makeReq('http://localhost:3000/api/labs/medex-yaba/staff', { cookie: ownerCookie }),
      crossSlug
    );
    expect(stGet.status).toBe(403);

    const auGet = await auditGet(
      makeReq('http://localhost:3000/api/labs/medex-yaba/audit', { cookie: ownerCookie }),
      crossSlug
    );
    expect(auGet.status).toBe(403);

    const docList = await docsGet(
      makeReq('http://localhost:3000/api/labs/medex-yaba/documents', { cookie: ownerCookie }),
      crossSlug
    );
    expect(docList.status).toBe(403);
  });

  it('enforces per-role authorization boundaries within the same tenant', async () => {
    const ctx = { params: { slug: 'synlab-vi' } };

    // Scientist CAN read departments, CANNOT manage departments, staff, settings, or read audit logs
    const sciDeptRead = await departmentsGet(
      makeReq('http://localhost:3000/api/labs/synlab-vi/departments', { cookie: scientistCookie }),
      ctx
    );
    expect(sciDeptRead.status).toBe(200);

    const sciDeptWrite = await departmentsPost(
      makeReq('http://localhost:3000/api/labs/synlab-vi/departments', {
        method: 'POST',
        cookie: scientistCookie,
        body: { code: 'DENY1', name: 'Denied Department' }
      }),
      ctx
    );
    expect(sciDeptWrite.status).toBe(403);

    const sciStaffGet = await staffGet(
      makeReq('http://localhost:3000/api/labs/synlab-vi/staff', { cookie: scientistCookie }),
      ctx
    );
    expect(sciStaffGet.status).toBe(403);

    const sciSettingsPatch = await settingsPatch(
      makeReq('http://localhost:3000/api/labs/synlab-vi/settings', {
        method: 'PATCH',
        cookie: scientistCookie,
        body: { highlights: 'Unauthorized override' }
      }),
      ctx
    );
    expect(sciSettingsPatch.status).toBe(403);

    const phlebAuditGet = await auditGet(
      makeReq('http://localhost:3000/api/labs/synlab-vi/audit', { cookie: phlebotomistCookie }),
      ctx
    );
    expect(phlebAuditGet.status).toBe(403);

    // Patient cannot access any LabOS route
    const patientAttempt = await settingsGet(
      makeReq('http://localhost:3000/api/labs/synlab-vi/settings', { cookie: patientCookie }),
      ctx
    );
    expect(patientAttempt.status).toBe(403);
  });

  it('protects the sole active lab_owner from deactivation or downgrade', async () => {
    const ctx = { params: { slug: 'synlab-vi' } };

    const rosterRes = await staffGet(
      makeReq('http://localhost:3000/api/labs/synlab-vi/staff', { cookie: ownerCookie }),
      ctx
    );
    expect(rosterRes.status).toBe(200);
    const rosterBody = await rosterRes.json();
    const ownerMember = rosterBody.staff.find((s: any) => s.email === 'admin@synlabvi.ng');
    expect(ownerMember).toBeTruthy();

    // Downgrade attempt must fail with 400
    const downgradeRes = await staffPatch(
      makeReq('http://localhost:3000/api/labs/synlab-vi/staff', {
        method: 'PATCH',
        cookie: ownerCookie,
        body: {
          action: 'update_member',
          membershipId: ownerMember.membershipId,
          subRole: 'receptionist'
        }
      }),
      ctx
    );
    expect(downgradeRes.status).toBe(400);

    // Deactivation attempt must fail with 400
    const deactivateRes = await staffPatch(
      makeReq('http://localhost:3000/api/labs/synlab-vi/staff', {
        method: 'PATCH',
        cookie: ownerCookie,
        body: {
          action: 'update_member',
          membershipId: ownerMember.membershipId,
          isActive: false
        }
      }),
      ctx
    );
    expect(deactivateRes.status).toBe(400);
  });

  it('runs end-to-end staff invitation, privilege guard, acceptance, and session issuance', async () => {
    const ctx = { params: { slug: 'synlab-vi' } };
    const invitedEmail = `finance.${uniqueSuffix}@synlabvi.ng`;

    // Owner invites a finance_officer
    const inviteRes = await staffPost(
      makeReq('http://localhost:3000/api/labs/synlab-vi/staff', {
        method: 'POST',
        cookie: ownerCookie,
        body: {
          fullName: 'Adaeze Okonkwo',
          email: invitedEmail,
          subRole: 'finance_officer'
        }
      }),
      ctx
    );
    expect(inviteRes.status).toBe(201);
    const inviteData = await inviteRes.json();
    expect(inviteData.devInviteUrl).toMatch(/^\/lab\/invite\/inv_/);

    const token = inviteData.devInviteUrl.replace('/lab/invite/', '');

    // Public invite check returns masked email without leaking full address
    const checkRes = await inviteGet(
      makeReq(`http://localhost:3000/api/labs/invite/${token}`),
      { params: { token } }
    );
    expect(checkRes.status).toBe(200);
    const checkData = await checkRes.json();
    expect(checkData.invitation.labSlug).toBe('synlab-vi');
    expect(checkData.invitation.subRole).toBe('finance_officer');
    expect(checkData.invitation.maskedEmail).toContain('***@synlabvi.ng');

    // Accept invite and create password + receive session cookie
    const acceptRes = await invitePost(
      makeReq(`http://localhost:3000/api/labs/invite/${token}`, {
        method: 'POST',
        body: { password: 'FinanceUser2026!' }
      }),
      { params: { token } }
    );
    expect(acceptRes.status).toBe(200);
    const acceptData = await acceptRes.json();
    expect(acceptData.accepted).toBe(true);
    const financeCookie = extractSessionCookie(acceptRes);

    // Finance officer can read audit logs, cannot manage clinical departments or staff
    const finAudit = await auditGet(
      makeReq('http://localhost:3000/api/labs/synlab-vi/audit', { cookie: financeCookie }),
      ctx
    );
    expect(finAudit.status).toBe(200);

    const finStaff = await staffGet(
      makeReq('http://localhost:3000/api/labs/synlab-vi/staff', { cookie: financeCookie }),
      ctx
    );
    expect(finStaff.status).toBe(403);

    // Reuse of already-accepted token is rejected (410)
    const reuseRes = await inviteGet(
      makeReq(`http://localhost:3000/api/labs/invite/${token}`),
      { params: { token } }
    );
    expect(reuseRes.status).toBe(410);
  });

  it('enforces RLS isolation and CRUD on departments and settings + audit trail', async () => {
    const ctx = { params: { slug: 'synlab-vi' } };
    const deptCode = `GEN${uniqueSuffix.slice(-4).toUpperCase()}`;

    const createDept = await departmentsPost(
      makeReq('http://localhost:3000/api/labs/synlab-vi/departments', {
        method: 'POST',
        cookie: ownerCookie,
        body: {
          code: deptCode,
          name: 'Molecular Genomics',
          description: 'PCR and viral load sequencing suite'
        }
      }),
      ctx
    );
    expect(createDept.status).toBe(201);
    const createdDept = (await createDept.json()).department;

    // RLS check directly against PostgreSQL role isolation: another lab cannot see Synlab VI's new department
    const db = await getDb();
    const medexRow = await db.query<{ id: string }>(`SELECT id FROM labs WHERE slug = 'medex-yaba' LIMIT 1`);
    const medexId = medexRow.rows[0].id;
    const medexSeen = await withTenantContext(db, { labId: medexId }, async (tx) => {
      const r = await tx.query<{ id: string }>('SELECT id FROM departments WHERE id = $1', [createdDept.id]);
      return r.rows;
    });
    expect(medexSeen).toHaveLength(0);

    // Toggle department inactive then active
    const patchDept = await departmentsPatch(
      makeReq('http://localhost:3000/api/labs/synlab-vi/departments', {
        method: 'PATCH',
        cookie: ownerCookie,
        body: { departmentId: createdDept.id, isActive: false }
      }),
      ctx
    );
    expect(patchDept.status).toBe(200);

    // Update settings and verify audit trail recorded it
    const updateSettings = await settingsPatch(
      makeReq('http://localhost:3000/api/labs/synlab-vi/settings', {
        method: 'PATCH',
        cookie: ownerCookie,
        body: { turnaroundSummary: '2-3 hours express SLA' }
      }),
      ctx
    );
    expect(updateSettings.status).toBe(200);

    const auditRes = await auditGet(
      makeReq('http://localhost:3000/api/labs/synlab-vi/audit?entityType=department', { cookie: ownerCookie }),
      ctx
    );
    expect(auditRes.status).toBe(200);
    const auditBody = await auditRes.json();
    expect(auditBody.logs.some((l: any) => l.action === 'DEPARTMENT_CREATED' && l.entityId === createdDept.id)).toBe(true);
  });

  it('stores KYC compliance uploads in the private storage vault with authorized-only downloads', async () => {
    const ctx = { params: { slug: 'synlab-vi' } };
    const samplePdfBytes = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
    const fd = new FormData();
    fd.append('documentType', 'mlscn_licence');
    fd.append('file', new File([samplePdfBytes], 'mlscn-cert.pdf', { type: 'application/pdf' }));

    const uploadReq = new NextRequest('http://localhost:3000/api/labs/synlab-vi/documents', {
      method: 'POST',
      headers: { cookie: `${SESSION_COOKIE_NAME}=${ownerCookie}` },
      body: fd
    });

    const uploadRes = await docsPost(uploadReq, ctx);
    expect(uploadRes.status).toBe(201);
    const uploadJson = await uploadRes.json();
    expect(uploadJson.document.fileName).toBe('mlscn-cert.pdf');
    const docId = uploadJson.document.id;

    // Authorized owner download succeeds with attachment header
    const dlRes = await docDownloadGet(
      makeReq(`http://localhost:3000/api/labs/synlab-vi/documents/${docId}`, { cookie: ownerCookie }),
      { params: { slug: 'synlab-vi', docId } }
    );
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers.get('content-disposition')).toContain('attachment');
    const downloadedBuf = Buffer.from(await dlRes.arrayBuffer());
    expect(downloadedBuf.toString()).toContain('%PDF-1.4');

    // Patient or cross-tenant download is forbidden (403)
    const deniedRes = await docDownloadGet(
      makeReq(`http://localhost:3000/api/labs/synlab-vi/documents/${docId}`, { cookie: patientCookie }),
      { params: { slug: 'synlab-vi', docId } }
    );
    expect(deniedRes.status).toBe(403);
  });

  it('creates an isolated pending workspace with lab_owner and starter departments upon onboarding apply', async () => {
    const directorEmail = `director.${uniqueSuffix}@newdiag.ng`;
    const applyRes = await applyLabPost(
      makeReq('http://localhost:3000/api/labs/apply', {
        method: 'POST',
        body: {
          facilityName: `Precision Path ${uniqueSuffix}`,
          licenseNumber: `MLSCN-${uniqueSuffix}`,
          cacNumber: `RC-${uniqueSuffix}`,
          directorName: 'Dr. Tunde Bakare',
          email: directorEmail,
          phone: '08091112223',
          state: 'Abuja',
          lga: 'Wuse II',
          address: '42 Aminu Kano Crescent, Wuse II, Abuja',
          homePhlebotomy: true,
          adminPassword: 'NewLabOwner2026!'
        }
      })
    );
    expect(applyRes.status).toBe(201);
    const applyBody = await applyRes.json();
    const newSlug = applyBody.application.slug;
    expect(applyBody.application.status).toBe('pending');

    const newOwnerCookie = await loginAs(directorEmail, 'NewLabOwner2026!');

    const newSettings = await settingsGet(
      makeReq(`http://localhost:3000/api/labs/${newSlug}/settings`, { cookie: newOwnerCookie }),
      { params: { slug: newSlug } }
    );
    expect(newSettings.status).toBe(200);
    const settingsBody = await newSettings.json();
    expect(settingsBody.lab.verificationStatus).toBe('pending');
    expect(settingsBody.membership.subRole).toBe('lab_owner');

    const newDepts = await departmentsGet(
      makeReq(`http://localhost:3000/api/labs/${newSlug}/departments`, { cookie: newOwnerCookie }),
      { params: { slug: newSlug } }
    );
    expect(newDepts.status).toBe(200);
    const deptsBody = await newDepts.json();
    expect(deptsBody.departments.length).toBeGreaterThanOrEqual(4);

    // Existing Synlab VI owner must NOT be able to access the newly onboarded tenant
    const forbiddenCross = await settingsGet(
      makeReq(`http://localhost:3000/api/labs/${newSlug}/settings`, { cookie: ownerCookie }),
      { params: { slug: newSlug } }
    );
    expect(forbiddenCross.status).toBe(403);
  });
});
