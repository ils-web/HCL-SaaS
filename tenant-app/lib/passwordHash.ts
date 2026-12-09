import { randomBytes, scryptSync, timingSafeEqual } from 'crypto';

const SCRYPT_PREFIX = 'scrypt$';
const KEY_LEN = 64;

export function isPasswordHashed(stored: string | null | undefined): boolean {
  return typeof stored === 'string' && stored.startsWith(SCRYPT_PREFIX);
}

export function hashPassword(plain: string): string {
  const clean = String(plain || '');
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(clean, salt, KEY_LEN).toString('hex');
  return `${SCRYPT_PREFIX}${salt}$${derived}`;
}

export function verifyPassword(plain: string, stored: string | null | undefined): boolean {
  if (!plain || !stored) return false;
  const candidate = String(plain);
  const saved = String(stored);

  if (isPasswordHashed(saved)) {
    const parts = saved.split('$');
    if (parts.length !== 3) return false;
    const [, salt, hashHex] = parts;
    if (!salt || !hashHex) return false;
    try {
      const expected = Buffer.from(hashHex, 'hex');
      const actual = scryptSync(candidate, salt, expected.length);
      return expected.length === actual.length && timingSafeEqual(expected, actual);
    } catch {
      return false;
    }
  }

  // Legacy plaintext compatibility during zero-downtime migration
  const a = Buffer.from(candidate, 'utf8');
  const b = Buffer.from(saved, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}
