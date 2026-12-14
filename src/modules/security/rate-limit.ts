import { NextRequest } from 'next/server';
import { DBClient } from '../../db/client';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return req.headers.get('x-real-ip') || '127.0.0.1';
}

export async function checkRateLimit(
  db: DBClient,
  bucketKey: string,
  limit: number,
  windowSeconds: number
): Promise<RateLimitResult> {
  const now = new Date();
  const nextReset = new Date(now.getTime() + windowSeconds * 1000);

  const existingRes = await db.query<{ request_count: number; reset_at: string | Date }>(
    'SELECT request_count, reset_at FROM rate_limit_buckets WHERE bucket_key = $1',
    [bucketKey]
  );

  const row = existingRes.rows[0];
  if (!row || new Date(row.reset_at).getTime() <= now.getTime()) {
    await db.query(
      `INSERT INTO rate_limit_buckets (bucket_key, request_count, reset_at)
       VALUES ($1, 1, $2)
       ON CONFLICT (bucket_key) DO UPDATE SET request_count = 1, reset_at = EXCLUDED.reset_at`,
      [bucketKey, nextReset.toISOString()]
    );
    return {
      allowed: true,
      remaining: Math.max(0, limit - 1),
      retryAfterSeconds: windowSeconds
    };
  }

  if (row.request_count >= limit) {
    const retryAfter = Math.max(1, Math.ceil((new Date(row.reset_at).getTime() - now.getTime()) / 1000));
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: retryAfter
    };
  }

  await db.query(
    'UPDATE rate_limit_buckets SET request_count = request_count + 1 WHERE bucket_key = $1',
    [bucketKey]
  );

  return {
    allowed: true,
    remaining: Math.max(0, limit - (row.request_count + 1)),
    retryAfterSeconds: Math.max(1, Math.ceil((new Date(row.reset_at).getTime() - now.getTime()) / 1000))
  };
}
