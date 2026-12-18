import { DBClient, getDb } from './client';
import { STARTER_CATALOG_40_TESTS } from '../modules/catalog/starter-catalog';
import { hashPassword } from '../modules/auth/service';
import {
  computeDocumentHash,
  ensureSigningKeyRegistered,
  signDocumentHash
} from '../modules/results/crypto';

type GlobalSeedState = {
  __lablinksBootstrapDone?: boolean;
  __lablinksBootstrapPromise?: Promise<void>;
};

const globalSeedState = globalThis as unknown as GlobalSeedState;

export async function runSeed(customDb?: DBClient) {
  const db = customDb || await getDb();
  console.log('Seeding Lablink database with authentic Nigerian data...');

  const defaultPasswordHash = hashPassword('Lablink2026!');
  await ensureSigningKeyRegistered(db);

  // 1. Seed Platform Admin
  await db.query(
    `INSERT INTO users (id, email, phone, full_name, password_hash, role)
     VALUES ($1, $2, $3, $4, $5, 'platform_admin')
     ON CONFLICT (email) DO NOTHING`,
    ['00000000-0000-0000-0000-000000000001', 'admin@lablink.ng', '+2348010000001', 'Chinedu Okeke', defaultPasswordHash]
  );

  // 2. Seed Labs (marked as illustrative seed demo records)
  const labsData = [
    {
      id: '11111111-1111-1111-1111-111111111111',
      name: 'Synlab Diagnostics VI',
      slug: 'synlab-vi',
      mlscn: 'MLSCN/LAB/2019/0421',
      cac: 'RC-1049281',
      status: 'verified',
      address: 'Plot 10, Adeola Odeku Street, Victoria Island',
      state: 'Lagos',
      lga: 'Eti-Osa',
      phone: '+23412345001',
      email: 'contact@synlabvi.ng',
      primary: '#8E5FA1',
      secondary: '#512C7A',
      homeEnabled: true,
      homeFee: 400000,
      turnaround: '2-4 hours',
      highlights: 'Accredited Chemistry & Phlebotomy Hub'
    },
    {
      id: '22222222-2222-2222-2222-222222222222',
      name: 'Medex Diagnostic Centre Yaba',
      slug: 'medex-yaba',
      mlscn: 'MLSCN/LAB/2021/0892',
      cac: 'RC-1482910',
      status: 'verified',
      address: '34 Herbert Macaulay Way, Alagomeji, Yaba',
      state: 'Lagos',
      lga: 'Lagos Mainland',
      phone: '+23412345002',
      email: 'hello@medexyaba.ng',
      primary: '#2563EB',
      secondary: '#1E3A8A',
      homeEnabled: true,
      homeFee: 300000,
      turnaround: '2-3 hours',
      highlights: 'Fast Turnaround Hematology & Serology'
    },
    {
      id: '33333333-3333-3333-3333-333333333333',
      name: 'CarePoint Medical Diagnostics Ikeja',
      slug: 'carepoint-ikeja',
      mlscn: 'MLSCN/LAB/2020/0654',
      cac: 'RC-1294812',
      status: 'verified',
      address: '12 Allen Avenue, Ikeja',
      state: 'Lagos',
      lga: 'Ikeja',
      phone: '+23412345003',
      email: 'info@carepointikeja.ng',
      primary: '#D97706',
      secondary: '#78350F',
      homeEnabled: true,
      homeFee: 350000,
      turnaround: '3-5 hours',
      highlights: '24/7 Processing & Home Phlebotomy Dispatch'
    },
    {
      id: '44444444-4444-4444-4444-444444444444',
      name: 'Federal Capital Diagnostics Garki',
      slug: 'fcd-garki',
      mlscn: 'MLSCN/LAB/2018/0312',
      cac: 'RC-983719',
      status: 'verified',
      address: 'Area 11, Off Tafawa Balewa Way, Garki',
      state: 'Abuja (FCT)',
      lga: 'Abuja Municipal',
      phone: '+23490987001',
      email: 'desk@fcdgarki.ng',
      primary: '#059669',
      secondary: '#064E3B',
      homeEnabled: true,
      homeFee: 500000,
      turnaround: '2-4 hours',
      highlights: 'Executive Wellness & Federal Capital Hub'
    },
    {
      id: '55555555-5555-5555-5555-555555555555',
      name: 'Apex Clinical Care Surulere',
      slug: 'apex-surulere',
      mlscn: 'MLSCN/LAB/2026/PENDING',
      cac: 'RC-1928374',
      status: 'pending',
      address: '56 Bode Thomas Street, Surulere',
      state: 'Lagos',
      lga: 'Surulere',
      phone: '+23412345005',
      email: 'support@apexsurulere.ng',
      primary: '#7C3AED',
      secondary: '#4C1D95',
      homeEnabled: false,
      homeFee: 0,
      turnaround: '4-6 hours',
      highlights: 'Routine Diagnostics & Walk-in Reception'
    }
  ];

  for (const lab of labsData) {
    await db.query(
      `INSERT INTO labs (
         id, name, slug, mlscn_number, cac_number, verification_status,
         address, state, lga, phone, email, brand_primary_color, brand_secondary_color,
         home_collection_enabled, home_collection_fee_kobo, turnaround_summary, highlights, is_seed_demo
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,true)
       ON CONFLICT (slug) DO UPDATE SET
         turnaround_summary = EXCLUDED.turnaround_summary,
         highlights = EXCLUDED.highlights,
         is_seed_demo = true`,
      [
        lab.id, lab.name, lab.slug, lab.mlscn, lab.cac, lab.status,
        lab.address, lab.state, lab.lga, lab.phone, lab.email, lab.primary, lab.secondary,
        lab.homeEnabled, lab.homeFee, lab.turnaround, lab.highlights
      ]
    );
  }

  const lab1Id = labsData[0].id;
  const lab2Id = labsData[1].id;
  const lab3Id = labsData[2].id;
  const lab4Id = labsData[3].id;

  // 3. Seed Lab Staff for Lab 1 (Synlab VI)
  const staff1 = '10000000-0000-0000-0000-000000000001';
  const staff2 = '10000000-0000-0000-0000-000000000002';
  const staff3 = '10000000-0000-0000-0000-000000000003';
  const staff4 = '10000000-0000-0000-0000-000000000004';

  const staffUsers = [
    { id: staff1, email: 'admin@synlabvi.ng', phone: '+2348020000001', name: 'Dr. Folake Adeleke', role: 'lab_admin', subRole: 'lab_owner', lic: 'MLSCN/FMLS/2010/0192', canVal: false, canRel: false },
    { id: staff2, email: 'scientist@synlabvi.ng', phone: '+2348020000002', name: 'Emeka Nwosu, MLS', role: 'lab_staff', subRole: 'scientist', lic: 'MLSCN/MLS/2017/1293', canVal: false, canRel: false },
    { id: staff3, email: 'approver@synlabvi.ng', phone: '+2348020000003', name: 'Dr. Babatunde Balogun, FMLSCN', role: 'lab_staff', subRole: 'approver', lic: 'MLSCN/FMLS/2012/0481', canVal: true, canRel: true },
    { id: staff4, email: 'collector@synlabvi.ng', phone: '+2348020000004', name: 'Blessing Ibrahim', role: 'lab_staff', subRole: 'phlebotomist', lic: null, canVal: false, canRel: false }
  ];

  for (const s of staffUsers) {
    await db.query(
      `INSERT INTO users (id, email, phone, full_name, password_hash, role)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (email) DO NOTHING`,
      [s.id, s.email, s.phone, s.name, defaultPasswordHash, s.role]
    );
    await db.query(
      `INSERT INTO memberships (user_id, lab_id, sub_role, license_number, can_validate_results, can_release_results)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (user_id, lab_id) DO UPDATE SET
         sub_role = EXCLUDED.sub_role,
         can_validate_results = EXCLUDED.can_validate_results,
         can_release_results = EXCLUDED.can_release_results`,
      [s.id, lab1Id, s.subRole, s.lic, s.canVal, s.canRel]
    );
  }

  // 4. Seed Patients
  const patient1User = '20000000-0000-0000-0000-000000000001';
  const patient2User = '20000000-0000-0000-0000-000000000002';
  const patient1Id = '30000000-0000-0000-0000-000000000001';
  const patient2Id = '30000000-0000-0000-0000-000000000002';

  await db.query(
    `INSERT INTO users (id, email, phone, full_name, password_hash, role)
     VALUES ($1, $2, $3, $4, $5, 'patient'),
            ($6, $7, $8, $9, $5, 'patient')
     ON CONFLICT (email) DO NOTHING`,
    [
      patient1User, 'olumide.adeyemi@example.com', '+2348030000001', 'Olumide Adeyemi', defaultPasswordHash,
      patient2User, 'amaka.eze@example.com', '+2348030000002', 'Amaka Eze'
    ]
  );

  await db.query(
    `INSERT INTO patients (id, user_id, date_of_birth, sex, blood_group, genotype, address, state, lga)
     VALUES ($1, $2, '1984-06-15', 'male', 'O+', 'AA', '14 Admiralty Way, Lekki Phase 1', 'Lagos', 'Eti-Osa'),
            ($3, $4, '1992-11-20', 'female', 'A+', 'AS', '8 Montgomery Road, Yaba', 'Lagos', 'Lagos Mainland')
     ON CONFLICT (user_id) DO NOTHING`,
    [patient1Id, patient1User, patient2Id, patient2User]
  );

  await db.query(
    `INSERT INTO dependents (id, primary_patient_id, full_name, relationship, date_of_birth, sex, blood_group, genotype)
     VALUES ($1, $2, 'Ayomide Adeyemi', 'child', '2016-04-12', 'male', 'O+', 'AA')
     ON CONFLICT (id) DO NOTHING`,
    ['35000000-0000-0000-0000-000000000001', patient1Id]
  );

  // 5. Seed Departments & Test Catalog across all 4 active labs
  const defaultDepartments = [
    { code: 'CHEM', name: 'Clinical Chemistry', description: 'Enzymes, metabolic markers, electrolytes, liver and kidney panels.' },
    { code: 'HEMA', name: 'Hematology & Blood', description: 'Blood cell indices, hemoglobin genotype, blood grouping, and coagulation.' },
    { code: 'PARA', name: 'Parasitology', description: 'Giemsa malaria microscopy and tropical parasitology screening.' },
    { code: 'SERO', name: 'Microbiology & Serology', description: 'Culture assays, infectious serology, viral screening, and urinalysis.' },
    { code: 'ENDO', name: 'Endocrinology & Markers', description: 'Hormonal assays, fertility panels, vitamins, and tumor markers.' },
    { code: 'POC', name: 'Point of Care & Screening', description: 'Rapid screening assays and walk-in point-of-care diagnostics.' }
  ];

  const categoryToDeptCode = (cat: string): string => {
    const l = cat.toLowerCase();
    if (l.includes('chemistry') || l.includes('gastro')) return 'CHEM';
    if (l.includes('hematology')) return 'HEMA';
    if (l.includes('parasitology')) return 'PARA';
    if (l.includes('serology') || l.includes('microbiology')) return 'SERO';
    if (l.includes('endocrin') || l.includes('tumor') || l.includes('reproductive')) return 'ENDO';
    return 'POC';
  };

  for (const labId of [lab1Id, lab2Id, lab3Id, lab4Id]) {
    const deptIdsByCode = new Map<string, string>();
    for (const dept of defaultDepartments) {
      const dRes = await db.query<{ id: string }>(
        `INSERT INTO departments (lab_id, code, name, description, is_active)
         VALUES ($1, $2, $3, $4, true)
         ON CONFLICT (lab_id, code) DO UPDATE SET name = EXCLUDED.name
         RETURNING id`,
        [labId, dept.code, dept.name, dept.description]
      );
      if (dRes.rows[0]?.id) {
        deptIdsByCode.set(dept.code, dRes.rows[0].id);
      }
    }

    const priceMultiplier = labId === lab1Id ? 1.1 : labId === lab2Id ? 0.95 : 1.0;

    for (const test of STARTER_CATALOG_40_TESTS) {
      const price = Math.round(test.priceKobo * priceMultiplier);
      const deptId = deptIdsByCode.get(categoryToDeptCode(test.category)) ?? null;
      const testRes = await db.query(
        `INSERT INTO tests (lab_id, department_id, code, name, category, sample_type, price_kobo, turnaround_hours, preparation_notes, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true)
         ON CONFLICT (lab_id, code) DO UPDATE SET price_kobo = EXCLUDED.price_kobo, department_id = COALESCE(tests.department_id, EXCLUDED.department_id)
         RETURNING id`,
        [labId, deptId, test.code, test.name, test.category, test.sampleType, price, test.turnaroundHours, test.preparationNotes]
      );

      const testId = testRes.rows[0]?.id;
      if (testId && test.referenceRanges) {
        const existingRanges = await db.query(
          'SELECT COUNT(*)::int AS cnt FROM reference_ranges WHERE test_id = $1',
          [testId]
        );
        if ((existingRanges.rows[0]?.cnt ?? 0) === 0) {
          for (const r of test.referenceRanges) {
            await db.query(
              `INSERT INTO reference_ranges (lab_id, test_id, parameter_name, low_value, high_value, unit, sex, text_reference)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
              [labId, testId, r.parameterName, r.lowValue ?? null, r.highValue ?? null, r.unit ?? null, r.sex ?? 'all', r.textReference ?? null]
            );
          }
        }
      }
    }
  }

  // 6. Seed Historical Repeat FBS Results + Cryptographic Signatures + Verification Tokens
  const fbsRes = await db.query(`SELECT id FROM tests WHERE lab_id = $1 AND code = 'FBS'`, [lab1Id]);
  const fbsTestId = fbsRes.rows[0]?.id;

  if (fbsTestId) {
    const trendDates = [
      { date: '2026-05-10', glucose: 118, ref: 'LL-202605-FBS1', flag: 'abnormal', tok: 'verify-tok-hist-fbs-1', status: 'valid' },
      { date: '2026-08-15', glucose: 104, ref: 'LL-202608-FBS2', flag: 'abnormal', tok: 'verify-tok-hist-fbs-2', status: 'valid' },
      { date: '2026-10-20', glucose: 92, ref: 'LL-202610-FBS3', flag: 'normal', tok: 'verify-tok-hist-fbs-3', status: 'valid' }
    ];

    for (const item of trendDates) {
      const bookingRes = await db.query(
        `INSERT INTO bookings (lab_id, reference, patient_id, collection_type, status, payment_status, payment_method, scheduled_date, scheduled_slot, subtotal_kobo, total_kobo)
         VALUES ($1, $2, $3, 'walk_in', 'results_ready', 'paid', 'paystack', $4, '09:00 - 10:00 AM', 220000, 220000)
         ON CONFLICT (reference) DO NOTHING
         RETURNING id`,
        [lab1Id, item.ref, patient1Id, item.date]
      );
      const bId = bookingRes.rows[0]?.id;
      if (bId) {
        await db.query(
          `INSERT INTO booking_items (lab_id, booking_id, test_id, price_kobo)
           VALUES ($1, $2, $3, 220000)`,
          [lab1Id, bId, fbsTestId]
        );

        const signedIso = `${item.date}T14:30:00Z`;
        const payloadString = JSON.stringify({
          labId: lab1Id,
          bookingReference: item.ref,
          patientId: patient1Id,
          testCode: 'FBS',
          parameter: 'Fasting Glucose',
          value: item.glucose.toString(),
          unit: 'mg/dL',
          approverLicense: 'MLSCN/FMLS/2012/0481',
          signedAt: signedIso
        });
        const docHash = computeDocumentHash(payloadString);
        const sig = signDocumentHash(docHash);

        const resultRes = await db.query(
          `INSERT INTO results (lab_id, booking_id, patient_id, test_id, scientist_id, approver_id, approver_name, approver_license_number, status, version_number, pdf_sha256_hash, signed_at, released_at)
           VALUES ($1, $2, $3, $4, $5, $6, 'Dr. Babatunde Balogun, FMLSCN', 'MLSCN/FMLS/2012/0481', 'approved', 1, $7, $8, $8)
           RETURNING id`,
          [lab1Id, bId, patient1Id, fbsTestId, staff2, staff3, docHash, signedIso]
        );
        const rId = resultRes.rows[0]?.id;
        if (rId) {
          await db.query(
            `INSERT INTO result_values (lab_id, result_id, parameter_name, value, numeric_value, unit, flag, reference_range_text)
             VALUES ($1, $2, 'Fasting Glucose', $3, $4, 'mg/dL', $5, '70 - 99 mg/dL')`,
            [lab1Id, rId, item.glucose.toString(), item.glucose, item.flag]
          );
          await db.query(
            `INSERT INTO result_signatures (lab_id, result_id, key_id, algorithm, signature_hex, pdf_hash_hex, signed_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [lab1Id, rId, sig.keyId, sig.algorithm, sig.signatureHex, docHash, signedIso]
          );
          await db.query(
            `INSERT INTO verification_tokens (lab_id, result_id, token, status)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (token) DO NOTHING`,
            [lab1Id, rId, item.tok, item.status]
          );

          // Add one amended/superseded token for the latest result so verification lifecycle is testable
          if (item.tok === 'verify-tok-hist-fbs-3') {
            await db.query(
              `INSERT INTO verification_tokens (lab_id, result_id, token, status, superseded_by_token)
               VALUES ($1, $2, 'verify-tok-hist-fbs-superseded', 'superseded', 'verify-tok-hist-fbs-3')
               ON CONFLICT (token) DO NOTHING`,
              [lab1Id, rId]
            );
          }
        }
      }
    }

    // 7. Seed Active Upcoming Booking for Patient 1
    const activeBookingRes = await db.query(
      `INSERT INTO bookings (
         lab_id, reference, patient_id, collection_type, status, payment_status, payment_method,
         scheduled_date, scheduled_slot, collection_address, collection_lga,
         home_collection_fee_kobo, subtotal_kobo, total_kobo
       )
       VALUES ($1, 'LL-202612-B892', $2, 'home_collection', 'collector_assigned', 'paid', 'paystack',
         '2026-12-18', '08:00 - 09:00 AM', '14 Admiralty Way, Lekki Phase 1', 'Eti-Osa',
         400000, 220000, 620000)
       ON CONFLICT (reference) DO NOTHING
       RETURNING id`,
      [lab1Id, patient1Id]
    );
    const activeBookingId = activeBookingRes.rows[0]?.id;
    if (activeBookingId) {
      await db.query(
        `INSERT INTO booking_items (lab_id, booking_id, test_id, price_kobo)
         VALUES ($1, $2, $3, 220000)`,
        [lab1Id, activeBookingId, fbsTestId]
      );
      await db.query(
        `INSERT INTO payments (lab_id, booking_id, patient_id, provider, transaction_reference, amount_kobo, currency, status, idempotency_key)
         VALUES ($1, $2, $3, 'paystack', 'PSK-LL-202612-B892', 620000, 'NGN', 'successful', 'PSK-LL-202612-B892')
         ON CONFLICT (transaction_reference) DO NOTHING`,
        [lab1Id, activeBookingId, patient1Id]
      );
      await db.query(
        `INSERT INTO collection_visits (lab_id, booking_id, phlebotomist_id, status, scheduled_at)
         VALUES ($1, $2, $3, 'assigned', '2026-12-18T08:00:00Z')`,
        [lab1Id, activeBookingId, staff4]
      );
    }

    // 8. Seed Realistic Phase 4 Operational Bookings, Samples, Finance & Inventory for Synlab VI
    const fbcRes = await db.query(`SELECT id, price_kobo FROM tests WHERE lab_id = $1 AND code = 'FBC' LIMIT 1`, [lab1Id]);
    const lipidRes = await db.query(`SELECT id, price_kobo FROM tests WHERE lab_id = $1 AND code = 'LIPID' LIMIT 1`, [lab1Id]);
    const malRes = await db.query(`SELECT id, price_kobo FROM tests WHERE lab_id = $1 AND code = 'MAL-RDT' LIMIT 1`, [lab1Id]);

    const fbcTest = fbcRes.rows[0];
    const lipidTest = lipidRes.rows[0];
    const malTest = malRes.rows[0];

    const chemDeptRes = await db.query(`SELECT id FROM departments WHERE lab_id = $1 AND code = 'CHEM' LIMIT 1`, [lab1Id]);
    const hemaDeptRes = await db.query(`SELECT id FROM departments WHERE lab_id = $1 AND code = 'HEMA' LIMIT 1`, [lab1Id]);
    const paraDeptRes = await db.query(`SELECT id FROM departments WHERE lab_id = $1 AND code = 'PARA' LIMIT 1`, [lab1Id]);

    const chemDeptId = chemDeptRes.rows[0]?.id ?? null;
    const hemaDeptId = hemaDeptRes.rows[0]?.id ?? null;
    const paraDeptId = paraDeptRes.rows[0]?.id ?? null;

    // 8a. Pending incoming booking (pay at lab / unpaid)
    if (fbcTest) {
      const bPend = await db.query<{ id: string }>(
        `INSERT INTO bookings (
           lab_id, reference, patient_id, collection_type, status, payment_status, payment_method,
           scheduled_date, scheduled_slot, subtotal_kobo, total_kobo, assigned_department_id, notes
         )
         VALUES ($1, 'LL-202612-OP01', $2, 'walk_in', 'booked', 'unpaid', 'pay_at_lab',
           CURRENT_DATE, '10:00 - 11:00 AM', $3, $3, $4, 'Walk-in screening requested via marketplace')
         ON CONFLICT (reference) DO NOTHING
         RETURNING id`,
        [lab1Id, patient2Id, fbcTest.price_kobo, hemaDeptId]
      );
      if (bPend.rows[0]?.id) {
        const bid = bPend.rows[0].id;
        await db.query(
          `INSERT INTO booking_items (lab_id, booking_id, test_id, price_kobo) VALUES ($1, $2, $3, $4)`,
          [lab1Id, bid, fbcTest.id, fbcTest.price_kobo]
        );
        await db.query(
          `INSERT INTO payments (lab_id, booking_id, patient_id, provider, transaction_reference, amount_kobo, currency, status, idempotency_key)
           VALUES ($1, $2, $3, 'cash_pos', 'PSK-LL-202612-OP01', $4, 'NGN', 'pending', 'PSK-LL-202612-OP01')
           ON CONFLICT (transaction_reference) DO NOTHING`,
          [lab1Id, bid, patient2Id, fbcTest.price_kobo]
        );
      }
    }

    // 8b. Sample collected & awaiting processing
    if (malTest) {
      const bCol = await db.query<{ id: string }>(
        `INSERT INTO bookings (
           lab_id, reference, patient_id, collection_type, status, payment_status, payment_method,
           scheduled_date, scheduled_slot, subtotal_kobo, total_kobo, assigned_department_id, accepted_at, accepted_by
         )
         VALUES ($1, 'LL-202612-OP02', $2, 'walk_in', 'sample_collected', 'paid', 'paystack',
           CURRENT_DATE, '08:00 - 09:00 AM', $3, $3, $4, CURRENT_TIMESTAMP - INTERVAL '2 hours', $5)
         ON CONFLICT (reference) DO NOTHING
         RETURNING id`,
        [lab1Id, patient2Id, malTest.price_kobo, paraDeptId, staff1]
      );
      if (bCol.rows[0]?.id) {
        const bid = bCol.rows[0].id;
        await db.query(
          `INSERT INTO booking_items (lab_id, booking_id, test_id, price_kobo) VALUES ($1, $2, $3, $4)`,
          [lab1Id, bid, malTest.id, malTest.price_kobo]
        );
        await db.query(
          `INSERT INTO payments (lab_id, booking_id, patient_id, provider, transaction_reference, amount_kobo, currency, status, idempotency_key)
           VALUES ($1, $2, $3, 'paystack', 'PSK-LL-202612-OP02', $4, 'NGN', 'successful', 'PSK-LL-202612-OP02')
           ON CONFLICT (transaction_reference) DO NOTHING`,
          [lab1Id, bid, patient2Id, malTest.price_kobo]
        );
        const sRes = await db.query<{ id: string }>(
          `INSERT INTO samples (lab_id, booking_id, sample_barcode, sample_type, collected_at, phlebotomist_id, current_stage, notes)
           VALUES ($1, $2, 'SMP-SYN-202612-001', 'EDTA Whole Blood', CURRENT_TIMESTAMP - INTERVAL '90 minutes', $3, 'received_at_lab', 'Received in Parasitology bench')
           ON CONFLICT (sample_barcode) DO NOTHING
           RETURNING id`,
          [lab1Id, bid, staff4]
        );
        if (sRes.rows[0]?.id) {
          await db.query(
            `INSERT INTO sample_events (lab_id, sample_id, stage, actor_id, actor_name, notes)
             VALUES ($1, $2, 'received_at_lab', $3, 'Blessing Ibrahim', 'Checked in at Synlab VI sample reception')`,
            [lab1Id, sRes.rows[0].id, staff4]
          );
        }
      }
    }

    // 8c. Booking currently in processing + reconciled payment
    if (lipidTest) {
      const bProc = await db.query<{ id: string }>(
        `INSERT INTO bookings (
           lab_id, reference, patient_id, collection_type, status, payment_status, payment_method,
           scheduled_date, scheduled_slot, subtotal_kobo, total_kobo, assigned_department_id, accepted_at, accepted_by
         )
         VALUES ($1, 'LL-202612-OP03', $2, 'home_collection', 'processing', 'paid', 'paystack',
           CURRENT_DATE - INTERVAL '1 day', '09:00 - 10:00 AM', $3, $4, $5, CURRENT_TIMESTAMP - INTERVAL '1 day', $6)
         ON CONFLICT (reference) DO NOTHING
         RETURNING id`,
        [lab1Id, patient1Id, lipidTest.price_kobo, lipidTest.price_kobo + 400000, chemDeptId, staff1]
      );
      if (bProc.rows[0]?.id) {
        const bid = bProc.rows[0].id;
        await db.query(
          `INSERT INTO booking_items (lab_id, booking_id, test_id, price_kobo) VALUES ($1, $2, $3, $4)`,
          [lab1Id, bid, lipidTest.id, lipidTest.price_kobo]
        );
        await db.query(
          `INSERT INTO payments (lab_id, booking_id, patient_id, provider, transaction_reference, amount_kobo, currency, status, idempotency_key, reconciled_at, reconciled_by, reconciliation_notes)
           VALUES ($1, $2, $3, 'paystack', 'PSK-LL-202612-OP03', $4, 'NGN', 'successful', 'PSK-LL-202612-OP03', CURRENT_TIMESTAMP - INTERVAL '12 hours', $5, 'Matched against Paystack settlement batch')
           ON CONFLICT (transaction_reference) DO NOTHING`,
          [lab1Id, bid, patient1Id, lipidTest.price_kobo + 400000, staff1]
        );
        const sRes2 = await db.query<{ id: string }>(
          `INSERT INTO samples (lab_id, booking_id, sample_barcode, sample_type, collected_at, phlebotomist_id, current_stage, notes)
           VALUES ($1, $2, 'SMP-SYN-202612-002', 'SST Serum Gel', CURRENT_TIMESTAMP - INTERVAL '20 hours', $3, 'processing', 'Loaded on Cobas chemistry analyser')
           ON CONFLICT (sample_barcode) DO NOTHING
           RETURNING id`,
          [lab1Id, bid, staff4]
        );
        if (sRes2.rows[0]?.id) {
          await db.query(
            `INSERT INTO sample_events (lab_id, sample_id, stage, actor_id, actor_name, notes)
             VALUES ($1, $2, 'processing', $3, 'Emeka Nwosu, MLS', 'Centrifuged and running chemistry panel')`,
            [lab1Id, sRes2.rows[0].id, staff2]
          );
        }
        // Seed one draft result awaiting QA validation so dashboard metric displays real count
        await db.query(
          `INSERT INTO results (lab_id, booking_id, patient_id, test_id, scientist_id, status, clinical_notes)
           VALUES ($1, $2, $3, $4, $5, 'draft', 'Preliminary analyzer output pending QA validation')`,
          [lab1Id, bid, patient1Id, lipidTest.id, staff2]
        );
      }
    }

    // 8d. Suppliers, Inventory Items (including low-stock & expiring alerts), Purchases & Movements for Synlab VI
    const sup1Res = await db.query<{ id: string }>(
      `INSERT INTO suppliers (lab_id, name, contact_name, email, phone, address, lead_time_days, payment_terms)
       VALUES ($1, 'ISN Medical Diagnostics Nigeria', 'Toluwani Ojo', 'orders@isnmedical.ng', '+2348091002200', 'Plot 412 Omole Phase 2, Ikeja, Lagos', 3, 'Net 14')
       ON CONFLICT (lab_id, name) DO UPDATE SET lead_time_days = EXCLUDED.lead_time_days
       RETURNING id`,
      [lab1Id]
    );
    const sup2Res = await db.query<{ id: string }>(
      `INSERT INTO suppliers (lab_id, name, contact_name, email, phone, address, lead_time_days, payment_terms)
       VALUES ($1, 'Katchey Laboratories Supplies', 'Nkechi Uba', 'supply@katchey.ng', '+2348092003300', '39 Bourdillon Road, Ikoyi, Lagos', 5, 'Net 30')
       ON CONFLICT (lab_id, name) DO UPDATE SET lead_time_days = EXCLUDED.lead_time_days
       RETURNING id`,
      [lab1Id]
    );
    const sup1Id = sup1Res.rows[0]?.id ?? null;
    const sup2Id = sup2Res.rows[0]?.id ?? null;

    const invItemsSeed = [
      {
        sku: 'RGT-CHEM-GLUC',
        name: 'Glucose Hexokinase Reagent Kit (200T)',
        type: 'reagent',
        dept: chemDeptId,
        sup: sup1Id,
        unit: 'kits',
        qty: 14,
        min: 5,
        reorder: 10,
        cost: 4200000,
        batch: 'BCH-GL-2610',
        expirySql: `CURRENT_DATE + INTERVAL '140 days'`,
        storage: '2-8°C Refrigerated',
        testCode: 'FBS'
      },
      {
        sku: 'RGT-HEMA-DIL',
        name: 'Hematology Auto-Analyser Diluent (20L)',
        type: 'reagent',
        dept: hemaDeptId,
        sup: sup1Id,
        unit: 'packs',
        qty: 2,
        min: 5,
        reorder: 8,
        cost: 5500000,
        batch: 'BCH-HD-2604',
        expirySql: `CURRENT_DATE + INTERVAL '95 days'`,
        storage: '15-25°C Ambient',
        testCode: 'FBC'
      },
      {
        sku: 'RGT-PARA-MAL',
        name: 'Pf/Pan Malaria Rapid Antigen Cassettes (25s)',
        type: 'reagent',
        dept: paraDeptId,
        sup: sup2Id,
        unit: 'boxes',
        qty: 9,
        min: 4,
        reorder: 12,
        cost: 1850000,
        batch: 'BCH-MR-2601',
        expirySql: `CURRENT_DATE + INTERVAL '18 days'`,
        storage: '2-30°C Dry Store',
        testCode: 'MAL-RDT'
      },
      {
        sku: 'CON-VAC-EDTA',
        name: 'Vacutainer EDTA K2 Tubes 4ml (100/pk)',
        type: 'consumable',
        dept: hemaDeptId,
        sup: sup2Id,
        unit: 'packs',
        qty: 24,
        min: 8,
        reorder: 20,
        cost: 950000,
        batch: 'BCH-VT-2611',
        expirySql: `CURRENT_DATE + INTERVAL '365 days'`,
        storage: 'Room Temp',
        testCode: 'FBC'
      }
    ];

    for (const inv of invItemsSeed) {
      const invRes = await db.query<{ id: string; inserted: boolean }>(
        `INSERT INTO inventory_items (
           lab_id, department_id, supplier_id, sku, name, item_type, unit,
           quantity_on_hand, minimum_threshold, reorder_quantity, unit_cost_kobo,
           batch_number, expiry_date, storage_condition, linked_test_code
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, ${inv.expirySql}, $13, $14)
         ON CONFLICT (lab_id, sku) DO NOTHING
         RETURNING id`,
        [
          lab1Id, inv.dept, inv.sup, inv.sku, inv.name, inv.type, inv.unit,
          inv.qty, inv.min, inv.reorder, inv.cost, inv.batch, inv.storage, inv.testCode
        ]
      );
      if (invRes.rows[0]?.id) {
        const itemId = invRes.rows[0].id;
        const pRes = await db.query<{ id: string }>(
          `INSERT INTO inventory_purchases (
             lab_id, item_id, supplier_id, invoice_number, quantity, unit_cost_kobo,
             total_cost_kobo, batch_number, expiry_date, recorded_by, notes
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, ${inv.expirySql}, $9, 'Initial operational stock intake')
           ON CONFLICT (lab_id, invoice_number, item_id) DO NOTHING
           RETURNING id`,
          [lab1Id, itemId, inv.sup, `INV-SEED-${inv.sku}`, inv.qty, inv.cost, Math.round(inv.qty * inv.cost), inv.batch, staff1]
        );
        const purchaseId = pRes.rows[0]?.id ?? null;
        await db.query(
          `INSERT INTO stock_movements (
             lab_id, item_id, purchase_id, movement_type, quantity_delta, balance_after, unit_cost_kobo, reason, actor_id
           )
           VALUES ($1, $2, $3, 'receipt', $4, $4, $5, 'Opening stock receipt from supplier invoice', $6)`,
          [lab1Id, itemId, purchaseId, inv.qty, inv.cost, staff1]
        );
      }
    }

    // 9. Phase 5 Metadata: Link result_type, critical thresholds, and enrich seeded samples/draft result values
    await db.query(
      `UPDATE tests SET result_type = 'panel' WHERE lab_id = $1 AND code IN ('FBC', 'LIPID', 'LFT', 'RFT', 'URINE')`,
      [lab1Id]
    );
    await db.query(
      `UPDATE tests SET result_type = 'qualitative' WHERE lab_id = $1 AND code IN ('MAL-RDT', 'WIDAL', 'HEP-B', 'HEP-C', 'HIV', 'HPYLORI', 'PREG')`,
      [lab1Id]
    );
    await db.query(
      `UPDATE reference_ranges
       SET critical_low = 45, critical_high = 400
       WHERE lab_id = $1 AND parameter_name ILIKE '%Glucose%' AND critical_low IS NULL`,
      [lab1Id]
    );
    await db.query(
      `UPDATE samples
       SET department_id = COALESCE(department_id, $2),
           test_id = COALESCE(test_id, $3),
           collection_location = COALESCE(collection_location, 'Walk-in Reception · Synlab VI'),
           received_by = COALESCE(received_by, $4),
           received_at = COALESCE(received_at, collected_at + INTERVAL '15 minutes')
       WHERE lab_id = $1 AND sample_barcode = 'SMP-SYN-202612-001'`,
      [lab1Id, paraDeptId, malTest?.id ?? null, staff2]
    );
    await db.query(
      `UPDATE samples
       SET department_id = COALESCE(department_id, $2),
           test_id = COALESCE(test_id, $3),
           collection_location = COALESCE(collection_location, 'Home Collection · 14 Admiralty Way, Lekki'),
           received_by = COALESCE(received_by, $4),
           received_at = COALESCE(received_at, collected_at + INTERVAL '45 minutes')
       WHERE lab_id = $1 AND sample_barcode = 'SMP-SYN-202612-002'`,
      [lab1Id, chemDeptId, lipidTest?.id ?? null, staff2]
    );

    // Ensure draft result for LL-202612-OP03 links to SMP-SYN-202612-002 and has editable parameter values
    const op3Res = await db.query<{ r_id: string; s_id: string | null }>(
      `SELECT r.id AS r_id, s.id AS s_id
       FROM results r
       JOIN bookings b ON b.id = r.booking_id
       LEFT JOIN samples s ON s.booking_id = b.id
       WHERE b.reference = 'LL-202612-OP03' AND r.lab_id = $1
       LIMIT 1`,
      [lab1Id]
    );
    if (op3Res.rows[0]) {
      await db.query(
        `UPDATE results
         SET sample_id = COALESCE(sample_id, $2),
             result_type = 'panel',
             entered_at = COALESCE(entered_at, CURRENT_TIMESTAMP - INTERVAL '1 hour')
         WHERE id = $1`,
        [op3Res.rows[0].r_id, op3Res.rows[0].s_id]
      );
      const rvCnt = await db.query<{ cnt: number }>(
        'SELECT COUNT(*)::int AS cnt FROM result_values WHERE result_id = $1',
        [op3Res.rows[0].r_id]
      );
      if ((rvCnt.rows[0]?.cnt ?? 0) === 0) {
        await db.query(
          `INSERT INTO result_values (lab_id, result_id, parameter_name, value, numeric_value, unit, flag, reference_range_text)
           VALUES
             ($1, $2, 'Total Cholesterol', '214', 214, 'mg/dL', 'abnormal', '< 200 mg/dL'),
             ($1, $2, 'LDL Cholesterol', '142', 142, 'mg/dL', 'abnormal', '< 100 mg/dL'),
             ($1, $2, 'HDL Cholesterol', '46', 46, 'mg/dL', 'normal', '>= 40 mg/dL'),
             ($1, $2, 'Triglycerides', '132', 132, 'mg/dL', 'normal', '< 150 mg/dL')`,
          [lab1Id, op3Res.rows[0].r_id]
        );
      }
    }
  }

  // 10. Phase 6: Seed Configurable Subscription Plans, Platform Settings, Categories, Lab Subscriptions & Support Requests
  const plansSeed = [
    {
      code: 'trial',
      name: 'Free / Trial',
      description: '14-day evaluation tier for newly onboarded diagnostic laboratories.',
      monthly: 0,
      annual: 0,
      commBps: 500,
      sort: 1,
      entitlements: {
        maxStaff: 5,
        maxDepartments: 4,
        maxMonthlyBookings: 100,
        customCatalog: true,
        inventoryModule: true,
        aiCopilot: false,
        predictiveAnalytics: false,
        automatedAlerts: false,
        apiAccess: false,
        multiBranch: false
      }
    },
    {
      code: 'starter',
      name: 'Starter Plan',
      description: 'Core LabOS operations, online booking desk, and sample tracking for single-site facilities.',
      monthly: 2500000, // ₦25,000/mo
      annual: 25000000,
      commBps: 400,
      sort: 2,
      entitlements: {
        maxStaff: 15,
        maxDepartments: 8,
        maxMonthlyBookings: 750,
        customCatalog: true,
        inventoryModule: true,
        aiCopilot: false,
        predictiveAnalytics: false,
        automatedAlerts: true,
        apiAccess: false,
        multiBranch: false
      }
    },
    {
      code: 'professional',
      name: 'Professional Plan',
      description: 'Full LabOS suite with Ed25519 sign-off, inventory ledger, QA governance, and LabLink AI Copilot.',
      monthly: 7500000, // ₦75,000/mo
      annual: 75000000,
      commBps: 250,
      sort: 3,
      entitlements: {
        maxStaff: 50,
        maxDepartments: 20,
        maxMonthlyBookings: 5000,
        customCatalog: true,
        inventoryModule: true,
        aiCopilot: true,
        predictiveAnalytics: true,
        automatedAlerts: true,
        apiAccess: true,
        multiBranch: false
      }
    },
    {
      code: 'enterprise',
      name: 'Enterprise Plan',
      description: 'Multi-branch hospital and diagnostic networks with custom SLAs, dedicated integrations, and lowest commission.',
      monthly: 20000000, // ₦200,000/mo
      annual: 200000000,
      commBps: 150,
      sort: 4,
      entitlements: {
        maxStaff: 250,
        maxDepartments: 100,
        maxMonthlyBookings: 50000,
        customCatalog: true,
        inventoryModule: true,
        aiCopilot: true,
        predictiveAnalytics: true,
        automatedAlerts: true,
        apiAccess: true,
        multiBranch: true
      }
    }
  ];

  const planIds = new Map<string, string>();
  for (const p of plansSeed) {
    const pRes = await db.query<{ id: string }>(
      `INSERT INTO subscription_plans (
         code, name, description, monthly_price_kobo, annual_price_kobo,
         currency_code, commission_bps, entitlements, is_active, sort_order
       )
       VALUES ($1, $2, $3, $4, $5, 'NGN', $6, $7::jsonb, true, $8)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [p.code, p.name, p.description, p.monthly, p.annual, p.commBps, JSON.stringify(p.entitlements), p.sort]
    );
    planIds.set(p.code, pRes.rows[0].id);
  }

  await db.query(
    `INSERT INTO platform_settings (setting_key, setting_value, description)
     VALUES
       ('default_commission_bps', '{"bps": 500}', 'Default marketplace booking commission (5.00% = 500 bps)'),
       ('onboarding_auto_trial_days', '{"days": 14}', 'Trial subscription period for newly onboarded laboratories')
     ON CONFLICT (setting_key) DO NOTHING`
  );

  const platformCategories = [
    { code: 'CHEM', name: 'Clinical Chemistry', description: 'Enzymes, liver, renal, lipid, and glucose metabolic assays.', order: 1 },
    { code: 'HEMA', name: 'Hematology & Blood', description: 'Full blood count, genotype, coagulation, and blood grouping.', order: 2 },
    { code: 'PARA', name: 'Parasitology & Tropical', description: 'Malaria microscopy, RDT, and tropical parasitology screening.', order: 3 },
    { code: 'SERO', name: 'Microbiology & Serology', description: 'Cultures, STI/viral serology, Widal, and urinalysis.', order: 4 },
    { code: 'ENDO', name: 'Hormonal & Endocrine', description: 'Thyroid, fertility hormones, PSA, and vitamins.', order: 5 },
    { code: 'MOL', name: 'Molecular & Genomics', description: 'PCR assays, viral load, and molecular pathology.', order: 6 }
  ];

  for (const cat of platformCategories) {
    await db.query(
      `INSERT INTO platform_test_categories (code, name, description, display_order, is_active)
       VALUES ($1, $2, $3, $4, true)
       ON CONFLICT (code) DO NOTHING`,
      [cat.code, cat.name, cat.description, cat.order]
    );
  }

  // Assign realistic subscriptions to the 5 seeded labs
  const labPlanPairs: Array<{ labId: string; planCode: string; status: string }> = [
    { labId: lab1Id, planCode: 'enterprise', status: 'active' },
    { labId: lab2Id, planCode: 'professional', status: 'active' },
    { labId: lab3Id, planCode: 'starter', status: 'active' },
    { labId: lab4Id, planCode: 'professional', status: 'active' },
    { labId: labsData[4].id, planCode: 'trial', status: 'trialing' }
  ];

  for (const lp of labPlanPairs) {
    const pid = planIds.get(lp.planCode);
    if (pid) {
      await db.query(
        `INSERT INTO lab_subscriptions (lab_id, plan_id, status, billing_cycle, trial_ends_at, current_period_end)
         VALUES ($1, $2, $3, 'monthly', CURRENT_TIMESTAMP + INTERVAL '14 days', CURRENT_TIMESTAMP + INTERVAL '30 days')
         ON CONFLICT (lab_id) DO NOTHING`,
        [lp.labId, pid, lp.status]
      );
    }
  }

  // Seed 2 realistic support requests
  await db.query(
    `INSERT INTO support_requests (lab_id, user_id, ticket_reference, subject, category, priority, status, description)
     VALUES
       ($1, $2, 'SUP-202612-001', 'Apex Surulere MLSCN certificate verification review', 'onboarding', 'high', 'open', 'Submitted updated 2026 MLSCN facility certificate and CAC extract for marketplace activation.'),
       ($3, $4, 'SUP-202612-002', 'Configure custom 1.5% enterprise Paystack settlement cadence', 'billing', 'medium', 'in_progress', 'Requesting weekly automated settlement summary export for Victoria Island branch.')
     ON CONFLICT (ticket_reference) DO NOTHING`,
    [labsData[4].id, staff1, lab1Id, staff1]
  );

  // 11. Phase 8: Seed Equipment Maintenance Assets, Historical Consumption Logs & Automation Rules for Synlab VI
  const synlabDeptsRes = await db.query<{ id: string; code: string }>(
    `SELECT id, code FROM departments WHERE lab_id = $1`,
    [lab1Id]
  );
  const synDeptMap = new Map(synlabDeptsRes.rows.map((d) => [d.code, d.id]));

  const equipmentSeed = [
    {
      name: 'Roche Cobas c311 Clinical Chemistry Analyzer',
      model: 'Cobas c311',
      serial: 'SYN-COB-2024-011',
      dept: synDeptMap.get('CHEM') ?? null,
      lastDaysAgo: 35,
      intervalDays: 90,
      dueOffsetDays: 55,
      status: 'operational',
      notes: 'Photometric & ISE calibration passed quarterly QC'
    },
    {
      name: 'Sysmex XN-330 Automated Hematology Analyzer',
      model: 'XN-330 5-Part Diff',
      serial: 'SYN-SYS-2023-084',
      dept: synDeptMap.get('HEMA') ?? null,
      lastDaysAgo: 86,
      intervalDays: 90,
      dueOffsetDays: 4,
      status: 'due_soon',
      notes: 'Scheduled preventive fluidics flush due this week'
    },
    {
      name: 'Thermo Scientific Heraeus Megafuge 8 Centrifuge',
      model: 'Megafuge 8R',
      serial: 'SYN-CFG-2022-039',
      dept: synDeptMap.get('CHEM') ?? null,
      lastDaysAgo: 192,
      intervalDays: 180,
      dueOffsetDays: -12,
      status: 'overdue',
      notes: 'Rotor tachometer calibration past 180-day verification window'
    }
  ];

  for (const eq of equipmentSeed) {
    const lastDate = new Date(Date.now() - eq.lastDaysAgo * 86400000).toISOString().slice(0, 10);
    const dueDate = new Date(Date.now() + eq.dueOffsetDays * 86400000).toISOString().slice(0, 10);
    await db.query(
      `INSERT INTO equipment_assets (
         lab_id, department_id, name, model, serial_number,
         last_service_date, maintenance_interval_days, next_due_date, status, notes
       )
       VALUES ($1, $2, $3, $4, $5, $6::date, $7, $8::date, $9, $10)
       ON CONFLICT (lab_id, serial_number) DO NOTHING`,
      [lab1Id, eq.dept, eq.name, eq.model, eq.serial, lastDate, eq.intervalDays, dueDate, eq.status, eq.notes]
    );
  }

  // Seed historical consumption logs on RGT-CHEM-GLUC so statistical depletion rate has multi-day evidence
  const glucItemRes = await db.query<{ id: string; unit_cost_kobo: number }>(
    `SELECT id, unit_cost_kobo FROM inventory_items WHERE lab_id = $1 AND sku = 'RGT-CHEM-GLUC' LIMIT 1`,
    [lab1Id]
  );
  if (glucItemRes.rows[0]) {
    const gId = glucItemRes.rows[0].id;
    const gCost = glucItemRes.rows[0].unit_cost_kobo;
    const consCheck = await db.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM stock_movements WHERE item_id = $1 AND movement_type = 'consumption'`,
      [gId]
    );
    if ((consCheck.rows[0]?.cnt ?? 0) === 0) {
      await db.query(
        `INSERT INTO stock_movements (lab_id, item_id, movement_type, quantity_delta, balance_after, unit_cost_kobo, reason, actor_id, created_at)
         VALUES
           ($1, $2, 'consumption', -1, 16, $3, 'Seeded historical daily chemistry batch', $4, CURRENT_TIMESTAMP - INTERVAL '12 days'),
           ($1, $2, 'consumption', -1, 15, $3, 'Seeded historical daily chemistry batch', $4, CURRENT_TIMESTAMP - INTERVAL '6 days'),
           ($1, $2, 'consumption', -1, 14, $3, 'Seeded historical daily chemistry batch', $4, CURRENT_TIMESTAMP - INTERVAL '2 days')`,
        [lab1Id, gId, gCost, staff2]
      );
    }
  }

  const defaultRules = [
    { type: 'booking_notification', name: 'Pending Booking Acceptance Alert', desc: 'Alert reception when bookings wait >2 hours without confirmation.', active: true, config: { thresholdHours: 2 } },
    { type: 'sample_status_alert', name: 'Sample Processing Bottleneck Alert', desc: 'Flag collected/received specimens idle >4 hours.', active: true, config: { thresholdHours: 4 } },
    { type: 'inventory_low_stock', name: 'Low Reagent & Consumable Alert', desc: 'Alert lab managers when stock drops at or below minimum threshold.', active: true, config: { includeZero: true } },
    { type: 'inventory_expiry_alert', name: 'Reagent Lot Expiry Warning', desc: 'Warn on expired lots or kits expiring within 30 days.', active: true, config: { thresholdDays: 30 } },
    { type: 'pending_approval_reminder', name: 'Pending QA Sign-Off Reminder', desc: 'Remind QA/Approvers of entered or critical results awaiting validation.', active: true, config: { thresholdHours: 2 } },
    { type: 'delayed_sample_alert', name: 'Turnaround SLA Delay Risk Alert', desc: 'Alert when active orders reach >=75% of configured test TAT SLA.', active: true, config: { thresholdPercent: 75 } },
    { type: 'daily_operational_summary', name: 'Daily Operational Digest', desc: 'Generate daily anonymized bookings, samples, TAT, and alert summary.', active: true, config: { cadence: 'daily' } }
  ];

  for (const r of defaultRules) {
    await db.query(
      `INSERT INTO automation_rules (lab_id, rule_type, name, description, is_active, channels, config)
       VALUES ($1, $2, $3, $4, $5, '["in_app", "email"]'::jsonb, $6::jsonb)
       ON CONFLICT (lab_id, rule_type) DO NOTHING`,
      [lab1Id, r.type, r.name, r.desc, r.active, JSON.stringify(r.config)]
    );
  }

  // 12. Phase 9: Country & Market Configurations (Nigeria active launch market; international blueprints staged inactive)
  const marketSeeds = [
    {
      code: 'NG',
      name: 'Nigeria',
      isSupported: true,
      isDefault: true,
      currencyCode: 'NGN',
      currencySymbol: '₦',
      minorUnitFactor: 100,
      locale: 'en-NG',
      timezone: 'Africa/Lagos',
      dateFormat: 'DD/MM/YYYY',
      unitSystem: 'SI',
      addressSchema: {
        admin1Label: 'State',
        admin2Label: 'LGA / District',
        postalLabel: 'Postal Code',
        postalRequired: false,
        phonePrefix: '+234'
      },
      taxConfig: {
        taxName: 'VAT',
        rateBps: 750,
        medicalExempt: true,
        taxInclusive: true
      },
      regulatoryConfig: {
        bodyCode: 'MLSCN',
        bodyName: 'Medical Laboratory Science Council of Nigeria',
        licenseLabel: 'MLSCN Registration Number',
        corporateRegLabel: 'CAC Number',
        requiredDocTypes: ['mlscn_licence', 'cac_certificate', 'iso_15189']
      },
      paymentProviders: ['paystack', 'cash_pos']
    },
    {
      code: 'GH',
      name: 'Ghana',
      isSupported: false,
      isDefault: false,
      currencyCode: 'GHS',
      currencySymbol: 'GH₵',
      minorUnitFactor: 100,
      locale: 'en-GH',
      timezone: 'Africa/Accra',
      dateFormat: 'DD/MM/YYYY',
      unitSystem: 'SI',
      addressSchema: {
        admin1Label: 'Region',
        admin2Label: 'District / Metro',
        postalLabel: 'GhanaPost GPS',
        postalRequired: false,
        phonePrefix: '+233'
      },
      taxConfig: {
        taxName: 'VAT & NHIL',
        rateBps: 1500,
        medicalExempt: true,
        taxInclusive: false
      },
      regulatoryConfig: {
        bodyCode: 'AHPC',
        bodyName: 'Allied Health Professions Council Ghana',
        licenseLabel: 'AHPC / HeFRA Facility Licence',
        corporateRegLabel: 'RGD Registration Number',
        requiredDocTypes: ['facility_licence', 'corporate_registration']
      },
      paymentProviders: ['paystack', 'mobile_money', 'cash_pos']
    },
    {
      code: 'KE',
      name: 'Kenya',
      isSupported: false,
      isDefault: false,
      currencyCode: 'KES',
      currencySymbol: 'KSh',
      minorUnitFactor: 100,
      locale: 'en-KE',
      timezone: 'Africa/Nairobi',
      dateFormat: 'DD/MM/YYYY',
      unitSystem: 'SI',
      addressSchema: {
        admin1Label: 'County',
        admin2Label: 'Sub-County',
        postalLabel: 'Postal Code',
        postalRequired: false,
        phonePrefix: '+254'
      },
      taxConfig: {
        taxName: 'VAT',
        rateBps: 1600,
        medicalExempt: true,
        taxInclusive: true
      },
      regulatoryConfig: {
        bodyCode: 'KMLTTB',
        bodyName: 'Kenya Medical Laboratory Technicians and Technologists Board',
        licenseLabel: 'KMLTTB Facility Licence',
        corporateRegLabel: 'BRS Registration Number',
        requiredDocTypes: ['facility_licence', 'corporate_registration']
      },
      paymentProviders: ['paystack', 'mpesa', 'cash_pos']
    },
    {
      code: 'GB',
      name: 'United Kingdom',
      isSupported: false,
      isDefault: false,
      currencyCode: 'GBP',
      currencySymbol: '£',
      minorUnitFactor: 100,
      locale: 'en-GB',
      timezone: 'Europe/London',
      dateFormat: 'DD/MM/YYYY',
      unitSystem: 'SI',
      addressSchema: {
        admin1Label: 'County / Region',
        admin2Label: 'Borough / Town',
        postalLabel: 'Postcode',
        postalRequired: true,
        phonePrefix: '+44'
      },
      taxConfig: {
        taxName: 'VAT',
        rateBps: 2000,
        medicalExempt: true,
        taxInclusive: true
      },
      regulatoryConfig: {
        bodyCode: 'UKAS-CQC',
        bodyName: 'UKAS ISO 15189 / Care Quality Commission',
        licenseLabel: 'CQC / UKAS Accreditation ID',
        corporateRegLabel: 'Companies House Number',
        requiredDocTypes: ['cqc_registration', 'iso_15189']
      },
      paymentProviders: ['stripe', 'card_pos']
    },
    {
      code: 'US',
      name: 'United States',
      isSupported: false,
      isDefault: false,
      currencyCode: 'USD',
      currencySymbol: '$',
      minorUnitFactor: 100,
      locale: 'en-US',
      timezone: 'America/New_York',
      dateFormat: 'MM/DD/YYYY',
      unitSystem: 'conventional',
      addressSchema: {
        admin1Label: 'State',
        admin2Label: 'City / County',
        postalLabel: 'ZIP Code',
        postalRequired: true,
        phonePrefix: '+1'
      },
      taxConfig: {
        taxName: 'Sales Tax',
        rateBps: 0,
        medicalExempt: true,
        taxInclusive: false
      },
      regulatoryConfig: {
        bodyCode: 'CLIA-CAP',
        bodyName: 'CLIA / College of American Pathologists',
        licenseLabel: 'CLIA Certificate Number',
        corporateRegLabel: 'EIN / State Registration',
        requiredDocTypes: ['clia_certificate', 'cap_accreditation']
      },
      paymentProviders: ['stripe', 'card_pos']
    }
  ];

  for (const m of marketSeeds) {
    await db.query(
      `INSERT INTO country_configs (
         country_code, country_name, is_supported, is_default,
         currency_code, currency_symbol, minor_unit_factor, locale,
         timezone, date_format, default_unit_system,
         address_schema, tax_config, regulatory_config, payment_providers
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14::jsonb, $15::jsonb)
       ON CONFLICT (country_code) DO NOTHING`,
      [
        m.code,
        m.name,
        m.isSupported,
        m.isDefault,
        m.currencyCode,
        m.currencySymbol,
        m.minorUnitFactor,
        m.locale,
        m.timezone,
        m.dateFormat,
        m.unitSystem,
        JSON.stringify(m.addressSchema),
        JSON.stringify(m.taxConfig),
        JSON.stringify(m.regulatoryConfig),
        JSON.stringify(m.paymentProviders)
      ]
    );
  }

  console.log('Seeding completed successfully!');
  console.log('Summary of Seeded Data:');
  console.log('- 1 Platform Admin (admin@lablink.ng)');
  console.log('- 4 Verified Labs (Synlab VI, Medex Yaba, CarePoint Ikeja, FCD Garki Abuja)');
  console.log('- 1 Pending Lab (Apex Surulere awaiting MLSCN verification)');
  console.log('- 4 Staff Members with MLSCN credentials for Synlab VI');
  console.log('- 2 Patients (Olumide Adeyemi in Lekki, Amaka Eze in Yaba)');
  console.log('- 40 Nigerian Starter Tests seeded across active labs');
  console.log('- 3 Historical Repeat Fasting Glucose Results for Patient 1 trend charts');
}

/**
 * Ensures development / local preview runtime has showcase seed data populated when database is empty.
 * Disabled in Vitest tests and skipped in production unless SEED_DEMO_DATA=true.
 */
export async function ensureDemoBootstrapped(db?: DBClient): Promise<void> {
  if (globalSeedState.__lablinksBootstrapDone) return;
  if (process.env.NODE_ENV === 'test') return;
  if (process.env.AUTO_SEED_DEMO === 'false') return;
  const hasExternalPostgres = Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim() !== '');
  // Only skip automatic seeding when connected to a real production Postgres DB unless SEED_DEMO_DATA=true.
  // When running on ephemeral in-memory PGlite (no DATABASE_URL), auto-seed showcase data so previews work out of the box.
  if (hasExternalPostgres && process.env.NODE_ENV === 'production' && process.env.SEED_DEMO_DATA !== 'true') {
    return;
  }

  if (!globalSeedState.__lablinksBootstrapPromise) {
    globalSeedState.__lablinksBootstrapPromise = (async () => {
      const client = db || await getDb();
      const countRes = await client.query<{ cnt: number }>('SELECT COUNT(*)::int AS cnt FROM labs');
      if ((countRes.rows[0]?.cnt ?? 0) === 0) {
        await runSeed(client);
      }
      globalSeedState.__lablinksBootstrapDone = true;
    })().catch((err) => {
      globalSeedState.__lablinksBootstrapPromise = undefined;
      throw err;
    });
  }

  await globalSeedState.__lablinksBootstrapPromise;
}
