import crypto from 'crypto';
import { AuthUser, SessionTokenPayload } from './types';
import { DBClient } from '../../db/client';

type GlobalAuthState = {
  __lablinksDevJwtSecret?: string;
};

const globalAuthState = globalThis as unknown as GlobalAuthState;

function getJwtSecret(): string {
  const envSecret = process.env.JWT_SECRET;
  const isBuildPhase = process.env.NEXT_PHASE === 'phase-production-build';

  if (envSecret && envSecret.length >= 32 && envSecret !== 'super-secret-random-key-for-lablink-auth-32chars') {
    return envSecret;
  }

  if (process.env.NODE_ENV === 'production' && !isBuildPhase) {
    if (!envSecret || envSecret.length < 32) {
      throw new Error('CRITICAL SECURITY CONFIG: JWT_SECRET must be set to at least 32 characters in production.');
    }
    return envSecret;
  }

  if (!globalAuthState.__lablinksDevJwtSecret) {
    globalAuthState.__lablinksDevJwtSecret =
      envSecret || 'dev-only-lablinks-jwt-secret-key-do-not-use-in-prod-32bytes';
  }
  return globalAuthState.__lablinksDevJwtSecret;
}

/**
 * Normalizes Nigerian and international phone strings into a consistent comparable format.
 * E.g. "0803 000 0001" -> "+2348030000001"
 */
export function normalizePhone(rawPhone: string): string {
  const trimmed = rawPhone.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('234') && digits.length === 13) {
    return `+${digits}`;
  }
  if (digits.startsWith('0') && digits.length === 11) {
    return `+234${digits.slice(1)}`;
  }
  if (trimmed.startsWith('+')) {
    return `+${digits}`;
  }
  return `+${digits}`;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, combinedHash: string): boolean {
  const [salt, key] = combinedHash.split(':');
  if (!salt || !key) return false;
  const keyBuffer = Buffer.from(key, 'hex');
  const derivedKey = crypto.scryptSync(password, salt, 64);
  if (keyBuffer.length !== derivedKey.length) return false;
  return crypto.timingSafeEqual(keyBuffer, derivedKey);
}

export function hashOtp(identifier: string, code: string): string {
  return crypto
    .createHmac('sha256', getJwtSecret())
    .update(`${identifier}:${code}`)
    .digest('hex');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export async function createOtpChallenge(
  db: DBClient,
  identifier: string,
  channel: 'sms' | 'whatsapp' | 'email' = 'sms',
  ttlSeconds = 300
): Promise<{ challengeId: string; code: string; expiresAt: Date }> {
  const code = crypto.randomInt(100000, 999999).toString();
  const codeHash = hashOtp(identifier, code);
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

  // Invalidate older unconsumed challenges for same identifier
  await db.query(
    `UPDATE otp_challenges SET consumed_at = CURRENT_TIMESTAMP
     WHERE identifier = $1 AND consumed_at IS NULL`,
    [identifier]
  );

  const res = await db.query<{ id: string }>(
    `INSERT INTO otp_challenges (identifier, channel, code_hash, expires_at)
     VALUES ($1, $2, $3, $4)
     RETURNING id`,
    [identifier, channel, codeHash, expiresAt.toISOString()]
  );

  return {
    challengeId: res.rows[0].id,
    code,
    expiresAt
  };
}

export async function verifyOtpChallenge(
  db: DBClient,
  identifier: string,
  inputCode: string
): Promise<{ valid: boolean; reason?: string }> {
  const res = await db.query<{
    id: string;
    code_hash: string;
    attempts: number;
    max_attempts: number;
    expires_at: string | Date;
    consumed_at: string | Date | null;
  }>(
    `SELECT id, code_hash, attempts, max_attempts, expires_at, consumed_at
     FROM otp_challenges
     WHERE identifier = $1 AND consumed_at IS NULL
     ORDER BY created_at DESC
     LIMIT 1`,
    [identifier]
  );

  const challenge = res.rows[0];
  if (!challenge) {
    return { valid: false, reason: 'No active verification code found. Please request a new code.' };
  }

  if (new Date(challenge.expires_at).getTime() < Date.now()) {
    await db.query('UPDATE otp_challenges SET consumed_at = CURRENT_TIMESTAMP WHERE id = $1', [challenge.id]);
    return { valid: false, reason: 'Verification code has expired. Please request a new code.' };
  }

  if (challenge.attempts >= challenge.max_attempts) {
    await db.query('UPDATE otp_challenges SET consumed_at = CURRENT_TIMESTAMP WHERE id = $1', [challenge.id]);
    return { valid: false, reason: 'Too many failed attempts. Please request a new verification code.' };
  }

  const expectedHash = Buffer.from(challenge.code_hash, 'hex');
  const candidateHash = Buffer.from(hashOtp(identifier, inputCode.trim()), 'hex');

  const isMatch =
    expectedHash.length === candidateHash.length && crypto.timingSafeEqual(expectedHash, candidateHash);

  if (!isMatch) {
    await db.query('UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = $1', [challenge.id]);
    return { valid: false, reason: 'Invalid verification code.' };
  }

  await db.query('UPDATE otp_challenges SET consumed_at = CURRENT_TIMESTAMP WHERE id = $1', [challenge.id]);
  return { valid: true };
}

export function createToken(
  user: AuthUser,
  expiresInSeconds = 86400,
  sessionId?: string
): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionTokenPayload = {
    sessionId,
    userId: user.id,
    role: user.role,
    labId: user.labId ?? null,
    subRole: user.subRole ?? null,
    iat: now,
    exp: now + expiresInSeconds
  };

  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', getJwtSecret())
    .update(`${header}.${body}`)
    .digest('base64url');

  return `${header}.${body}.${signature}`;
}

export function verifyToken(token: string): SessionTokenPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [header, body, signature] = parts;

    const expectedSig = crypto
      .createHmac('sha256', getJwtSecret())
      .update(`${header}.${body}`)
      .digest('base64url');

    const sigBuf = Buffer.from(signature, 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }

    const payload: SessionTokenPayload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}
