import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';

const cost = { N: 65536, r: 8, p: 2, maxmem: 128 * 1024 * 1024 };
function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, cost, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}
/** OWASP scrypt profile: 64 MiB, N=2^16, r=8, p=2; versioned, independently salted. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return `scrypt-v1$65536$8$2$${salt.toString('base64url')}$${key.toString('base64url')}`;
}
export async function verifyPassword(
  password: string,
  encoded: string,
): Promise<boolean> {
  const fields = encoded.split('$');
  if (
    fields.length !== 6 ||
    fields.slice(0, 4).join('$') !== 'scrypt-v1$65536$8$2'
  )
    return false;
  const salt = Buffer.from(fields[4] ?? '', 'base64url');
  const expected = Buffer.from(fields[5] ?? '', 'base64url');
  if (salt.length !== 16 || expected.length !== 64) return false;
  return timingSafeEqual(await derive(password, salt), expected);
}
export function opaqueToken(): string {
  return randomBytes(32).toString('base64url');
}
export function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
