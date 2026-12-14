import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '../../../../../db/client';
import { ensureDemoBootstrapped } from '../../../../../db/bootstrap';
import { withTenantContext } from '../../../../../db/rls';

export async function GET(
  _req: NextRequest,
  context: { params: { slug: string } }
) {
  try {
    const slug = decodeURIComponent(context.params.slug || '').trim();
    if (!slug) {
      return NextResponse.json({ error: 'Laboratory slug is required' }, { status: 400 });
    }

    const db = await getDb();
    await ensureDemoBootstrapped(db);

    const labRes = await db.query<{
      id: string;
      name: string;
      slug: string;
      mlscn_number: string;
      cac_number: string | null;
      verification_status: string;
      address: string;
      state: string;
      lga: string;
      phone: string;
      email: string;
      home_collection_enabled: boolean;
      home_collection_fee_kobo: number;
      opening_hours: Record<string, string>;
      turnaround_summary: string | null;
      highlights: string | null;
      is_seed_demo: boolean;
    }>(
      `SELECT id, name, slug, mlscn_number, cac_number, verification_status, address, state, lga,
              phone, email, home_collection_enabled, home_collection_fee_kobo, opening_hours,
              turnaround_summary, highlights, COALESCE(is_seed_demo, false) AS is_seed_demo
       FROM labs
       WHERE slug = $1 AND verification_status = 'verified'
       LIMIT 1`,
      [slug]
    );

    const lab = labRes.rows[0];
    if (!lab) {
      return NextResponse.json({ error: 'Verified laboratory not found' }, { status: 404 });
    }

    const tests = await withTenantContext(db, { labId: lab.id }, async (scopedDb) => {
      const tRes = await scopedDb.query<{
        id: string;
        code: string;
        name: string;
        category: string;
        sample_type: string;
        price_kobo: number;
        turnaround_hours: number;
        preparation_notes: string | null;
      }>(
        `SELECT id, code, name, category, sample_type, price_kobo, turnaround_hours, preparation_notes
         FROM tests
         WHERE lab_id = $1 AND is_active = true
         ORDER BY category ASC, name ASC`,
        [lab.id]
      );
      return tRes.rows;
    });

    return NextResponse.json({
      lab: {
        id: lab.id,
        name: lab.name,
        slug: lab.slug,
        mlscnNumber: lab.mlscn_number,
        cacNumber: lab.cac_number,
        address: lab.address,
        state: lab.state,
        lga: lab.lga,
        phone: lab.phone,
        email: lab.email,
        homeCollectionEnabled: lab.home_collection_enabled,
        homeCollectionFeeKobo: lab.home_collection_fee_kobo,
        openingHours: lab.opening_hours,
        turnaroundSummary: lab.turnaround_summary || '2-4 hours',
        highlights: lab.highlights || 'MLSCN Accredited Diagnostic Facility',
        isSeedDemo: lab.is_seed_demo
      },
      tests: tests.map((t) => ({
        id: t.id,
        code: t.code,
        name: t.name,
        category: t.category,
        sampleType: t.sample_type,
        priceKobo: t.price_kobo,
        turnaroundHours: t.turnaround_hours,
        preparationNotes: t.preparation_notes || ''
      }))
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to load laboratory profile' }, { status: 500 });
  }
}
