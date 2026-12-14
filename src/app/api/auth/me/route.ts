import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser } from '../../../../modules/auth/session';

export async function GET(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json({ user: null }, { status: 401 });
    }
    return NextResponse.json({ user });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to verify session' }, { status: 500 });
  }
}
