import { requireOwner } from '../../../lib/server-api';
import { loadAnalytics } from '../../../lib/analytics';
import { AnalyticsView } from '../../../components/analytics/report';
export default async function Analytics({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireOwner('/dashboard/analytics');
  const report = await loadAnalytics(
    await searchParams,
    '/dashboard/analytics',
  );
  return report ? (
    <AnalyticsView report={report} />
  ) : (
    <main id="main-content" className="page-content">
      <h1>Check analytics filters</h1>
      <p>
        Use valid dates, a report timezone and daily, weekly or monthly
        grouping.
      </p>
      <a className="text-link" href="/dashboard/analytics">
        Reset filters
      </a>
    </main>
  );
}
