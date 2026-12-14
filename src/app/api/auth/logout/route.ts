import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '../../../../db/client';
import {
  clearSessionCookie,
  revokeSessionToken,
  SESSION_COOKIE_NAME
} from '../../../../modules/auth/session';

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    if (token) {
      const db = await getDb();
      await revokeSessionToken(db, token);
    }
    const res = NextResponse.json({ ok: true });
    clearSessionCookie(res);
    return res;
  } catch (err: any) {
    const res = NextResponse.json({ ok: true, warning: err.message });
    clearSessionCookie(res);
    return res;
  }
}
