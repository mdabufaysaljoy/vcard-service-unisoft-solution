import 'server-only';
import { boundedFetch } from './bounded-fetch';
import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import {
  ownerSchema,
  parseWebEnvironment,
  safeReturnPath,
} from '@vcard/contracts';
import type { ZodType } from 'zod';

function config() {
  return parseWebEnvironment(process.env);
}
export async function requirePrimaryHost() {
  const host = (await headers()).get('host');
  if (host !== new URL(config().PUBLIC_BASE_URL).host) notFound();
}
export async function privateRequest(path: string) {
  await requirePrimaryHost();
  const env = config();
  const name =
    env.NODE_ENV === 'production' ? '__Host-vcard_session' : 'vcard_session';
  const token = (await cookies()).get(name)?.value;
  return boundedFetch(`${env.INTERNAL_API_URL}/api/v1${path}`, {
    headers:
      token && /^[A-Za-z0-9_-]{43}$/.test(token)
        ? { Cookie: `${name}=${token}` }
        : {},
    cache: 'no-store',
  });
}
export const readOwner = cache(async () => {
  const response = await privateRequest('/auth/me');
  if (response.status === 401) return null;
  if (!response.ok)
    throw new Error('Owner service is temporarily unavailable.');
  return ownerSchema.parse(await response.json());
});
export async function requireOwner(path: string) {
  const owner = await readOwner();
  if (!owner)
    redirect(`/login?next=${encodeURIComponent(safeReturnPath(path))}`);
  return owner;
}
export async function privateData<T>(
  path: string,
  schema: ZodType<T>,
  returnPath: string,
): Promise<T> {
  const response = await privateRequest(path);
  if (response.status === 401)
    redirect(`/login?next=${encodeURIComponent(safeReturnPath(returnPath))}`);
  if (response.status === 404) notFound();
  if (!response.ok)
    throw new Error('Could not load workspace data. Try again.');
  return schema.parse(await response.json());
}
