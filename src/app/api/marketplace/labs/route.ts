import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '../../../../db/client';
import { ensureDemoBootstrapped } from '../../../../db/bootstrap';
import { withTenantContext } from '../../../../db/rls';

export async function GET(req: NextRequest) {
  try {
    const db = await getDb();
    await ensureDemoBootstrapped(db);

    const { searchParams } = new URL(req.url);
    const state = searchParams.get('state')?.trim();
    const lga = searchParams.get('lga')?.trim();
    const q = searchParams.get('q')?.trim().toLowerCase();
    const homeOnly = searchParams.get('home') === 'true';

    const params: any[] = [];
    const conditions: string[] = [`l.verification_status = 'verified'`];

    if (state && state !== 'All') {
      params.push(state);
      conditions.push(`l.state = $${params.length}`);
    }
    if (lga && lga !== 'All') {
      params.push(lga);
      conditions.push(`l.lga = $${params.length}`);
    }
    if (homeOnly) {
      conditions.push(`l.home_collection_enabled = true`);
    }
    if (q) {
      params.push(`%${q}%`);
      conditions.push(`(LOWER(l.name) LIKE $${params.length} OR LOWER(l.address) LIKE $${params.length} OR LOWER(l.lga) LIKE $${params.length})`);
    }

    const res = await withTenantContext(db, { isPlatformAdmin: true }, async (scopedDb) => {
      return scopedDb.query<{
        id: string;
        name: string;
        slug: string;
        mlscn_number: string;
        address: string;
        state: string;
        lga: string;
        phone: string;
        home_collection_enabled: boolean;
        home_collection_fee_kobo: number;
        opening_hours: Record<string, string>;
        turnaround_summary: string | null;
        highlights: string | null;
        is_seed_demo: boolean;
        test_count: number;
      }>(
        `SELECT l.id, l.name, l.slug, l.mlscn_number, l.address, l.state, l.lga, l.phone,
                l.home_collection_enabled, l.home_collection_fee_kobo, l.opening_hours,
                l.turnaround_summary, l.highlights, COALESCE(l.is_seed_demo, false) AS is_seed_demo,
                COUNT(t.id)::int AS test_count
         FROM labs l
         LEFT JOIN tests t ON t.lab_id = l.id AND t.is_active = true
         WHERE ${conditions.join(' AND ')}
         GROUP BY l.id
         ORDER BY l.created_at ASC`,
        params
      );
    });

    return NextResponse.json({
      labs: res.rows.map((r) => ({
        id: r.id,
        name: r.name,
        slug: r.slug,
        mlscnNumber: r.mlscn_number,
        address: r.address,
        state: r.state,
        lga: r.lga,
        phone: r.phone,
        homeCollectionEnabled: r.home_collection_enabled,
        homeCollectionFeeKobo: r.home_collection_fee_kobo,
        openingHours: r.opening_hours,
        turnaroundSummary: r.turnaround_summary || '2-4 hours',
        highlights: r.highlights || 'MLSCN Accredited Diagnostic Facility',
        isSeedDemo: r.is_seed_demo,
        testCount: r.test_count
      }))
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to load laboratories' }, { status: 500 });
  }
}
