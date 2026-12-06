import { cardSchema } from '@vcard/contracts';
import { requireOwner, privateData } from '../../../../../lib/server-api';
import { loadAnalytics } from '../../../../../lib/analytics';
import { AnalyticsView } from '../../../../../components/analytics/report';
export default async function CardAnalytics({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params,
    path = `/dashboard/cards/${id}/analytics`;
  await requireOwner(path);
  const card = await privateData(
    `/cards/${encodeURIComponent(id)}`,
    cardSchema,
    path,
  );
  const report = await loadAnalytics(await searchParams, path, id);
  return report ? (
    <AnalyticsView
      report={report}
      cardId={id}
      title={`${card.label} · Analytics`}
    />
  ) : (
    <main id="main-content" className="page-content">
      <h1>Check analytics filters</h1>
      <a className="text-link" href={path}>
        Reset filters
      </a>
    </main>
  );
}
