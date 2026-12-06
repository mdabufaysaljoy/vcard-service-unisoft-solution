import { analyticsQuerySchema } from '@vcard/contracts';
import { requireOwner, privateRequest } from '../../../../lib/server-api';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  await requireOwner('/dashboard/analytics');
  const query = analyticsQuerySchema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  if (!query.success)
    return new Response('Invalid analytics filters.', { status: 400 });
  const search = new URLSearchParams(
    Object.entries(query.data)
      .filter((v): v is [string, string | number] => v[1] !== undefined)
      .map(([k, v]) => [k, String(v)]),
  );
  const response = await privateRequest(`/analytics/export?${search}`);
  const headers = {
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  if (!response.ok)
    return new Response(
      'Analytics export unavailable. Retry with a valid date range.',
      { status: response.status, headers },
    );
  return new Response(await response.arrayBuffer(), {
    headers: {
      ...headers,
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="card-analytics.csv"',
    },
  });
}
