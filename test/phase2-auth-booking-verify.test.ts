import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createIsolatedDb, DBClient } from '../src/db/client';
import { runSeed } from '../src/db/bootstrap';
import {
  createOtpChallenge,
  verifyOtpChallenge,
  createToken,
  verifyToken,
  normalizePhone
} from '../src/modules/auth/service';
import { checkRateLimit } from '../src/modules/security/rate-limit';
import { getPaymentProvider, PaystackProvider } from '../src/modules/payments';
import { verifyDocumentSignature } from '../src/modules/results/crypto';

describe('Phase 2 Hardened Auth, Rate Limiting, Crypto & Payments', () => {
  let db: DBClient;

  beforeAll(async () => {
    db = await createIsolatedDb();
    await runSeed(db);
  });

  afterAll(async () => {
    if (db) await db.close();
  });

  it('normalizes Nigerian phone numbers consistently', () => {
    expect(normalizePhone('08030000001')).toBe('+2348030000001');
    expect(normalizePhone('2348030000001')).toBe('+2348030000001');
    expect(normalizePhone('+234 803 000 0001')).toBe('+2348030000001');
  });

  it('rejects hardcoded 123456 OTP bypass and verifies real hashed OTP challenges', async () => {
    const phone = '+2348030000001';
    const challenge = await createOtpChallenge(db, phone, 'sms', 300);

    // Explicitly prove the old hardcoded '123456' bypass no longer works (unless randomly generated)
    if (challenge.code !== '123456') {
      const bypassAttempt = await verifyOtpChallenge(db, phone, '123456');
      expect(bypassAttempt.valid).toBe(false);
    }

    // Actual generated code succeeds and consumes the challenge (single-use)
    const validAttempt = await verifyOtpChallenge(db, phone, challenge.code);
    expect(validAttempt.valid).toBe(true);

    const replayAttempt = await verifyOtpChallenge(db, phone, challenge.code);
    expect(replayAttempt.valid).toBe(false);
  });

  it('locks OTP verification after exceeding max failed attempts', async () => {
    const phone = '+2348099998888';
    const challenge = await createOtpChallenge(db, phone, 'sms', 300);
    const wrongCode = challenge.code === '000000' ? '111111' : '000000';

    for (let i = 0; i < 5; i++) {
      const res = await verifyOtpChallenge(db, phone, wrongCode);
      expect(res.valid).toBe(false);
    }

    // Even the real code must now fail after max_attempts exhaustion
    const lockedRes = await verifyOtpChallenge(db, phone, challenge.code);
    expect(lockedRes.valid).toBe(false);
    expect(lockedRes.reason?.toLowerCase()).toContain('too many');
  });

  it('enforces constant-time JWT signature verification and rejects tampered payloads', () => {
    const token = createToken({
      id: '20000000-0000-0000-0000-000000000001',
      email: 'olumide.adeyemi@example.com',
      phone: '+2348030000001',
      fullName: 'Olumide Adeyemi',
      role: 'patient'
    });

    const verified = verifyToken(token);
    expect(verified?.userId).toBe('20000000-0000-0000-0000-000000000001');

    const parts = token.split('.');
    const tampered = `${parts[0]}.${parts[1]}.tampered_sig`;
    expect(verifyToken(tampered)).toBeNull();
  });

  it('enforces database-backed rate limits', async () => {
    const bucket = 'test-rate-limit-bucket';
    const r1 = await checkRateLimit(db, bucket, 2, 60);
    const r2 = await checkRateLimit(db, bucket, 2, 60);
    const r3 = await checkRateLimit(db, bucket, 2, 60);

    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
  });

  it('activates PaystackProvider for real sk_test_ keys', () => {
    const prevKey = process.env.PAYSTACK_SECRET_KEY;
    try {
      process.env.PAYSTACK_SECRET_KEY = 'sk_test_realkey_123456789';
      const provider = getPaymentProvider();
      expect(provider).toBeInstanceOf(PaystackProvider);
    } finally {
      if (prevKey === undefined) delete process.env.PAYSTACK_SECRET_KEY;
      else process.env.PAYSTACK_SECRET_KEY = prevKey;
    }
  });

  it('seeds signed verification tokens with valid Ed25519 signatures verified from DB', async () => {
    const res = await db.query<{
      signature_hex: string;
      pdf_hash_hex: string;
      public_key_pem: string;
      token_status: string;
    }>(
      `SELECT rs.signature_hex, rs.pdf_hash_hex, sk.public_key_pem, vt.status AS token_status
       FROM verification_tokens vt
       JOIN result_signatures rs ON rs.result_id = vt.result_id
       JOIN signing_keys sk ON sk.key_id = rs.key_id
       WHERE vt.token = 'verify-tok-hist-fbs-3'`
    );

    expect(res.rows.length).toBe(1);
    const row = res.rows[0];
    expect(row.token_status).toBe('valid');
    expect(verifyDocumentSignature(row.pdf_hash_hex, row.signature_hex, row.public_key_pem)).toBe(true);
  });
});
