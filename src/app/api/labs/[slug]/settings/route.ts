import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { resolveTenantAccess } from '@/modules/tenancy/service';
import { getMarketConfigByCountry, getMarketConfigs } from '@/modules/i18n/config';
import { recordAuditLog } from '@/modules/audit/logger';
import { getClientIp } from '@/modules/security/rate-limit';

export async function GET(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:settings.read');
  if (access.errorResponse) return access.errorResponse;

  const [marketConfig, supportedMarkets] = await Promise.all([
    getMarketConfigByCountry(access.db, access.lab.countryCode),
    getMarketConfigs(access.db, { includeUnsupported: false })
  ]);

  return NextResponse.json({
    lab: access.lab,
    marketConfig,
    supportedMarkets,
    membership: access.membership,
    permissions: access.permissions,
    isPlatformAdmin: access.isPlatformAdmin
  });
}

const UpdateSettingsSchema = z.object({
  name: z.string().trim().min(2).max(200).optional(),
  phone: z.string().trim().min(7).max(50).optional(),
  email: z.string().trim().email().optional(),
  address: z.string().trim().min(5).max(300).optional(),
  city: z.string().trim().max(100).optional().nullable(),
  lga: z.string().trim().min(2).max(100).optional(),
  state: z.string().trim().min(2).max(100).optional(),
  postalCode: z.string().trim().max(20).optional().nullable(),
  countryCode: z.string().trim().length(2).transform((v) => v.toUpperCase()).optional(),
  currencyCode: z.string().trim().length(3).transform((v) => v.toUpperCase()).optional(),
  timezone: z.string().trim().min(2).max(100).optional(),
  locale: z.string().trim().min(2).max(20).optional(),
  dateFormat: z.enum(['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD']).optional(),
  unitSystem: z.enum(['SI', 'conventional']).optional(),
  regulatoryBody: z.string().trim().min(2).max(60).optional(),
  taxRateBps: z.number().int().min(0).max(5000).optional(),
  homeCollectionEnabled: z.boolean().optional(),
  homeCollectionFeeKobo: z.number().int().min(0).max(50000000).optional(),
  turnaroundSummary: z.string().trim().min(2).max(100).optional(),
  highlights: z.string().trim().max(250).optional().nullable(),
  openingHours: z.record(z.string().max(60)).optional()
});

export async function PATCH(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:settings.manage');
  if (access.errorResponse) return access.errorResponse;

  try {
    const json = await req.json().catch(() => null);
    const parsed = UpdateSettingsSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid facility settings payload' },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const { db, lab, user } = access;

    if (d.countryCode && d.countryCode !== lab.countryCode) {
      const targetMarket = await getMarketConfigByCountry(db, d.countryCode);
      if (!targetMarket.isSupported || targetMarket.countryCode !== d.countryCode) {
        return NextResponse.json(
          { error: `Country market '${d.countryCode}' is not currently enabled on this platform.` },
          { status: 400 }
        );
      }
    }

    const updatedRes = await db.query<any>(
      `UPDATE labs
       SET name = COALESCE($2, name),
           phone = COALESCE($3, phone),
           email = COALESCE($4, email),
           address = COALESCE($5, address),
           city = COALESCE($6, city),
           lga = COALESCE($7, lga),
           state = COALESCE($8, state),
           postal_code = COALESCE($9, postal_code),
           home_collection_enabled = COALESCE($10, home_collection_enabled),
           home_collection_fee_kobo = COALESCE($11, home_collection_fee_kobo),
           turnaround_summary = COALESCE($12, turnaround_summary),
           highlights = COALESCE($13, highlights),
           opening_hours = COALESCE($14::jsonb, opening_hours),
           country_code = COALESCE($15, country_code),
           currency_code = COALESCE($16, currency_code),
           timezone = COALESCE($17, timezone),
           locale = COALESCE($18, locale),
           date_format = COALESCE($19, date_format),
           unit_system = COALESCE($20, unit_system),
           regulatory_body = COALESCE($21, regulatory_body),
           tax_rate_bps = COALESCE($22, tax_rate_bps),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING id, name, slug, mlscn_number, cac_number, verification_status,
                 address, city, lga, state, postal_code, country_code, currency_code, timezone,
                 locale, date_format, unit_system, regulatory_body, tax_rate_bps,
                 phone, email, home_collection_enabled, home_collection_fee_kobo,
                 opening_hours, turnaround_summary, highlights`,
      [
        lab.id,
        d.name ?? null,
        d.phone ?? null,
        d.email ? d.email.toLowerCase() : null,
        d.address ?? null,
        d.city !== undefined ? d.city : null,
        d.lga ?? null,
        d.state ?? null,
        d.postalCode !== undefined ? d.postalCode : null,
        d.homeCollectionEnabled !== undefined ? d.homeCollectionEnabled : null,
        d.homeCollectionFeeKobo !== undefined ? d.homeCollectionFeeKobo : null,
        d.turnaroundSummary ?? null,
        d.highlights !== undefined ? d.highlights : null,
        d.openingHours ? JSON.stringify(d.openingHours) : null,
        d.countryCode ?? null,
        d.currencyCode ?? null,
        d.timezone ?? null,
        d.locale ?? null,
        d.dateFormat ?? null,
        d.unitSystem ?? null,
        d.regulatoryBody ?? null,
        d.taxRateBps !== undefined ? d.taxRateBps : null
      ]
    );

    await recordAuditLog(db, {
      labId: lab.id,
      actorId: user.id,
      actorRole: access.membership?.subRole || user.role,
      action: 'LAB_SETTINGS_UPDATED',
      entityType: 'lab',
      entityId: lab.id,
      description: `Updated settings for ${lab.name}`,
      ipAddress: getClientIp(req)
    });

    const row = updatedRes.rows[0];
    return NextResponse.json({
      lab: {
        id: row.id,
        name: row.name,
        slug: row.slug,
        mlscnNumber: row.mlscn_number,
        cacNumber: row.cac_number,
        verificationStatus: row.verification_status,
        address: row.address,
        city: row.city,
        lga: row.lga,
        state: row.state,
        postalCode: row.postal_code,
        countryCode: row.country_code,
        currencyCode: row.currency_code,
        timezone: row.timezone,
        locale: row.locale,
        dateFormat: row.date_format,
        unitSystem: row.unit_system,
        regulatoryBody: row.regulatory_body,
        taxRateBps: Number(row.tax_rate_bps || 0),
        phone: row.phone,
        email: row.email,
        homeCollectionEnabled: row.home_collection_enabled,
        homeCollectionFeeKobo: row.home_collection_fee_kobo,
        openingHours: row.opening_hours,
        turnaroundSummary: row.turnaround_summary,
        highlights: row.highlights
      }
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to update settings' }, { status: 500 });
  }
}
