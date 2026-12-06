import { headers } from 'next/headers';
import { parseWebEnvironment, domainHostSchema } from '@vcard/contracts';
export const dynamic = 'force-dynamic';
export async function GET() {
  const env = parseWebEnvironment(process.env),
    incoming = await headers(),
    host = incoming.get('host') ?? '',
    path = incoming.get('x-vcard-vanity-path') ?? '';
  const safe = {
    'Cache-Control': 'private, no-store, max-age=0',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  };
  if (
    host === new URL(env.PUBLIC_BASE_URL).host ||
    !domainHostSchema.safeParse(host).success ||
    !path
  )
    return new Response('Not found.', { status: 404, headers: safe });
  try {
    const url = new URL('/api/v1/public/domain-route', env.INTERNAL_API_URL);
    url.searchParams.set('host', host);
    url.searchParams.set('path', path);
    const response = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok)
      return new Response(
        response.status === 503 ? 'Temporarily unavailable.' : 'Not found.',
        { status: response.status === 503 ? 503 : 404, headers: safe },
      );
    const route = await response.json();
    if (
      route.kind === 'proof' &&
      path === '/.well-known/vcard-domain' &&
      typeof route.proof === 'string'
    )
      return new Response(route.proof, {
        headers: { ...safe, 'Content-Type': 'text/plain; charset=utf-8' },
      });
    if (
      route.kind === 'redirect' &&
      typeof route.location === 'string' &&
      new URL(route.location).origin === new URL(env.PUBLIC_BASE_URL).origin
    )
      return new Response(null, {
        status: 307,
        headers: { ...safe, Location: route.location },
      });
    return new Response('Not found.', { status: 404, headers: safe });
  } catch {
    return new Response('Temporarily unavailable.', {
      status: 503,
      headers: safe,
    });
  }
}
