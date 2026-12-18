import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '../../../../db/client';
import { ensureDemoBootstrapped } from '../../../../db/bootstrap';
import { withTenantContext } from '../../../../db/rls';

const DEPT_CATEGORY_MAP: Record<string, string[]> = {
  chemistry: ['Clinical Chemistry', 'Clinical Chemistry / Immunology', 'Gastroenterology'],
  hematology: ['Hematology', 'Hematology / Coagulation'],
  parasitology: ['Parasitology'],
  serology: ['Serology', 'Serology / Virology', 'Microbiology'],
  hormonal: ['Endocrinology', 'Reproductive Biology', 'Tumor Markers'],
  wellness: ['Clinical Chemistry', 'Hematology', 'Point of Care']
};

export async function GET(req: NextRequest) {
  try {
    const db = await getDb();
    await ensureDemoBootstrapped(db);

    const { searchParams } = new URL(req.url);
    const q = searchParams.get('q')?.trim().toLowerCase() || '';
    const dept = searchParams.get('dept')?.trim().toLowerCase() || 'all';
    const state = searchParams.get('state')?.trim() || 'All';
    const lga = searchParams.get('lga')?.trim() || 'All';
    const labSlug = searchParams.get('lab')?.trim() || '';
    const testCode = searchParams.get('test')?.trim().toUpperCase() || '';
    const homeOnly = searchParams.get('home') === 'true';
    const sort = searchParams.get('sort') || 'price_asc';

    const params: any[] = [];
    const conditions: string[] = [`l.verification_status = 'verified'`, `t.is_active = true`];

    if (q) {
      params.push(`%${q}%`);
      conditions.push(
        `(LOWER(t.name) LIKE $${params.length} OR LOWER(t.code) LIKE $${params.length} OR LOWER(t.category) LIKE $${params.length} OR LOWER(l.name) LIKE $${params.length} OR LOWER(l.lga) LIKE $${params.length})`
      );
    }

    if (dept && dept !== 'all') {
      const mappedCategories = DEPT_CATEGORY_MAP[dept];
      if (mappedCategories) {
        params.push(mappedCategories);
        conditions.push(`t.category = ANY($${params.length}::text[])`);
      } else {
        params.push(`%${dept}%`);
        conditions.push(`LOWER(t.category) LIKE $${params.length}`);
      }
    }

    if (state && state !== 'All') {
      params.push(state);
      conditions.push(`l.state = $${params.length}`);
    }

    if (lga && lga !== 'All') {
      params.push(lga);
      conditions.push(`l.lga = $${params.length}`);
    }

    if (labSlug && labSlug !== 'All') {
      params.push(labSlug);
      conditions.push(`l.slug = $${params.length}`);
    }

    if (testCode) {
      params.push(testCode);
      conditions.push(`UPPER(t.code) = $${params.length}`);
    }

    if (homeOnly) {
      conditions.push(`l.home_collection_enabled = true`);
    }

    const orderBy =
      sort === 'price_desc'
        ? 't.price_kobo DESC, t.turnaround_hours ASC'
        : sort === 'tat_asc'
          ? 't.turnaround_hours ASC, t.price_kobo ASC'
          : 't.price_kobo ASC, t.turnaround_hours ASC';

    const { res, facetsRes } = await withTenantContext(db, { isPlatformAdmin: true }, async (scopedDb) => {
      const testsRes = await scopedDb.query<{
        test_id: string;
        test_code: string;
        test_name: string;
        category: string;
        sample_type: string;
        price_kobo: number;
        turnaround_hours: number;
        preparation_notes: string | null;
        lab_id: string;
        lab_slug: string;
        lab_name: string;
        state: string;
        lga: string;
        address: string;
        mlscn_number: string;
        home_collection_enabled: boolean;
        home_collection_fee_kobo: number;
        is_seed_demo: boolean;
      }>(
        `SELECT t.id AS test_id, t.code AS test_code, t.name AS test_name, t.category,
                t.sample_type, t.price_kobo, t.turnaround_hours, t.preparation_notes,
                l.id AS lab_id, l.slug AS lab_slug, l.name AS lab_name, l.state, l.lga,
                l.address, l.mlscn_number, l.home_collection_enabled, l.home_collection_fee_kobo,
                COALESCE(l.is_seed_demo, false) AS is_seed_demo
         FROM tests t
         JOIN labs l ON l.id = t.lab_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY ${orderBy}
         LIMIT 100`,
        params
      );

      const fRes = await scopedDb.query<{ state: string; lga: string }>(
        `SELECT DISTINCT state, lga FROM labs WHERE verification_status = 'verified' ORDER BY state, lga`
      );
      return { res: testsRes, facetsRes: fRes };
    });

    return NextResponse.json({
      results: res.rows.map((r) => ({
        testId: r.test_id,
        testCode: r.test_code,
        testName: r.test_name,
        category: r.category,
        sampleType: r.sample_type,
        priceKobo: r.price_kobo,
        turnaroundHours: r.turnaround_hours,
        preparationNotes: r.preparation_notes || 'Follow standard collection guidance.',
        labId: r.lab_id,
        labSlug: r.lab_slug,
        labName: r.lab_name,
        state: r.state,
        lga: r.lga,
        address: r.address,
        mlscnNumber: r.mlscn_number,
        homeCollectionEnabled: r.home_collection_enabled,
        homeCollectionFeeKobo: r.home_collection_fee_kobo,
        isSeedDemo: r.is_seed_demo
      })),
      facets: {
        states: Array.from(new Set(facetsRes.rows.map((f) => f.state))),
        lgas: Array.from(new Set(facetsRes.rows.map((f) => f.lga)))
      }
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to search tests' }, { status: 500 });
  }
}
