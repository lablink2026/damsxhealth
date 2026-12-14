import { describe, it, expect, beforeAll } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '../src/db/client';
import { runSeed } from '../src/db/bootstrap';
import { withTenantContext } from '../src/db/rls';
import { SESSION_COOKIE_NAME } from '../src/modules/auth/session';

import { POST as loginPost } from '../src/app/api/auth/login/route';
import { POST as bookingsPatientPost } from '../src/app/api/bookings/route';
import { POST as applyLabPost } from '../src/app/api/labs/apply/route';
import { GET as dashboardGet } from '../src/app/api/labs/[slug]/dashboard/route';
import { GET as labBookingsGet } from '../src/app/api/labs/[slug]/bookings/route';
import { PATCH as labBookingPatch } from '../src/app/api/labs/[slug]/bookings/[bookingId]/route';
import { GET as inventoryGet, POST as inventoryPost, PATCH as inventoryPatch } from '../src/app/api/labs/[slug]/inventory/route';
import { GET as financeGet, POST as financePost } from '../src/app/api/labs/[slug]/finance/route';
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

describe('Phase 4 LabOS Dashboard, Bookings, Inventory & Financial Operations', () => {
  let ownerCookie = '';
  let scientistCookie = '';
  let phlebotomistCookie = '';
  let patientCookie = '';
  const suffix = Date.now().toString(36);

  beforeAll(async () => {
    const db = await getDb();
    await runSeed(db);

    ownerCookie = await loginAs('admin@synlabvi.ng');
    scientistCookie = await loginAs('scientist@synlabvi.ng');
    phlebotomistCookie = await loginAs('collector@synlabvi.ng');
    patientCookie = await loginAs('olumide.adeyemi@example.com');
  });

  it('computes real operational dashboard KPIs and returns zero fake stats on an empty lab', async () => {
    const ownerDash = await dashboardGet(
      makeReq('http://localhost:3000/api/labs/synlab-vi/dashboard', { cookie: ownerCookie }),
      { params: { slug: 'synlab-vi' } }
    );
    expect(ownerDash.status).toBe(200);
    const dash = await ownerDash.json();
    expect(dash.kpis.totalBookings).toBeGreaterThanOrEqual(4);
    expect(dash.kpis.completedTests).toBeGreaterThanOrEqual(3);
    expect(dash.kpis.avgTurnaroundHours).not.toBeNull();
    expect(dash.finance).not.toBeNull();
    expect(dash.finance.grossRevenueKobo).toBeGreaterThan(0);
    expect(dash.inventory).not.toBeNull();
    expect(dash.inventory.lowStockCount).toBeGreaterThanOrEqual(1);
    expect(dash.inventory.expiringSoonCount).toBeGreaterThanOrEqual(1);

    // Scientist sees operational dashboard KPIs but finance is strictly withheld (null)
    const sciDash = await dashboardGet(
      makeReq('http://localhost:3000/api/labs/synlab-vi/dashboard', { cookie: scientistCookie }),
      { params: { slug: 'synlab-vi' } }
    );
    expect(sciDash.status).toBe(200);
    const sciBody = await sciDash.json();
    expect(sciBody.kpis.totalBookings).toBe(dash.kpis.totalBookings);
    expect(sciBody.finance).toBeNull();

    // Newly onboarded lab returns honest 0 counts and null TAT (never fabricated)
    const dirEmail = `phase4.empty.${suffix}@newlab.ng`;
    const applyRes = await applyLabPost(
      makeReq('http://localhost:3000/api/labs/apply', {
        method: 'POST',
        body: {
          facilityName: `Empty Metrics Lab ${suffix}`,
          licenseNumber: `MLSCN-EMP-${suffix}`,
          directorName: 'Dr. Empty Check',
          email: dirEmail,
          phone: '08093334445',
          state: 'Lagos',
          lga: 'Ikoyi',
          address: '10 Bourdillon Rd, Ikoyi, Lagos',
          homePhlebotomy: false,
          adminPassword: 'EmptyLabOwner2026!'
        }
      })
    );
    expect(applyRes.status).toBe(201);
    const newSlug = (await applyRes.json()).application.slug;
    const newOwnerCookie = await loginAs(dirEmail, 'EmptyLabOwner2026!');

    const emptyDash = await dashboardGet(
      makeReq(`http://localhost:3000/api/labs/${newSlug}/dashboard`, { cookie: newOwnerCookie }),
      { params: { slug: newSlug } }
    );
    expect(emptyDash.status).toBe(200);
    const emptyBody = await emptyDash.json();
    expect(emptyBody.kpis.totalBookings).toBe(0);
    expect(emptyBody.kpis.avgTurnaroundHours).toBeNull();
    expect(emptyBody.finance.grossRevenueKobo).toBe(0);
    expect(emptyBody.inventory.totalItems).toBe(0);
  });

  it('blocks cross-tenant access and enforces PostgreSQL RLS across Phase 4 tables', async () => {
    const crossCtx = { params: { slug: 'medex-yaba' } };

    expect(
      (await dashboardGet(makeReq('http://localhost:3000/api/labs/medex-yaba/dashboard', { cookie: ownerCookie }), crossCtx)).status
    ).toBe(403);
    expect(
      (await labBookingsGet(makeReq('http://localhost:3000/api/labs/medex-yaba/bookings', { cookie: ownerCookie }), crossCtx)).status
    ).toBe(403);
    expect(
      (await inventoryGet(makeReq('http://localhost:3000/api/labs/medex-yaba/inventory', { cookie: ownerCookie }), crossCtx)).status
    ).toBe(403);
    expect(
      (await financeGet(makeReq('http://localhost:3000/api/labs/medex-yaba/finance', { cookie: ownerCookie }), crossCtx)).status
    ).toBe(403);

    // Prove RLS isolation directly at database level for Phase 4 tenant-owned tables
    const db = await getDb();
    const MEDEX_ID = '22222222-2222-2222-2222-222222222222';
    const SYNLAB_ID = '11111111-1111-1111-1111-111111111111';

    await withTenantContext(db, { labId: MEDEX_ID }, async (scopedDb) => {
      expect((await scopedDb.query('SELECT * FROM inventory_items WHERE lab_id = $1', [SYNLAB_ID])).rows.length).toBe(0);
      expect((await scopedDb.query('SELECT * FROM suppliers WHERE lab_id = $1', [SYNLAB_ID])).rows.length).toBe(0);
      expect((await scopedDb.query('SELECT * FROM stock_movements WHERE lab_id = $1', [SYNLAB_ID])).rows.length).toBe(0);
      expect((await scopedDb.query('SELECT * FROM refunds WHERE lab_id = $1', [SYNLAB_ID])).rows.length).toBe(0);

      let writeRejected = false;
      try {
        await scopedDb.query(
          `INSERT INTO inventory_items (lab_id, sku, name) VALUES ($1, 'INTRUDER', 'Cross Tenant Reagent')`,
          [SYNLAB_ID]
        );
      } catch (err: any) {
        writeRejected = err.message.toLowerCase().includes('row-level security');
      }
      expect(writeRejected).toBe(true);
    });
  });

  it('runs full booking management, sample collection, payment intake, reconciliation & refund lifecycle', async () => {
    const ctx = { params: { slug: 'synlab-vi' } };

    // 1. Patient creates a pay_at_lab booking
    const createBookRes = await bookingsPatientPost(
      makeReq('http://localhost:3000/api/bookings', {
        method: 'POST',
        cookie: patientCookie,
        body: {
          labSlug: 'synlab-vi',
          testCodes: ['FBS', 'FBC'],
          collectionType: 'home_collection',
          scheduledDate: '2026-12-24',
          scheduledSlot: '08:00 - 09:00 AM',
          collectionAddress: '14 Admiralty Way, Lekki Phase 1',
          collectionLga: 'Eti-Osa',
          paymentOption: 'pay_at_lab'
        }
      })
    );
    expect(createBookRes.status).toBe(201);
    const createdBooking = (await createBookRes.json()).booking;

    // 2. Load booking list in LabOS and verify collector & department options exist
    const listRes = await labBookingsGet(
      makeReq(`http://localhost:3000/api/labs/synlab-vi/bookings?q=${createdBooking.reference}`, { cookie: ownerCookie }),
      ctx
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.bookings.length).toBe(1);
    const targetBooking = listBody.bookings[0];
    expect(targetBooking.outstandingKobo).toBe(createdBooking.totalKobo);
    const chemDept = listBody.departments.find((d: any) => d.code === 'CHEM');
    const collector = listBody.collectors[0];
    expect(chemDept).toBeTruthy();
    expect(collector).toBeTruthy();

    // 3. Phlebotomist CANNOT reject booking or access finance (403)
    const phlebReject = await labBookingPatch(
      makeReq(`http://localhost:3000/api/labs/synlab-vi/bookings/${targetBooking.id}`, {
        method: 'PATCH',
        cookie: phlebotomistCookie,
        body: { action: 'reject', reason: 'Unauthorized attempt' }
      }),
      { params: { slug: 'synlab-vi', bookingId: targetBooking.id } }
    );
    expect(phlebReject.status).toBe(403);

    // 4. Lab Owner accepts, assigns department & phlebotomist, reschedules, and messages patient
    expect(
      (
        await labBookingPatch(
          makeReq(`http://localhost:3000/api/labs/synlab-vi/bookings/${targetBooking.id}`, {
            method: 'PATCH',
            cookie: ownerCookie,
            body: { action: 'accept', departmentId: chemDept.id }
          }),
          { params: { slug: 'synlab-vi', bookingId: targetBooking.id } }
        )
      ).status
    ).toBe(200);

    const assignRes = await labBookingPatch(
      makeReq(`http://localhost:3000/api/labs/synlab-vi/bookings/${targetBooking.id}`, {
        method: 'PATCH',
        cookie: ownerCookie,
        body: { action: 'assign', departmentId: chemDept.id, phlebotomistId: collector.userId }
      }),
      { params: { slug: 'synlab-vi', bookingId: targetBooking.id } }
    );
    expect(assignRes.status).toBe(200);
    expect((await assignRes.json()).status).toBe('collector_assigned');

    expect(
      (
        await labBookingPatch(
          makeReq(`http://localhost:3000/api/labs/synlab-vi/bookings/${targetBooking.id}`, {
            method: 'PATCH',
            cookie: ownerCookie,
            body: { action: 'message_patient', message: 'Please fast for 8 hours prior to home draw.' }
          }),
          { params: { slug: 'synlab-vi', bookingId: targetBooking.id } }
        )
      ).status
    ).toBe(200);

    // 5. Phlebotomist CAN record specimen collection -> creates barcoded sample
    const collectRes = await labBookingPatch(
      makeReq(`http://localhost:3000/api/labs/synlab-vi/bookings/${targetBooking.id}`, {
        method: 'PATCH',
        cookie: phlebotomistCookie,
        body: { action: 'record_collection', sampleType: 'EDTA + Fluoride Oxalate', notes: 'Collected at Lekki residence' }
      }),
      { params: { slug: 'synlab-vi', bookingId: targetBooking.id } }
    );
    expect(collectRes.status).toBe(200);
    const collectBody = await collectRes.json();
    expect(collectBody.status).toBe('sample_collected');
    expect(collectBody.sampleBarcode).toMatch(/^SMP-SYN-/);

    // 6. Lab Owner records Cash/POS payment collection, reconciles, and tests partial + full refund guards
    const payIntakeRes = await financePost(
      makeReq('http://localhost:3000/api/labs/synlab-vi/finance', {
        method: 'POST',
        cookie: ownerCookie,
        body: { action: 'record_payment', bookingId: targetBooking.id, provider: 'cash_pos' }
      }),
      ctx
    );
    expect(payIntakeRes.status).toBe(200);

    const finListRes = await financeGet(
      makeReq(`http://localhost:3000/api/labs/synlab-vi/finance?q=${createdBooking.reference}`, { cookie: ownerCookie }),
      ctx
    );
    expect(finListRes.status).toBe(200);
    const finBody = await finListRes.json();
    const tx = finBody.transactions.find((t: any) => t.bookingId === targetBooking.id);
    expect(tx).toBeTruthy();
    expect(tx.status).toBe('successful');

    // Scientist cannot reconcile or refund (403)
    expect(
      (
        await financePost(
          makeReq('http://localhost:3000/api/labs/synlab-vi/finance', {
            method: 'POST',
            cookie: scientistCookie,
            body: { action: 'reconcile', paymentId: tx.id }
          }),
          ctx
        )
      ).status
    ).toBe(403);

    // Owner reconciles payment
    expect(
      (
        await financePost(
          makeReq('http://localhost:3000/api/labs/synlab-vi/finance', {
            method: 'POST',
            cookie: ownerCookie,
            body: { action: 'reconcile', paymentId: tx.id, notes: 'POS terminal batch settled' }
          }),
          ctx
        )
      ).status
    ).toBe(200);

    // Over-refund rejected (400)
    expect(
      (
        await financePost(
          makeReq('http://localhost:3000/api/labs/synlab-vi/finance', {
            method: 'POST',
            cookie: ownerCookie,
            body: { action: 'refund', paymentId: tx.id, amountKobo: tx.amountKobo + 1000, reason: 'Invalid over-refund' }
          }),
          ctx
        )
      ).status
    ).toBe(400);

    // Partial refund succeeds, then remaining full refund succeeds, then duplicate refund fails (400)
    const half = Math.floor(tx.amountKobo / 2);
    const rem = tx.amountKobo - half;
    const r1 = await financePost(
      makeReq('http://localhost:3000/api/labs/synlab-vi/finance', {
        method: 'POST',
        cookie: ownerCookie,
        body: { action: 'refund', paymentId: tx.id, amountKobo: half, reason: 'Cancelled second test line item' }
      }),
      ctx
    );
    expect(r1.status).toBe(201);
    expect((await r1.json()).refund.fullRefund).toBe(false);

    const r2 = await financePost(
      makeReq('http://localhost:3000/api/labs/synlab-vi/finance', {
        method: 'POST',
        cookie: ownerCookie,
        body: { action: 'refund', paymentId: tx.id, amountKobo: rem, reason: 'Remaining balance returned' }
      }),
      ctx
    );
    expect(r2.status).toBe(201);
    expect((await r2.json()).refund.fullRefund).toBe(true);

    const rDup = await financePost(
      makeReq('http://localhost:3000/api/labs/synlab-vi/finance', {
        method: 'POST',
        cookie: ownerCookie,
        body: { action: 'refund', paymentId: tx.id, amountKobo: 100, reason: 'Double refund guard test' }
      }),
      ctx
    );
    expect(rDup.status).toBe(400);
  });

  it('enforces inventory RBAC, supplier & purchase restock, atomic consumption, and low-stock threshold alerts', async () => {
    const ctx = { params: { slug: 'synlab-vi' } };

    // Phlebotomist has no inventory access (403); Scientist can read (200) but cannot mutate (403)
    expect(
      (await inventoryGet(makeReq('http://localhost:3000/api/labs/synlab-vi/inventory', { cookie: phlebotomistCookie }), ctx)).status
    ).toBe(403);
    expect(
      (await inventoryGet(makeReq('http://localhost:3000/api/labs/synlab-vi/inventory', { cookie: scientistCookie }), ctx)).status
    ).toBe(200);
    expect(
      (
        await inventoryPost(
          makeReq('http://localhost:3000/api/labs/synlab-vi/inventory', {
            method: 'POST',
            cookie: scientistCookie,
            body: { action: 'create_supplier', name: 'Blocked Supplier' }
          }),
          ctx
        )
      ).status
    ).toBe(403);

    // Owner creates supplier, registers reagent, records purchase, consumes safely, and hits negative guard
    const supRes = await inventoryPost(
      makeReq('http://localhost:3000/api/labs/synlab-vi/inventory', {
        method: 'POST',
        cookie: ownerCookie,
        body: {
          action: 'create_supplier',
          name: `BioTech Diagnostics ${suffix}`,
          contactName: 'Kunle Bello',
          phone: '+2348095556667'
        }
      }),
      ctx
    );
    expect(supRes.status).toBe(201);
    const supplierId = (await supRes.json()).supplier.id;

    const itemRes = await inventoryPost(
      makeReq('http://localhost:3000/api/labs/synlab-vi/inventory', {
        method: 'POST',
        cookie: ownerCookie,
        body: {
          action: 'create_item',
          sku: `RGT-TEST-${suffix.slice(-5).toUpperCase()}`,
          name: `Creatinine Jaffe Kit ${suffix}`,
          itemType: 'reagent',
          unit: 'kits',
          initialQuantity: 6,
          minimumThreshold: 5,
          unitCostKobo: 2200000,
          supplierId,
          batchNumber: 'LOT-P4-01'
        }
      }),
      ctx
    );
    expect(itemRes.status).toBe(201);
    const itemId = (await itemRes.json()).item.id;

    // Purchase restock +4 -> bal = 10
    const purRes = await inventoryPost(
      makeReq('http://localhost:3000/api/labs/synlab-vi/inventory', {
        method: 'POST',
        cookie: ownerCookie,
        body: {
          action: 'record_purchase',
          itemId,
          supplierId,
          invoiceNumber: `INV-P4-${suffix}`,
          quantity: 4,
          unitCostKobo: 2250000,
          batchNumber: 'LOT-P4-02'
        }
      }),
      ctx
    );
    expect(purRes.status).toBe(201);
    expect((await purRes.json()).newBalance).toBe(10);

    // Consume -6 -> bal = 4 (drops below minimumThreshold 5 -> low_stock!)
    const conRes = await inventoryPost(
      makeReq('http://localhost:3000/api/labs/synlab-vi/inventory', {
        method: 'POST',
        cookie: ownerCookie,
        body: {
          action: 'record_movement',
          itemId,
          movementType: 'consumption',
          quantity: 6,
          reason: 'Daily chemistry analyzer calibration & runs'
        }
      }),
      ctx
    );
    expect(conRes.status).toBe(200);
    expect((await conRes.json()).newBalance).toBe(4);

    // Over-consumption (-10 when balance is 4) rejected with 400
    const overRes = await inventoryPost(
      makeReq('http://localhost:3000/api/labs/synlab-vi/inventory', {
        method: 'POST',
        cookie: ownerCookie,
        body: {
          action: 'record_movement',
          itemId,
          movementType: 'consumption',
          quantity: 10,
          reason: 'Should fail negative check'
        }
      }),
      ctx
    );
    expect(overRes.status).toBe(400);

    // PATCH threshold update + verify item appears as low_stock in GET inventory and audit log
    expect(
      (
        await inventoryPatch(
          makeReq('http://localhost:3000/api/labs/synlab-vi/inventory', {
            method: 'PATCH',
            cookie: ownerCookie,
            body: { itemId, minimumThreshold: 5 }
          }),
          ctx
        )
      ).status
    ).toBe(200);

    const invAfter = await (
      await inventoryGet(makeReq('http://localhost:3000/api/labs/synlab-vi/inventory', { cookie: ownerCookie }), ctx)
    ).json();
    const updatedItem = invAfter.items.find((i: any) => i.id === itemId);
    expect(updatedItem.quantityOnHand).toBe(4);
    expect(updatedItem.stockStatus).toBe('low_stock');

    const auditLogs = await (
      await auditGet(makeReq('http://localhost:3000/api/labs/synlab-vi/audit?entityType=inventory_item', { cookie: ownerCookie }), ctx)
    ).json();
    expect(auditLogs.logs.some((l: any) => l.entityId === itemId && l.action === 'STOCK_MOVEMENT_LOGGED')).toBe(true);
  });
});
