import { describe, it, expect, beforeAll } from 'vitest';
import { NextRequest } from 'next/server';
import { runSeed } from '../src/db/bootstrap';
import { SESSION_COOKIE_NAME } from '../src/modules/auth/session';
import {
  formatMinorCurrency,
  formatLocalizedDate,
  computeTaxBreakdown,
  convertClinicalUnitValue
} from '../src/modules/i18n/config';
import { getLocalizedMessages } from '../src/modules/i18n/messages';
import { getPaymentProviderForCountry } from '../src/modules/payments';

import { POST as loginPost } from '../src/app/api/auth/login/route';
import { GET as publicMarketsGet } from '../src/app/api/i18n/markets/route';
import { GET as adminMarketsGet, PATCH as adminMarketsPatch } from '../src/app/api/admin/markets/route';
import { GET as labSettingsGet, PATCH as labSettingsPatch } from '../src/app/api/labs/[slug]/settings/route';
import { POST as bookingsPost } from '../src/app/api/bookings/route';
import { GET as catalogGet, POST as catalogPost } from '../src/app/api/labs/[slug]/catalog/route';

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

describe('Phase 9 International-Ready Multi-Market, Currency, Tax & Clinical Units Architecture', () => {
  let platformAdminCookie = '';
  let labOwnerCookie = '';
  let patientCookie = '';

  beforeAll(async () => {
    await runSeed();
    platformAdminCookie = await loginAs('admin@lablink.ng');
    labOwnerCookie = await loginAs('admin@synlabvi.ng');
    patientCookie = await loginAs('olumide.adeyemi@example.com');
  }, 60000);

  it('computes multi-currency formatting, date localization, country tax breakdowns, clinical unit conversions, and locale messages', () => {
    expect(formatMinorCurrency(715000, 'NGN', 'en-NG')).toContain('₦');
    expect(formatMinorCurrency(715000, 'NGN', 'en-NG')).toContain('7,150');
    expect(formatMinorCurrency(4550, 'GBP', 'en-GB')).toContain('£');
    expect(formatMinorCurrency(4550, 'USD', 'en-US')).toContain('$');

    const isoSample = '2026-12-14T15:30:00Z';
    expect(formatLocalizedDate(isoSample, { timezone: 'Africa/Lagos', dateFormat: 'DD/MM/YYYY' })).toBe('14/12/2026');
    expect(formatLocalizedDate(isoSample, { timezone: 'America/New_York', dateFormat: 'MM/DD/YYYY' })).toBe('12/14/2026');
    expect(formatLocalizedDate(isoSample, { timezone: 'UTC', dateFormat: 'YYYY-MM-DD' })).toBe('2026-12-14');

    // Medical exempt tax calculation yields 0 tax; non-exempt exclusive VAT calculates accurately
    const exemptTax = computeTaxBreakdown(100000, { rateBps: 750, medicalExempt: true, taxInclusive: true });
    expect(exemptTax.taxMinor).toBe(0);
    expect(exemptTax.totalMinor).toBe(100000);

    const exclusiveVat = computeTaxBreakdown(100000, { rateBps: 750, medicalExempt: false, taxInclusive: false });
    expect(exclusiveVat.taxMinor).toBe(7500);
    expect(exclusiveVat.totalMinor).toBe(107500);

    // SI <-> Conventional unit conversions
    const fbsToConv = convertClinicalUnitValue('Fasting Blood Glucose', 5.0, 'mmol/L', 'conventional');
    expect(fbsToConv.converted).toBe(true);
    expect(fbsToConv.unit).toBe('mg/dL');
    expect(fbsToConv.value).toBeCloseTo(90.1, 1);

    const fbsBackToSi = convertClinicalUnitValue('Fasting Blood Glucose', 90.1, 'mg/dL', 'SI');
    expect(fbsBackToSi.converted).toBe(true);
    expect(fbsBackToSi.unit).toBe('mmol/L');
    expect(fbsBackToSi.value).toBeCloseTo(5.0, 1);

    // Localizable messages dictionary
    expect(getLocalizedMessages('fr').clinicalReportHeader).toContain('Biologie Médicale');
    expect(getLocalizedMessages('en-NG').authorizedReleaseLabel).toBe('Authorised Signatory');
  });

  it('keeps only Nigeria visible in public markets initially while staging expansion countries for Super Admin', async () => {
    const pubRes = await publicMarketsGet(makeReq('http://localhost:3000/api/i18n/markets'));
    expect(pubRes.status).toBe(200);
    const pubData = await pubRes.json();
    expect(pubData.defaultCountryCode).toBe('NG');
    expect(pubData.markets.map((m: any) => m.countryCode)).toEqual(['NG']);

    // Unsupported country lookup stays hidden from public market discovery
    const stagedLookup = await publicMarketsGet(makeReq('http://localhost:3000/api/i18n/markets?country=GB'));
    expect(stagedLookup.status).toBe(404);

    // Non-admin cannot access /api/admin/markets
    const nonAdmin = await adminMarketsGet(
      makeReq('http://localhost:3000/api/admin/markets', { cookie: labOwnerCookie })
    );
    expect(nonAdmin.status).toBe(403);

    // Super Admin sees all 5 staged markets (NG active + GH, KE, GB, US staged)
    const adminRes = await adminMarketsGet(
      makeReq('http://localhost:3000/api/admin/markets', { cookie: platformAdminCookie })
    );
    expect(adminRes.status).toBe(200);
    const adminData = await adminRes.json();
    expect(adminData.markets.length).toBeGreaterThanOrEqual(5);
    expect(adminData.markets.find((m: any) => m.countryCode === 'GB')?.isSupported).toBe(false);

    // Lab cannot switch to an unsupported country market
    const badSwitch = await labSettingsPatch(
      makeReq('http://localhost:3000/api/labs/synlab-vi/settings', {
        method: 'PATCH',
        cookie: labOwnerCookie,
        body: { countryCode: 'GB' }
      }),
      { params: { slug: 'synlab-vi' } }
    );
    expect(badSwitch.status).toBe(400);
  });

  it('supports Super Admin market activation, lab-level localization & tax calculation on bookings, and multi-unit reference ranges', async () => {
    // 1. Activate GH temporarily as Super Admin
    const activateGh = await adminMarketsPatch(
      makeReq('http://localhost:3000/api/admin/markets', {
        method: 'PATCH',
        cookie: platformAdminCookie,
        body: { countryCode: 'GH', isSupported: true }
      })
    );
    expect(activateGh.status).toBe(200);

    const pubAfter = await publicMarketsGet(makeReq('http://localhost:3000/api/i18n/markets'));
    const pubAfterData = await pubAfter.json();
    expect(pubAfterData.markets.map((m: any) => m.countryCode)).toContain('GH');

    // Revert GH back to staged so default Nigeria-only UX remains clean after test
    await adminMarketsPatch(
      makeReq('http://localhost:3000/api/admin/markets', {
        method: 'PATCH',
        cookie: platformAdminCookie,
        body: { countryCode: 'GH', isSupported: false }
      })
    );

    // 2. Verify LabOS settings GET returns NG regulatory schema & supported markets
    const setRes = await labSettingsGet(
      makeReq('http://localhost:3000/api/labs/synlab-vi/settings', { cookie: labOwnerCookie }),
      { params: { slug: 'synlab-vi' } }
    );
    expect(setRes.status).toBe(200);
    const setData = await setRes.json();
    expect(setData.marketConfig.regulatoryConfig.bodyCode).toBe('MLSCN');

    // 3. Configure custom diagnostic tax rate & conventional clinical units on synlab-vi temporarily, test booking tax calculation, then restore cleanly
    const patchTax = await labSettingsPatch(
      makeReq('http://localhost:3000/api/labs/synlab-vi/settings', {
        method: 'PATCH',
        cookie: labOwnerCookie,
        body: { taxRateBps: 500, dateFormat: 'YYYY-MM-DD', unitSystem: 'conventional' }
      }),
      { params: { slug: 'synlab-vi' } }
    );
    expect(patchTax.status).toBe(200);
    const patchedLab = (await patchTax.json()).lab;
    expect(patchedLab.taxRateBps).toBe(500);
    expect(patchedLab.dateFormat).toBe('YYYY-MM-DD');
    expect(patchedLab.unitSystem).toBe('conventional');

    // Booking computes tax accurately and stores explicit currencyCode
    const bookRes = await bookingsPost(
      makeReq('http://localhost:3000/api/bookings', {
        method: 'POST',
        cookie: patientCookie,
        body: {
          labSlug: 'synlab-vi',
          testCodes: ['FBS'],
          collectionType: 'walk_in',
          scheduledDate: '2026-12-28',
          scheduledSlot: '09:00 - 10:00 AM',
          paymentOption: 'pay_at_lab'
        }
      })
    );
    expect(bookRes.status).toBe(201);
    const bookData = await bookRes.json();
    expect(bookData.booking.currencyCode).toBe('NGN');
    expect(bookData.booking.taxKobo).toBeGreaterThan(0);

    // Restore Synlab VI defaults cleanly (0 bps medical-exempt tax, DD/MM/YYYY, SI)
    await labSettingsPatch(
      makeReq('http://localhost:3000/api/labs/synlab-vi/settings', {
        method: 'PATCH',
        cookie: labOwnerCookie,
        body: { taxRateBps: 0, dateFormat: 'DD/MM/YYYY', unitSystem: 'SI' }
      }),
      { params: { slug: 'synlab-vi' } }
    );

    // 4. Verify country-specific payment adapter resolution returns mock cleanly without live keys
    const providerNg = getPaymentProviderForCountry('NG');
    const providerUs = getPaymentProviderForCountry('US');
    expect(providerNg).toBeDefined();
    expect(providerUs).toBeDefined();

    // 5. Verify reference_ranges supports unitSystem & countryCode metadata via RLS-scoped catalog API
    const catListRes = await catalogGet(
      makeReq('http://localhost:3000/api/labs/synlab-vi/catalog', { cookie: labOwnerCookie }),
      { params: { slug: 'synlab-vi' } }
    );
    expect(catListRes.status).toBe(200);
    const catListData = await catListRes.json();
    const fbsTest = (catListData.tests || []).find((t: any) => t.code === 'FBS');
    expect(fbsTest?.id).toBeTruthy();

    const addRangeRes = await catalogPost(
      makeReq('http://localhost:3000/api/labs/synlab-vi/catalog', {
        method: 'POST',
        cookie: labOwnerCookie,
        body: {
          action: 'add_reference_range',
          testId: fbsTest.id,
          parameterName: 'Fasting Glucose (Conventional)',
          lowValue: 70,
          highValue: 99,
          criticalLow: 45,
          criticalHigh: 400,
          unit: 'mg/dL',
          sex: 'all',
          unitSystem: 'conventional',
          countryCode: 'US'
        }
      }),
      { params: { slug: 'synlab-vi' } }
    );
    expect(addRangeRes.status).toBe(201);

    const catAfterRes = await catalogGet(
      makeReq('http://localhost:3000/api/labs/synlab-vi/catalog', { cookie: labOwnerCookie }),
      { params: { slug: 'synlab-vi' } }
    );
    const catAfterData = await catAfterRes.json();
    const fbsAfter = (catAfterData.tests || []).find((t: any) => t.code === 'FBS');
    expect(
      (fbsAfter?.referenceRanges || []).some(
        (r: any) => r.unit === 'mg/dL' && r.unitSystem === 'conventional' && r.countryCode === 'US'
      )
    ).toBe(true);
  });
});
