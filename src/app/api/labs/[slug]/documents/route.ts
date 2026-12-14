import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { withTenantContext } from '@/db/rls';
import { resolveTenantAccess } from '@/modules/tenancy/service';
import { getStorageProvider } from '@/modules/storage';
import { recordAuditLog } from '@/modules/audit/logger';
import { getClientIp } from '@/modules/security/rate-limit';

const ALLOWED_DOC_TYPES = new Set([
  'mlscn_licence',
  'cac_certificate',
  'director_practising_licence',
  'facility_insurance',
  'other'
]);

const ALLOWED_MIMES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

export async function GET(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:settings.read');
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, isPlatformAdmin } = access;

  const docs = await withTenantContext(
    db,
    isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
    async (scopedDb) => {
      const res = await scopedDb.query<{
        id: string;
        document_type: string;
        file_name: string;
        mime_type: string;
        size_bytes: number;
        review_status: string;
        review_notes: string | null;
        created_at: string;
      }>(
        `SELECT id, document_type, file_name, mime_type, size_bytes, review_status, review_notes, created_at
         FROM lab_onboarding_documents
         WHERE lab_id = $1
         ORDER BY created_at DESC`,
        [lab.id]
      );
      return res.rows;
    }
  );

  return NextResponse.json({
    documents: docs.map((d) => ({
      id: d.id,
      documentType: d.document_type,
      fileName: d.file_name,
      mimeType: d.mime_type,
      sizeBytes: d.size_bytes,
      reviewStatus: d.review_status,
      reviewNotes: d.review_notes,
      createdAt: d.created_at
    }))
  });
}

export async function POST(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:settings.manage');
  if (access.errorResponse) return access.errorResponse;

  try {
    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    const documentType = String(formData.get('documentType') || 'mlscn_licence');

    if (!ALLOWED_DOC_TYPES.has(documentType)) {
      return NextResponse.json({ error: 'Invalid compliance document type' }, { status: 400 });
    }
    if (!file) {
      return NextResponse.json({ error: 'File upload is required' }, { status: 400 });
    }
    if (!ALLOWED_MIMES.has(file.type)) {
      return NextResponse.json({ error: 'Unsupported file format. Upload PDF, PNG, JPG, or WEBP.' }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: 'File exceeds 5 MB maximum upload limit.' }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const safeFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'document';
    const storageKey = `kyc/${access.lab.id}/${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${safeFileName}`;

    const storage = getStorageProvider();
    await storage.putObject({ key: storageKey, buffer, mimeType: file.type });

    const { db, lab, user, isPlatformAdmin } = access;

    const inserted = await withTenantContext(
      db,
      isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
      async (scopedDb) => {
        const res = await scopedDb.query<{ id: string; created_at: string }>(
          `INSERT INTO lab_onboarding_documents (lab_id, uploaded_by, document_type, file_name, mime_type, size_bytes, storage_key)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING id, created_at`,
          [lab.id, user.id, documentType, safeFileName, file.type, buffer.byteLength, storageKey]
        );
        return res.rows[0];
      }
    );

    await recordAuditLog(db, {
      labId: lab.id,
      actorId: user.id,
      actorRole: access.membership?.subRole || user.role,
      action: 'KYC_DOCUMENT_UPLOADED',
      entityType: 'lab_onboarding_document',
      entityId: inserted.id,
      description: `Uploaded ${documentType} (${safeFileName}, ${buffer.byteLength} bytes)`,
      ipAddress: getClientIp(req)
    });

    return NextResponse.json(
      {
        document: {
          id: inserted.id,
          documentType,
          fileName: safeFileName,
          mimeType: file.type,
          sizeBytes: buffer.byteLength,
          reviewStatus: 'pending',
          createdAt: inserted.created_at
        }
      },
      { status: 201 }
    );
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Document upload failed' }, { status: 500 });
  }
}
