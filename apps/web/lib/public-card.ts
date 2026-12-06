import 'server-only';
import { boundedFetch } from './bounded-fetch';
import { cookies } from 'next/headers';
import { cache } from 'react';
import { notFound } from 'next/navigation';
import {
  parseWebEnvironment,
  publicCardSchema,
  accessStateSchema,
  trackingStateSchema,
} from '@vcard/contracts';
import { requirePrimaryHost } from './server-api';
export async function publicCookie() {
  return (await cookies())
    .getAll()
    .filter(
      (c) =>
        ['vcard_access', '__Host-vcard_access'].includes(c.name) &&
        /^[A-Za-z0-9_-]{43}$/.test(c.value),
    )
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
}
export const loadPublicCard = cache(
  async (kind: 'cards' | 'aliases', id: string) => {
    await requirePrimaryHost();
    const env = parseWebEnvironment(process.env);
    const headers = { Cookie: await publicCookie() };
    const response = await boundedFetch(
      `${env.INTERNAL_API_URL}/api/v1/public/${kind}/${encodeURIComponent(id)}`,
      { cache: 'no-store', headers },
    );
    if (response.status === 404) notFound();
    if ([401, 403, 409].includes(response.status)) {
      const state = await boundedFetch(
        `${env.INTERNAL_API_URL}/api/v1/public/${kind}/${encodeURIComponent(id)}/state`,
        { cache: 'no-store', headers },
      );
      if (state.status === 404) notFound();
      if (!state.ok) throw new Error('Card temporarily unavailable.');
      return { gate: accessStateSchema.parse(await state.json()) };
    }
    if (!response.ok) throw new Error('Card temporarily unavailable.');
    return publicCardSchema.parse(await response.json());
  },
);
export function publicMetadata(
  card: Awaited<ReturnType<typeof loadPublicCard>>,
) {
  if ('gate' in card)
    return { title: 'Business card', robots: { index: false, follow: false } };
  const profile = card.content.profile;
  const title =
    profile?.displayName.trim() ||
    [card.content.professional.firstName, card.content.professional.lastName]
      .filter(Boolean)
      .join(' ') ||
    profile?.organization.trim() ||
    'Business card';
  return {
    title,
    description: 'Digital business card.',
    robots: { index: false, follow: false },
    alternates: {
      canonical: `${new URL(parseWebEnvironment(process.env).PUBLIC_BASE_URL).origin}/q/${card.publicId}`,
    },
  };
}

/** Optional local config failure never prevents permitted card delivery. */
export async function loadOptionalTracking(publicId: string) {
  try {
    const env = parseWebEnvironment(process.env);
    const response = await boundedFetch(
      `${env.INTERNAL_API_URL}/api/v1/public/cards/${publicId}/tracking`,
      {
        cache: 'no-store',
        headers: { Cookie: await publicCookie() },
        signal: AbortSignal.timeout(1500),
      },
    );
    return response.ok
      ? trackingStateSchema.parse(await response.json())
      : null;
  } catch {
    return null;
  }
}
