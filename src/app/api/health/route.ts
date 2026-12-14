import { NextResponse } from 'next/server';
import { getDb } from '@/db/client';

export const dynamic = 'force-dynamic';

export async function GET() {
  const started = Date.now();
  try {
    const db = await getDb();
    await db.query('SELECT 1');
    return NextResponse.json({
      status: 'ok',
      service: 'damsx-health-technology',
      db: 'connected',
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
