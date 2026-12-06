import { NextResponse, type NextRequest } from 'next/server';

/** Host boundary and per-response CSP; authentication remains in pages and the API. */
export async function proxy(request: NextRequest) {
  const origin = process.env.PUBLIC_BASE_URL;
  if (!origin) return new NextResponse('Not found.', { status: 404 });
  if (request.headers.get('host') !== new URL(origin).host) {
    if (!['GET', 'HEAD'].includes(request.method))
      return new NextResponse('Not found.', {
        status: 404,
        headers: { 'Cache-Control': 'no-store' },
      });
    const headers = new Headers(request.headers);
    headers.set('x-vcard-vanity-path', request.nextUrl.pathname);
    const target = new URL('/vanity-route', request.url);
    target.search = '';
    // A route handler emits the absolute Location without Proxy's relative-URL conversion.
    return NextResponse.rewrite(target, { request: { headers } });
  }
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const isDev = process.env.NODE_ENV !== 'production';
  const tracking = /^\/q\/[A-Za-z0-9_-]{22}\/tracking-frame$/.test(
    request.nextUrl.pathname,
  );
  const csp = tracking
    ? `default-src 'none'; sandbox allow-scripts; script-src 'nonce-${nonce}' https://www.googletagmanager.com https://connect.facebook.net; connect-src https://www.google-analytics.com https://region1.google-analytics.com https://www.facebook.com; img-src https://www.google-analytics.com https://www.facebook.com; base-uri 'none'; form-action 'none'; frame-src 'none'; frame-ancestors 'self'`
    : `default-src 'self'; script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'${isDev ? ' ws: wss:' : ''}; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; frame-src 'self' https://maps.google.com https://www.google.com`;
  const headers = new Headers(request.headers);
  headers.set('Content-Security-Policy', csp);
  headers.set('x-nonce', nonce);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', csp);
  response.headers.set('Cache-Control', 'private, no-store, max-age=0');
  return response;
}
export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
