import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db/client';
import { withTenantContext } from '@/db/rls';
import { requireAuth } from '@/modules/auth/session';
import { getStorageProvider } from '@/modules/storage';

export async function GET(
  req: NextRequest,
  context: { params: { labId: string; docId: string } }
) {
  const auth = await requireAuth(req, ['platform_admin']);
  if (auth.errorResponse || !auth.user) return auth.errorResponse!;

  const db = await getDb();

  const doc = await withTenantContext(db, { isPlatformAdmin: true }, async (adminDb) => {
    const res = await adminDb.query<{ file_name: string; mime_type: string; storage_key: string }>(
      `SELECT file_name, mime_type, storage_key
       FROM lab_onboarding_documents
       WHERE id = $1 AND lab_id = $2
       LIMIT 1`,
      [context.params.docId, context.params.labId]
    );
    return res.rows[0];
  });

  if (!doc) {
    return NextResponse.json({ error: 'Document not found' }, { status: 404 });
  }

  const data = await getStorageProvider().getObject(doc.storage_key);
  if (!data) {
    return NextResponse.json({ error: 'Stored file unavailable' }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(data), {
    status: 200,
    headers: {
      'Content-Type': doc.mime_type || 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${doc.file_name}"`,
      'X-Content-Type-Options': 'nosniff'
    }
  });
}
