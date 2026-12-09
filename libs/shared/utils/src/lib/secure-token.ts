import { createHash, randomBytes } from 'crypto';

/** SHA-256 hex digest of a raw token; only the hash is ever stored. */
export function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

/** 256-bit random token, URL-safe. */
export function generateRawToken(): string {
  return randomBytes(32).toString('base64url');
}
