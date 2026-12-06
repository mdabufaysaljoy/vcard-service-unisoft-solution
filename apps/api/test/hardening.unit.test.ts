import { afterEach, expect, it, vi } from 'vitest';
import { opaqueCookie } from '../src/auth/cookies.js';
import { boundedFetch } from '../../web/lib/bounded-fetch.js';
afterEach(() => vi.unstubAllGlobals());
it('rejects duplicate, escaped and malformed opaque cookies without accepting a valid prefix', () => {
  const token = 'a'.repeat(43);
  expect(opaqueCookie(`other=x; vcard_access=${token}`, 'vcard_access')).toBe(
    token,
  );
  for (const value of [
    undefined,
    `vcard_access=${token}; vcard_access=${token}`,
    `vcard_access=${token}; vcard_access=bad`,
    `vcard_access=%61${token}`,
    `vcard_access=${token}=`,
    `vcard_access="${token}"`,
  ])
    expect(opaqueCookie(value, 'vcard_access')).toBeNull();
  expect(
    opaqueCookie(
      `vcard_access=${token}; __Host-vcard_access=bad`,
      '__Host-vcard_access',
    ),
  ).toBeNull();
});
it('bounds a stalled fetch and never automatically repeats an uncertain mutation', async () => {
  const fetcher = vi.fn(
    (_input: RequestInfo | URL, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal!.addEventListener(
          'abort',
          () => reject(init.signal!.reason),
          { once: true },
        );
      }),
  );
  vi.stubGlobal('fetch', fetcher);
  await expect(
    boundedFetch('https://example.test', { method: 'POST' }, 15),
  ).rejects.toThrow('Check the saved state');
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it('preserves explicit caller cancellation instead of replacing it with a timeout', async () => {
  const controller = new AbortController();
  vi.stubGlobal(
    'fetch',
    (_input: RequestInfo | URL, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal!.addEventListener(
          'abort',
          () => reject(init.signal!.reason),
          { once: true },
        );
      }),
  );
  const reason = new Error('cancelled by caller');
  const pending = boundedFetch(
    'https://example.test',
    { signal: controller.signal },
    1000,
  );
  controller.abort(reason);
  await expect(pending).rejects.toBe(reason);
});
