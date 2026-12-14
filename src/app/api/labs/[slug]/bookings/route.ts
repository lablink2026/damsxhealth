import { NextRequest, NextResponse } from 'next/server';
import { withTenantContext } from '@/db/rls';
import { resolveTenantAccess } from '@/modules/tenancy/service';

export async function GET(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  const access = await resolveTenantAccess(req, context.params.slug, 'lab:bookings.read');
  if (access.errorResponse) return access.errorResponse;

  const { db, lab, isPlatformAdmin } = access;
  const { searchParams } = new URL(req.url);
  const statusFilter = searchParams.get('status')?.trim();
  const departmentId = searchParams.get('departmentId')?.trim();
  const collectionType = searchParams.get('collectionType')?.trim();
  const paymentStatus = searchParams.get('paymentStatus')?.trim();
  const q = searchParams.get('q')?.trim();

  try {
    const result = await withTenantContext(
      db,
      isPlatformAdmin ? { isPlatformAdmin: true } : { labId: lab.id },
      async (scopedDb) => {
        const filters: string[] = ['b.lab_id = $1'];
        const params: any[] = [lab.id];

        if (statusFilter && statusFilter !== 'ALL') {
          params.push(statusFilter);
          filters.push(`b.status = $${params.length}`);
        }
        if (departmentId && departmentId !== 'ALL') {
          params.push(departmentId);
          filters.push(`b.assigned_department_id = $${params.length}`);
        }
        if (collectionType && collectionType !== 'ALL') {
          params.push(collectionType);
          filters.push(`b.collection_type = $${params.length}`);
        }
        if (paymentStatus && paymentStatus !== 'ALL') {
          params.push(paymentStatus);
          filters.push(`COALESCE(b.payment_status, 'unpaid') = $${params.length}`);
        }
        if (q) {
          params.push(`%${q}%`);
          filters.push(`(b.reference ILIKE $${params.length} OR u.full_name ILIKE $${params.length} OR COALESCE(u.phone, '') ILIKE $${params.length})`);
        }

        const bookingsRes = await scopedDb.query<{
          id: string;
          reference: string;
          status: string;
          collection_type: string;
          scheduled_date: string;
          scheduled_slot: string;
          collection_address: string | null;
          collection_lga: string | null;
          payment_status: string;
          payment_method: string;
          subtotal_kobo: number;
          home_collection_fee_kobo: number;
          total_kobo: number;
          notes: string | null;
          rejection_reason: string | null;
          accepted_at: string | null;
          assigned_department_id: string | null;
          department_name: string | null;
          department_code: string | null;
          patient_name: string;
          patient_phone: string | null;
          patient_email: string | null;
          patient_sex: string;
          phlebotomist_id: string | null;
          phlebotomist_name: string | null;
          visit_status: string | null;
          created_at: string;
        }>(
          `SELECT
             b.id, b.reference, b.status, b.collection_type,
             b.scheduled_date::text AS scheduled_date, b.scheduled_slot,
             b.collection_address, b.collection_lga,
             COALESCE(b.payment_status, 'unpaid') AS payment_status,
             COALESCE(b.payment_method, 'paystack') AS payment_method,
             b.subtotal_kobo, b.home_collection_fee_kobo, b.total_kobo,
             b.notes, b.rejection_reason, b.accepted_at,
             b.assigned_department_id, d.name AS department_name, d.code AS department_code,
             u.full_name AS patient_name, u.phone AS patient_phone, u.email AS patient_email, pt.sex AS patient_sex,
             cv.phlebotomist_id, ph.full_name AS phlebotomist_name, cv.status AS visit_status,
             b.created_at
           FROM bookings b
           JOIN patients pt ON pt.id = b.patient_id
           JOIN users u ON u.id = pt.user_id
           LEFT JOIN departments d ON d.id = b.assigned_department_id
           LEFT JOIN collection_visits cv ON cv.booking_id = b.id
           LEFT JOIN users ph ON ph.id = cv.phlebotomist_id
           WHERE ${filters.join(' AND ')}
           ORDER BY b.created_at DESC
           LIMIT 100`,
          params
        );

        const bookingIds = bookingsRes.rows.map((b) => b.id);
        const itemsByBooking = new Map<string, Array<{ code: string; name: string; sampleType: string; priceKobo: number; departmentId: string | null }>>();
        const samplesByBooking = new Map<string, Array<{ id: string; barcode: string; sampleType: string; currentStage: string; collectedAt: string | null }>>();

        if (bookingIds.length > 0) {
          const itemsRes = await scopedDb.query<{
            booking_id: string;
            code: string;
            name: string;
            sample_type: string;
            price_kobo: number;
            department_id: string | null;
          }>(
            `SELECT bi.booking_id, t.code, t.name, t.sample_type, bi.price_kobo, t.department_id
             FROM booking_items bi
             JOIN tests t ON t.id = bi.test_id
             WHERE bi.booking_id = ANY($1::uuid[])`,
            [bookingIds]
          );

          for (const row of itemsRes.rows) {
            const arr = itemsByBooking.get(row.booking_id) || [];
            arr.push({
              code: row.code,
              name: row.name,
              sampleType: row.sample_type,
              priceKobo: row.price_kobo,
              departmentId: row.department_id
            });
            itemsByBooking.set(row.booking_id, arr);
          }

          const samplesRes = await scopedDb.query<{
            id: string;
            booking_id: string;
            sample_barcode: string;
            sample_type: string;
            current_stage: string;
            collected_at: string | null;
          }>(
            `SELECT id, booking_id, sample_barcode, sample_type, current_stage, collected_at
             FROM samples
             WHERE booking_id = ANY($1::uuid[])
             ORDER BY created_at DESC`,
            [bookingIds]
          );

          for (const s of samplesRes.rows) {
            const arr = samplesByBooking.get(s.booking_id) || [];
            arr.push({
              id: s.id,
              barcode: s.sample_barcode,
              sampleType: s.sample_type,
              currentStage: s.current_stage,
              collectedAt: s.collected_at
            });
            samplesByBooking.set(s.booking_id, arr);
          }
        }

        const deptsRes = await scopedDb.query<{ id: string; code: string; name: string }>(
          `SELECT id, code, name FROM departments WHERE lab_id = $1 AND is_active = true ORDER BY name ASC`,
          [lab.id]
        );

        const collectorsRes = await scopedDb.query<{ user_id: string; full_name: string; sub_role: string }>(
          `SELECT u.id AS user_id, u.full_name, m.sub_role
           FROM memberships m
           JOIN users u ON u.id = m.user_id
           WHERE m.lab_id = $1 AND m.is_active = true AND m.sub_role IN ('phlebotomist', 'scientist', 'lab_manager', 'lab_owner')
           ORDER BY m.sub_role = 'phlebotomist' DESC, u.full_name ASC`,
          [lab.id]
        );

        return {
          bookings: bookingsRes.rows.map((b) => ({
            id: b.id,
            reference: b.reference,
            status: b.status,
            collectionType: b.collection_type,
            scheduledDate: b.scheduled_date,
            scheduledSlot: b.scheduled_slot,
            collectionAddress: b.collection_address,
            collectionLga: b.collection_lga,
            paymentStatus: b.payment_status,
            paymentMethod: b.payment_method,
            subtotalKobo: b.subtotal_kobo,
            homeCollectionFeeKobo: b.home_collection_fee_kobo,
            totalKobo: b.total_kobo,
            outstandingKobo: b.status === 'cancelled' || b.payment_status === 'paid' || b.payment_status === 'refunded' ? 0 : b.total_kobo,
            notes: b.notes,
            rejectionReason: b.rejection_reason,
            acceptedAt: b.accepted_at,
            assignedDepartmentId: b.assigned_department_id,
            departmentName: b.department_name,
            departmentCode: b.department_code,
            patient: {
              fullName: b.patient_name,
              phone: b.patient_phone,
              email: b.patient_email,
              sex: b.patient_sex
            },
            phlebotomistId: b.phlebotomist_id,
            phlebotomistName: b.phlebotomist_name,
            visitStatus: b.visit_status,
            items: itemsByBooking.get(b.id) || [],
            samples: samplesByBooking.get(b.id) || [],
            createdAt: b.created_at
          })),
          departments: deptsRes.rows,
          collectors: collectorsRes.rows.map((c) => ({
            userId: c.user_id,
            fullName: c.full_name,
            subRole: c.sub_role
          }))
        };
      }
    );

    return NextResponse.json(result);
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to load bookings' }, { status: 500 });
  }
}
