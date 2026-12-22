// Hashing and checking secrets: login and board passwords (scrypt), token and session secrets (SHA-256).
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const hashSecret = (secret) => createHash('sha256').update(secret).digest('hex');

// Passwords: salted scrypt (node:crypto), stored as scrypt$N$r$p$salt$hash (base64url).
const SCRYPT = { N: 16384, r: 8, p: 1 };
export function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 32, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}
export function checkPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return false;
  const [kind, N, r, p, salt, hash] = stored.split('$');
  if (kind !== 'scrypt' || !hash) return false;
  const want = Buffer.from(hash, 'base64url');
  const got = scryptSync(password, Buffer.from(salt, 'base64url'), want.length, { N: Number(N), r: Number(r), p: Number(p) });
  return timingSafeEqual(got, want);
}
