import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db/client';
import { ensureDemoBootstrapped } from '@/db/bootstrap';
import { getMarketConfigs } from '@/modules/i18n/config';

/**
 * Public supported-markets endpoint.
 * Intentionally returns ONLY active supported markets (Nigeria initially) so unsupported countries
 * do not clutter patient or onboarding UI until enabled by Super Admin.
 */
export async function GET(req: NextRequest) {
  try {
    const db = await getDb();
    await ensureDemoBootstrapped(db);

    const { searchParams } = new URL(req.url);
    const countryParam = searchParams.get('country')?.trim().toUpperCase();
    const markets = await getMarketConfigs(db, { includeUnsupported: false });

    if (countryParam) {
      const match = markets.find((m) => m.countryCode === countryParam) || null;
      if (!match) {
        return NextResponse.json({ error: 'Market not currently active on this platform' }, { status: 404 });
      }
      return NextResponse.json({ market: match });
    }

    return NextResponse.json({
      defaultCountryCode: markets.find((m) => m.isDefault)?.countryCode || 'NG',
      markets
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to load supported markets' }, { status: 500 });
  }
}
