import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import QRCode from 'qrcode';
import { DBClient } from '../../db/client';

export interface KeyPair {
  publicKeyPem: string;
  privateKeyPem: string;
  keyId: string;
}

type GlobalCryptoState = {
  __lablinksKeyPair?: KeyPair;
};

const globalState = globalThis as unknown as GlobalCryptoState;

/**
 * Returns the platform Ed25519 signing keypair.
 * Uses environment variables in production. In non-production dev environments,
 * persists a keypair under .pglite-data/ so signatures survive Next.js hot reloads/restarts.
 */
export function getPlatformKeyPair(): KeyPair {
  if (globalState.__lablinksKeyPair) return globalState.__lablinksKeyPair;

  const envPriv = process.env.PLATFORM_PRIVATE_KEY_PEM?.replace(/\\n/g, '\n');
  const envPub = process.env.PLATFORM_PUBLIC_KEY_PEM?.replace(/\\n/g, '\n');

  if (envPriv && envPub) {
    globalState.__lablinksKeyPair = {
      privateKeyPem: envPriv,
      publicKeyPem: envPub,
      keyId: process.env.PLATFORM_KEY_ID || 'lablink-root-2026'
    };
    return globalState.__lablinksKeyPair;
  }

  const devKeyFile = path.resolve(process.cwd(), '.pglite-data', 'dev-ed25519.json');
  if (process.env.NODE_ENV !== 'test' && !process.env.VERCEL && fs.existsSync(devKeyFile)) {
    try {
      const saved = JSON.parse(fs.readFileSync(devKeyFile, 'utf8'));
      if (saved.publicKeyPem && saved.privateKeyPem && saved.keyId) {
        globalState.__lablinksKeyPair = saved;
        return saved;
      }
    } catch {
      // Fall through to generation
    }
  }

  if (process.env.NODE_ENV === 'production') {
    console.warn(
      '[SECURITY WARNING] PLATFORM_PRIVATE_KEY_PEM / PLATFORM_PUBLIC_KEY_PEM are not configured. Generating ephemeral Ed25519 keys for this runtime instance.'
    );
  }

  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const generated: KeyPair = {
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    keyId: process.env.PLATFORM_KEY_ID || 'lablink-root-2026'
  };

  if (process.env.NODE_ENV !== 'test' && !process.env.VERCEL) {
    try {
      fs.mkdirSync(path.dirname(devKeyFile), { recursive: true });
      fs.writeFileSync(devKeyFile, JSON.stringify(generated, null, 2), 'utf8');
    } catch {
      // Ignore filesystem write issues cleanly
    }
  }

  globalState.__lablinksKeyPair = generated;
  return generated;
}

/**
 * Ensures the active platform public key is stored in signing_keys for audit and key lookup.
 */
export async function ensureSigningKeyRegistered(db: DBClient): Promise<KeyPair> {
  const keys = getPlatformKeyPair();
  await db.query(
    `INSERT INTO signing_keys (key_id, algorithm, public_key_pem, is_active)
     VALUES ($1, 'Ed25519', $2, true)
     ON CONFLICT (key_id) DO UPDATE SET public_key_pem = EXCLUDED.public_key_pem`,
    [keys.keyId, keys.publicKeyPem]
  );
  return keys;
}

/**
 * Computes SHA-256 hash of a buffer or document string
 */
export function computeDocumentHash(content: Buffer | string): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}

/**
 * Signs a document hash using the platform Ed25519 private key
 */
export function signDocumentHash(hashHex: string): { signatureHex: string; keyId: string; algorithm: string } {
  const keys = getPlatformKeyPair();
  const signature = crypto.sign(null, Buffer.from(hashHex, 'hex'), keys.privateKeyPem);
  return {
    signatureHex: signature.toString('hex'),
    keyId: keys.keyId,
    algorithm: 'Ed25519'
  };
}

/**
 * Verifies an Ed25519 signature against the document hash and public key
 */
export function verifyDocumentSignature(hashHex: string, signatureHex: string, publicKeyPem?: string): boolean {
  const pubKey = publicKeyPem || getPlatformKeyPair().publicKeyPem;
  try {
    return crypto.verify(
      null,
      Buffer.from(hashHex, 'hex'),
      pubKey,
      Buffer.from(signatureHex, 'hex')
    );
  } catch {
    return false;
  }
}

/**
 * Generates an unguessable cryptographically secure token for verification URL
 */
export function generateVerificationToken(): string {
  return 'v1_' + crypto.randomBytes(24).toString('base64url');
}

/**
 * Generates QR code Data URL for verification link using brand violet palette
 */
export async function generateVerificationQRCode(verifyUrl: string): Promise<string> {
  return await QRCode.toDataURL(verifyUrl, {
    errorCorrectionLevel: 'M',
    margin: 2,
    width: 256,
    color: {
      dark: '#512C7A',
      light: '#FFFFFF'
    }
  });
}

/**
 * Masks patient name for public verification page (e.g. "Olumide Adeyemi" -> "O. A.")
 * Strictly avoids leaking Protected Health Information (PHI) to unauthorized scanners.
 */
export function maskPatientName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'P.';
  if (parts.length === 1) {
    return parts[0][0].toUpperCase() + '.';
  }
  return parts.map(p => p[0].toUpperCase() + '.').join(' ');
}
