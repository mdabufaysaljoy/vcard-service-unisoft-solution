import { expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../src/auth/password.js';
import { Limiter } from '../src/auth/limiter.js';
it('salts independently and verifies only the correct Unicode password', async () => {
  const password = 'a long Unicode password বাংলা';
  const [first, second] = await Promise.all([
    hashPassword(password),
    hashPassword(password),
  ]);
  expect(first).not.toBe(second);
  expect(first).not.toContain(password);
  expect(await verifyPassword(password, first)).toBe(true);
  expect(await verifyPassword('incorrect', first)).toBe(false);
  expect(
    await verifyPassword(password, 'scrypt-v1$1$8$2$invalid$invalid'),
  ).toBe(false);
});
it('limits independent keys and expires windows using the injected clock', () => {
  let now = 0;
  const limiter = new Limiter(() => now);
  limiter.take('first', 1, 1000);
  expect(() => limiter.take('first', 1, 1000)).toThrow('Too many requests');
  expect(() => limiter.take('second', 1, 1000)).not.toThrow();
  now = 1000;
  expect(() => limiter.take('first', 1, 1000)).not.toThrow();
});
