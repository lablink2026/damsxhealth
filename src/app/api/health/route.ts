import { NextResponse } from 'next/server';
import { getDb } from '@/db/client';

export const dynamic = 'force-dynamic';

export async function GET() {
  const started = Date.now();
  try {
    const db = await getDb();
    await db.query('SELECT 1');
    const reg = await db.query<{ labs_ok: string | null; tests_ok: string | null }>(
      `SELECT to_regclass('public.labs') AS labs_ok, to_regclass('public.tests') AS tests_ok`
    );
    const schemaReady = Boolean(reg.rows[0]?.labs_ok && reg.rows[0]?.tests_ok);
    return NextResponse.json({
      status: schemaReady ? 'ok' : 'degraded',
      service: 'damsx-health-technology',
      db: 'connected',
      schemaReady,
      latencyMs: Date.now() - started,
      timestamp: new Date().toISOString()
    });
  } catch {
    return NextResponse.json(
      {
        status: 'degraded',
        service: 'damsx-health-technology',
        db: 'unreachable',
        latencyMs: Date.now() - started,
        timestamp: new Date().toISOString()
      },
      { status: 503 }
    );
  }
}
