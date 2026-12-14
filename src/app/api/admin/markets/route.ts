import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { ensureDemoBootstrapped } from '@/db/bootstrap';
import { requireAuth } from '@/modules/auth/session';
import { getMarketConfigs } from '@/modules/i18n/config';
import { recordAuditLog } from '@/modules/audit/logger';
import { getClientIp } from '@/modules/security/rate-limit';

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ['platform_admin']);
  if (auth.errorResponse || !auth.user) return auth.errorResponse!;

  try {
    const db = await getDb();
    await ensureDemoBootstrapped(db);

    const markets = await getMarketConfigs(db, { includeUnsupported: true });
    return NextResponse.json({ markets });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to load platform market configurations' }, { status: 500 });
  }
}

const UpdateMarketSchema = z.object({
  countryCode: z.string().trim().length(2).transform((v) => v.toUpperCase()),
  isSupported: z.boolean().optional(),
  dateFormat: z.enum(['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD']).optional(),
  defaultUnitSystem: z.enum(['SI', 'conventional']).optional(),
  timezone: z.string().trim().min(2).max(100).optional(),
  locale: z.string().trim().min(2).max(20).optional(),
  taxConfig: z
    .object({
      taxName: z.string().trim().min(1).max(40),
      rateBps: z.number().int().min(0).max(5000),
      medicalExempt: z.boolean(),
      taxInclusive: z.boolean()
    })
    .optional(),
  paymentProviders: z.array(z.string().trim().min(2).max(40)).min(1).optional()
});

export async function PATCH(req: NextRequest) {
  const auth = await requireAuth(req, ['platform_admin']);
  if (auth.errorResponse || !auth.user) return auth.errorResponse!;

  try {
    const json = await req.json().catch(() => null);
    const parsed = UpdateMarketSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid market configuration update' },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const db = await getDb();
    await ensureDemoBootstrapped(db);

    const existing = await db.query<{ country_code: string; is_default: boolean }>(
      'SELECT country_code, is_default FROM country_configs WHERE country_code = $1 LIMIT 1',
      [d.countryCode]
    );
    if (!existing.rows[0]) {
      return NextResponse.json({ error: 'Country configuration not found' }, { status: 404 });
    }
    if (existing.rows[0].is_default && d.isSupported === false) {
      return NextResponse.json({ error: 'Default launch market cannot be disabled' }, { status: 400 });
    }

    await db.query(
      `UPDATE country_configs
       SET is_supported = COALESCE($2, is_supported),
           date_format = COALESCE($3, date_format),
           default_unit_system = COALESCE($4, default_unit_system),
           timezone = COALESCE($5, timezone),
           locale = COALESCE($6, locale),
           tax_config = COALESCE($7::jsonb, tax_config),
           payment_providers = COALESCE($8::jsonb, payment_providers),
           updated_at = CURRENT_TIMESTAMP
       WHERE country_code = $1`,
      [
        d.countryCode,
        d.isSupported ?? null,
        d.dateFormat ?? null,
        d.defaultUnitSystem ?? null,
        d.timezone ?? null,
        d.locale ?? null,
        d.taxConfig ? JSON.stringify(d.taxConfig) : null,
        d.paymentProviders ? JSON.stringify(d.paymentProviders) : null
      ]
    );

    await recordAuditLog(db, {
      actorId: auth.user.id,
      actorRole: auth.user.role,
      action: 'PLATFORM_MARKET_UPDATED',
      entityType: 'country_config',
      entityId: d.countryCode,
      description: `Updated country market configuration for ${d.countryCode}${
        d.isSupported !== undefined ? ` (supported=${d.isSupported})` : ''
      }`,
      ipAddress: getClientIp(req)
    });

    const markets = await getMarketConfigs(db, { includeUnsupported: true });
    const updated = markets.find((m) => m.countryCode === d.countryCode);
    return NextResponse.json({ updated: true, market: updated });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to update country market configuration' }, { status: 500 });
  }
}
