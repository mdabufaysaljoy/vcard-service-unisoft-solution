import 'server-only';
import { boundedFetch } from './bounded-fetch';
import { cookies, headers as requestHeaders } from 'next/headers';
import { parseWebEnvironment } from '@vcard/contracts';
import { requirePrimaryHost } from './server-api';
export async function publicContactDownload(
  kind: 'cards' | 'aliases',
  id: string,
  method: string = 'GET',
) {
  await requirePrimaryHost();
  const headers = {
    'Cache-Control': 'private, no-store, max-age=0',
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Content-Type-Options': 'nosniff',
  };
  try {
    const env = parseWebEnvironment(process.env);
    const incoming = await requestHeaders();
    const permitted = (await cookies())
      .getAll()
      .filter(
        (c) =>
          c.name === 'vcard_access' ||
          c.name === '__Host-vcard_access' ||
          c.name === 'vcard_visitor' ||
          c.name === 'vcard_session' ||
          c.name === '__Host-vcard_session',
      )
      .filter((c) => /^[A-Za-z0-9_-]{43}$/.test(c.value))
      .map((c) => `${c.name}=${c.value}`)
      .join('; ');
    const response = await boundedFetch(
      `${env.INTERNAL_API_URL}/api/v1/public/${kind}/${encodeURIComponent(id)}/contact.vcf`,
      {
        cache: 'no-store',
        method: method === 'HEAD' ? 'HEAD' : 'GET',
        headers: {
          Cookie: permitted,
          'User-Agent': incoming.get('user-agent') ?? '',
          Purpose: incoming.get('purpose') ?? '',
          'Sec-Purpose': incoming.get('sec-purpose') ?? '',
          ...(incoming.get('x-moz') ? { 'X-Moz': incoming.get('x-moz')! } : {}),
        },
      },
    );
    if (!response.ok)
      return new Response(
        response.status === 404
          ? 'Card unavailable.'
          : 'Contact download unavailable. Please retry shortly.',
        { status: response.status, headers },
      );
    return new Response(
      method === 'HEAD' ? null : await response.arrayBuffer(),
      {
        headers: {
          ...headers,
          'Content-Type': 'text/vcard; charset=utf-8',
          'Content-Disposition':
            response.headers.get('Content-Disposition') ??
            'attachment; filename="contact.vcf"',
        },
      },
    );
  } catch {
    return new Response(
      'Contact download temporarily unavailable. Please retry shortly.',
      { status: 503, headers },
    );
  }
}
