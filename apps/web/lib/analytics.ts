import 'server-only';
import { analyticsQuerySchema, analyticsReportSchema } from '@vcard/contracts';
import { privateData } from './server-api';
export async function loadAnalytics(
  params: Record<string, string | string[] | undefined>,
  returnPath: string,
  cardId?: string,
) {
  const query = analyticsQuerySchema.safeParse(params);
  if (!query.success) return null;
  const search = new URLSearchParams(
    Object.entries(query.data)
      .filter((v): v is [string, string | number] => v[1] !== undefined)
      .map(([k, v]) => [k, String(v)]),
  );
  return privateData(
    `${cardId ? `/analytics/cards/${cardId}` : '/analytics/overview'}?${search}`,
    analyticsReportSchema,
    returnPath,
  );
}
