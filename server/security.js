import crypto from 'node:crypto';

export function makeCode(bytes = 5) {
  return crypto.randomBytes(bytes).toString('hex').toUpperCase();
}

export function hashCode(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export function safeEqualHash(candidate, expectedHash) {
  if (!candidate || !expectedHash) return false;
  const a = Buffer.from(hashCode(candidate), 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function id() {
  return crypto.randomUUID();
}
