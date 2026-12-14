import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import crypto from 'crypto';
import { getDb } from '../../../db/client';
import { ensureDemoBootstrapped } from '../../../db/bootstrap';
import { withTenantContext } from '../../../db/rls';
import { requireAuth } from '../../../modules/auth/session';
import { getPaymentProviderForCountry } from '../../../modules/payments';
import { getNotificationProvider } from '../../../modules/notifications';
import { computeTaxBreakdown, formatMinorCurrency, getMarketConfigByCountry } from '../../../modules/i18n/config';
import { recordAuditLog } from '../../../modules/audit/logger';
import { getClientIp } from '../../../modules/security/rate-limit';

const CreateBookingSchema = z.object({
  labSlug: z.string().trim().min(1, 'Laboratory selection is required'),
  testCodes: z.array(z.string().trim().min(1)).min(1, 'Select at least one diagnostic test'),
  collectionType: z.enum(['walk_in', 'home_collection']),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid date (YYYY-MM-DD) is required'),
  scheduledSlot: z.string().trim().min(3).max(50),
  collectionAddress: z.string().trim().max(300).optional(),
  collectionLga: z.string().trim().max(100).optional(),
  paymentOption: z.enum(['paystack', 'pay_at_lab']),
  notes: z.string().trim().max(500).optional()
});

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req, ['patient', 'platform_admin']);
    if (auth.errorResponse || !auth.user) return auth.errorResponse!;

    const db = await getDb();
    await ensureDemoBootstrapped(db);

    if (!auth.user.patientId && auth.user.role === 'patient') {
      return NextResponse.json({ bookings: [] });
    }

    const bookingsRes = await withTenantContext(db, { isPlatformAdmin: true }, async (adminDb) => {
      return adminDb.query<{
        id: string;
        reference: string;
        lab_id: string;
        lab_name: string;
        lab_slug: string;
        lab_address: string;
        collection_type: string;
        status: string;
        payment_status: string;
        payment_method: string;
        scheduled_date: string;
        scheduled_slot: string;
        collection_address: string | null;
        home_collection_fee_kobo: number;
        subtotal_kobo: number;
        total_kobo: number;
        created_at: string;
      }>(
        `SELECT b.id, b.reference, b.lab_id, l.name AS lab_name, l.slug AS lab_slug, l.address AS lab_address,
                b.collection_type, b.status, COALESCE(b.payment_status, 'unpaid') AS payment_status,
                COALESCE(b.payment_method, 'paystack') AS payment_method,
                b.scheduled_date::text AS scheduled_date, b.scheduled_slot, b.collection_address,
                b.home_collection_fee_kobo, b.subtotal_kobo, b.total_kobo, b.created_at
         FROM bookings b
         JOIN labs l ON l.id = b.lab_id
         WHERE b.patient_id = $1
         ORDER BY b.created_at DESC`,
        [auth.user!.patientId]
      );
    });

    const bookingIds = bookingsRes.rows.map((b) => b.id);
    const itemsMap = new Map<string, Array<{ code: string; name: string; priceKobo: number }>>();

    if (bookingIds.length > 0) {
      const itemsRes = await withTenantContext(db, { isPlatformAdmin: true }, async (adminDb) => {
        return adminDb.query<{
          booking_id: string;
          code: string;
          name: string;
          price_kobo: number;
        }>(
          `SELECT bi.booking_id, t.code, t.name, bi.price_kobo
           FROM booking_items bi
           JOIN tests t ON t.id = bi.test_id
           WHERE bi.booking_id = ANY($1::uuid[])`,
          [bookingIds]
        );
      });

      for (const item of itemsRes.rows) {
        const arr = itemsMap.get(item.booking_id) || [];
        arr.push({ code: item.code, name: item.name, priceKobo: item.price_kobo });
        itemsMap.set(item.booking_id, arr);
      }
    }

    return NextResponse.json({
      bookings: bookingsRes.rows.map((b) => ({
        id: b.id,
        reference: b.reference,
        labName: b.lab_name,
        labSlug: b.lab_slug,
        labAddress: b.lab_address,
        collectionType: b.collection_type,
        status: b.status,
        paymentStatus: b.payment_status,
        paymentMethod: b.payment_method,
        scheduledDate: b.scheduled_date,
        scheduledSlot: b.scheduled_slot,
        collectionAddress: b.collection_address,
        homeCollectionFeeKobo: b.home_collection_fee_kobo,
        subtotalKobo: b.subtotal_kobo,
        totalKobo: b.total_kobo,
        items: itemsMap.get(b.id) || [],
        createdAt: b.created_at
      }))
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to load bookings' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth(req, ['patient', 'platform_admin']);
    if (auth.errorResponse || !auth.user) return auth.errorResponse!;

    if (!auth.user.patientId) {
      return NextResponse.json({ error: 'Patient profile is required to place bookings' }, { status: 400 });
    }

    const json = await req.json().catch(() => null);
    const parsed = CreateBookingSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid booking details' },
        { status: 400 }
      );
    }

    const data = parsed.data;
    if (data.collectionType === 'home_collection' && (!data.collectionAddress || data.collectionAddress.length < 5)) {
      return NextResponse.json(
        { error: 'Please provide a full collection street address for home phlebotomy visits' },
        { status: 400 }
      );
    }

    const db = await getDb();
    await ensureDemoBootstrapped(db);

    const labRes = await db.query<{
      id: string;
      name: string;
      slug: string;
      verification_status: string;
      home_collection_enabled: boolean;
      home_collection_fee_kobo: number;
      country_code: string;
      currency_code: string;
      locale: string;
      tax_rate_bps: number;
    }>(
      `SELECT id, name, slug, verification_status, home_collection_enabled, home_collection_fee_kobo,
              COALESCE(country_code, 'NG') AS country_code,
              COALESCE(currency_code, 'NGN') AS currency_code,
              COALESCE(locale, 'en-NG') AS locale,
              COALESCE(tax_rate_bps, 0) AS tax_rate_bps
       FROM labs
       WHERE slug = $1
       LIMIT 1`,
      [data.labSlug]
    );

    const lab = labRes.rows[0];
    if (!lab || lab.verification_status !== 'verified') {
      return NextResponse.json({ error: 'Selected laboratory is not available or not verified' }, { status: 404 });
    }

    if (data.collectionType === 'home_collection' && !lab.home_collection_enabled) {
      return NextResponse.json(
        { error: 'Selected laboratory currently supports walk-in visits only' },
        { status: 400 }
      );
    }

    const marketConfig = await getMarketConfigByCountry(db, lab.country_code);
    const activeTaxRateBps = lab.tax_rate_bps > 0 ? lab.tax_rate_bps : marketConfig.taxConfig.rateBps;
    const taxMedicalExempt = lab.tax_rate_bps > 0 ? false : marketConfig.taxConfig.medicalExempt;

    // Fetch authoritative test prices from PostgreSQL under tenant RLS context
    const uniqueCodes = Array.from(new Set(data.testCodes.map((c) => c.toUpperCase())));
    const createdBooking = await withTenantContext(db, { labId: lab.id }, async (scopedDb) => {
      const testsRes = await scopedDb.query<{
        id: string;
        code: string;
        name: string;
        price_kobo: number;
      }>(
        `SELECT id, code, name, price_kobo
         FROM tests
         WHERE lab_id = $1 AND code = ANY($2::text[]) AND is_active = true`,
        [lab.id, uniqueCodes]
      );

      if (testsRes.rows.length !== uniqueCodes.length) {
        throw new Error('One or more selected tests are unavailable at this laboratory.');
      }

      const testsSubtotalKobo = testsRes.rows.reduce((sum, t) => sum + Number(t.price_kobo), 0);
      const homeFeeKobo = data.collectionType === 'home_collection' ? Number(lab.home_collection_fee_kobo || 0) : 0;
      const preTaxSubtotal = testsSubtotalKobo + homeFeeKobo;
      const taxCalc = computeTaxBreakdown(preTaxSubtotal, {
        rateBps: activeTaxRateBps,
        medicalExempt: taxMedicalExempt,
        taxInclusive: marketConfig.taxConfig.taxInclusive
      });
      const totalKobo = taxCalc.totalMinor;
      const taxKobo = taxCalc.taxMinor;

      const reference =
        'LL-' +
        new Date().toISOString().slice(0, 7).replace('-', '') +
        '-' +
        crypto.randomBytes(3).toString('hex').toUpperCase();

      const bookingRes = await scopedDb.query<{ id: string }>(
        `INSERT INTO bookings (
           lab_id, reference, patient_id, collection_type, status,
           payment_status, payment_method, scheduled_date, scheduled_slot,
           collection_address, collection_lga, home_collection_fee_kobo,
           subtotal_kobo, tax_kobo, total_kobo, currency_code, notes
         )
         VALUES ($1, $2, $3, $4, 'booked', 'unpaid', $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
         RETURNING id`,
        [
          lab.id,
          reference,
          auth.user!.patientId,
          data.collectionType,
          data.paymentOption,
          data.scheduledDate,
          data.scheduledSlot,
          data.collectionAddress || null,
          data.collectionLga || null,
          homeFeeKobo,
          taxCalc.subtotalMinor,
          taxKobo,
          totalKobo,
          lab.currency_code,
          data.notes || null
        ]
      );

      const bookingId = bookingRes.rows[0].id;

      for (const test of testsRes.rows) {
        await scopedDb.query(
          `INSERT INTO booking_items (lab_id, booking_id, test_id, price_kobo)
           VALUES ($1, $2, $3, $4)`,
          [lab.id, bookingId, test.id, test.price_kobo]
        );
      }

      if (data.collectionType === 'home_collection') {
        await scopedDb.query(
          `INSERT INTO collection_visits (lab_id, booking_id, status, scheduled_at, notes)
           VALUES ($1, $2, 'pending', $3, $4)`,
          [lab.id, bookingId, `${data.scheduledDate}T09:00:00Z`, data.collectionAddress || null]
        );
      }

      const paymentProvider = getPaymentProviderForCountry(lab.country_code, marketConfig.paymentProviders[0]);
      const paymentRef = `${paymentProvider.name === 'stripe' ? 'STR' : 'PSK'}-${reference}`;
      await scopedDb.query(
        `INSERT INTO payments (lab_id, booking_id, patient_id, provider, transaction_reference, amount_kobo, currency, status, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', $5)`,
        [
          lab.id,
          bookingId,
          auth.user!.patientId,
          data.paymentOption === 'paystack' ? paymentProvider.name : 'cash_pos',
          paymentRef,
          totalKobo,
          lab.currency_code
        ]
      );

      return {
        bookingId,
        reference,
        paymentRef,
        subtotalKobo: taxCalc.subtotalMinor,
        taxKobo,
        homeFeeKobo,
        totalKobo,
        currencyCode: lab.currency_code,
        tests: testsRes.rows
      };
    });

    let authorizationUrl: string | null = null;
    if (data.paymentOption === 'paystack') {
      const paymentProvider = getPaymentProviderForCountry(lab.country_code, marketConfig.paymentProviders[0]);
      const origin = req.nextUrl.origin;
      const initResult = await paymentProvider.initializePayment({
        bookingId: createdBooking.bookingId,
        reference: createdBooking.paymentRef,
        amountKobo: createdBooking.totalKobo,
        currency: lab.currency_code,
        countryCode: lab.country_code,
        email: auth.user.email || `patient-${auth.user.id.slice(0, 8)}@damsxhealth.com`,
        callbackUrl: `${origin}/book?payment_ref=${encodeURIComponent(createdBooking.paymentRef)}`,
        metadata: {
          bookingId: createdBooking.bookingId,
          bookingReference: createdBooking.reference,
          labId: lab.id
        }
      });
      authorizationUrl = initResult.authorizationUrl;
    } else {
      // Pay at reception -> send booking reservation notification
      const amtStr = formatMinorCurrency(createdBooking.totalKobo, lab.currency_code, lab.locale);
      const msg = `Appointment ${createdBooking.reference} reserved at ${lab.name} for ${data.scheduledDate} (${data.scheduledSlot}). Amount due at reception: ${amtStr}.`;
      await db.query(
        `INSERT INTO notifications (user_id, lab_id, event, title, message, channel, status)
         VALUES ($1, $2, 'booking_confirmed', 'Appointment Reserved', $3, 'in_app', 'sent')`,
        [auth.user.id, lab.id, msg]
      );
      await getNotificationProvider().send({
        recipient: {
          userId: auth.user.id,
          name: auth.user.fullName,
          email: auth.user.email,
          phone: auth.user.phone
        },
        event: 'booking_confirmed',
        title: 'Appointment Reserved',
        message: msg,
        channels: ['sms']
      });
    }

    await recordAuditLog(db, {
      labId: lab.id,
      actorId: auth.user.id,
      actorRole: auth.user.role,
      action: 'BOOKING_CREATED',
      entityType: 'booking',
      entityId: createdBooking.bookingId,
      description: `Booking ${createdBooking.reference} created (${data.collectionType}, ${formatMinorCurrency(
        createdBooking.totalKobo,
        lab.currency_code,
        lab.locale
      )})`,
      ipAddress: getClientIp(req)
    });

    return NextResponse.json(
      {
        booking: {
          id: createdBooking.bookingId,
          reference: createdBooking.reference,
          labName: lab.name,
          labSlug: lab.slug,
          collectionType: data.collectionType,
          scheduledDate: data.scheduledDate,
          scheduledSlot: data.scheduledSlot,
          subtotalKobo: createdBooking.subtotalKobo,
          taxKobo: createdBooking.taxKobo,
          homeFeeKobo: createdBooking.homeFeeKobo,
          totalKobo: createdBooking.totalKobo,
          currencyCode: createdBooking.currencyCode,
          paymentOption: data.paymentOption,
          paymentReference: createdBooking.paymentRef,
          tests: createdBooking.tests
        },
        authorizationUrl
      },
      { status: 201 }
    );
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unable to create booking' }, { status: 400 });
  }
}
