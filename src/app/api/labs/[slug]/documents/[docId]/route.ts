import { NextRequest, NextResponse } from 'next/server';
import { withTenantContext } from '@/db/rls';
import { resolveTenantAccess } from '@/modules/tenancy/service';
import { getStorageProvider } from '@/modules/storage';

export async function GET(
  req: NextRequest,
  context: { params: { slug: string; docId: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:settings.read');
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, isPlatformAdmin } = access;

  const doc = await withTenantContext(
    db,
    isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
    async (scopedDb) => {
      const res = await scopedDb.query<{
        file_name: string;
        mime_type: string;
        storage_key: string;
      }>(
        `SELECT file_name, mime_type, storage_key
         FROM lab_onboarding_documents
         WHERE id = $1 AND lab_id = $2
         LIMIT 1`,
        [context.params.docId, lab.id]
      );
      return res.rows[0];
    }
  );

  if (!doc) {
    return NextResponse.json({ error: 'Document not found' }, { status: 404 });
  }

  const storage = getStorageProvider();
  const data = await storage.getObject(doc.storage_key);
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
