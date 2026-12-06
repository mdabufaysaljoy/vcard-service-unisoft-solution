import type { AnalyticsReport } from '@vcard/contracts';
import { AnalyticsReset } from './reset';
export function MetricTiles({ report }: { report: AnalyticsReport }) {
  const fields = [
    ['pageViews', 'Page views'],
    ['qrVisits', 'QR landings'],
    ['uniqueVisitors', 'Daily unique estimates'],
    ['downloads', 'Contact requests'],
    ['clicks', 'Action clicks'],
  ] as const;
  return (
    <div className="metric-grid">
      {fields.map(([field, label]) => (
        <section className="metric-tile" key={field}>
          <p>{label}</p>
          <strong>{report.totals[field].toLocaleString('en')}</strong>
          <span>
            {report.previous[field]
              ? `${Math.round(((report.totals[field] - report.previous[field]) / report.previous[field]) * 100)}% vs prior period`
              : 'No previous-period data'}
          </span>
        </section>
      ))}
    </div>
  );
}
export function AnalyticsView({
  report,
  cardId,
  title = 'Analytics',
}: {
  report: AnalyticsReport;
  cardId?: string;
  title?: string;
}) {
  const query = new URLSearchParams({
    from: report.range.from,
    to: report.range.to,
    timezone: report.range.timezone,
    bucket: report.range.bucket,
    ...(cardId ? { cardId } : {}),
  });
  const maximum = Math.max(1, ...report.series.map((v) => v.pageViews));
  return (
    <main id="main-content" className="page-content analytics-page">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Understand your connections</p>
          <h1>{title}</h1>
          <p className="page-intro">
            Real first-party activity. No contact details or raw IP addresses.
          </p>
        </div>
        <a
          className="button button-secondary"
          href={`/dashboard/analytics/export?${query}`}
        >
          Download analytics CSV
        </a>
      </div>
      <form
        className="panel analytics-filters"
        method="GET"
        aria-label="Filter analytics"
      >
        <div className="field">
          <label htmlFor="analytics-from">From date</label>
          <input
            id="analytics-from"
            name="from"
            type="date"
            defaultValue={report.range.from}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="analytics-to">To date</label>
          <input
            id="analytics-to"
            name="to"
            type="date"
            defaultValue={report.range.to}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="analytics-timezone">Report timezone</label>
          <input
            id="analytics-timezone"
            name="timezone"
            defaultValue={report.range.timezone}
            required
            maxLength={100}
          />
        </div>
        <div className="field">
          <label htmlFor="analytics-bucket">Group by</label>
          <select
            id="analytics-bucket"
            name="bucket"
            defaultValue={report.range.bucket}
          >
            <option value="day">Daily</option>
            <option value="week">Weekly</option>
            <option value="month">Monthly</option>
          </select>
        </div>
        <button className="button button-primary">
          Apply analytics filters
        </button>
      </form>
      <p className="field-help analytics-period">
        {report.range.from}–{report.range.to} · {report.range.timezone} ·
        compared with {report.range.previousFrom}–{report.range.previousTo}
      </p>
      <MetricTiles report={report} />
      {!report.totals.pageViews &&
        !report.totals.downloads &&
        !report.totals.clicks && (
          <section className="panel empty-workspace">
            <h2>No activity in this period</h2>
            <p>
              Share a published card with a visitor to begin. Private previews,
              detected bots and prefetches are excluded.
            </p>
          </section>
        )}
      <section className="panel">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Activity over time</p>
            <h2>Accepted page views</h2>
          </div>
          <span className="workspace-badge">{report.range.bucket} buckets</span>
        </div>
        <svg
          className="analytics-chart"
          viewBox="0 0 800 200"
          role="img"
          aria-labelledby="trend-title trend-description"
        >
          <title id="trend-title">
            {`Accepted page views by ${report.range.bucket}`}
          </title>
          <desc id="trend-description">
            Exact counts and dates are available in the following table. Empty
            periods are shown as zero.
          </desc>
          <line
            x1="0"
            x2="800"
            y1="180"
            y2="180"
            stroke="currentColor"
            opacity=".15"
          />
          {report.series.map((v, i) => (
            <rect
              key={v.date}
              x={(i * 800) / report.series.length + 1}
              y={180 - (v.pageViews / maximum) * 165}
              width={Math.max(1, 800 / report.series.length - 2)}
              height={(v.pageViews / maximum) * 165}
              rx="2"
              fill="#4f46e5"
            >
              <title>{`${v.date}: ${v.pageViews} page views`}</title>
            </rect>
          ))}
        </svg>
        <details className="analytics-data">
          <summary>View accessible trend table</summary>
          <div
            className="table-scroll"
            tabIndex={0}
            role="region"
            aria-label="Analytics trend data"
          >
            <table>
              <caption>
                Activity in {report.range.timezone}; first-seen visitor
                estimates use UTC days.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Page views</th>
                  <th scope="col">QR landings</th>
                  <th scope="col">Daily unique estimates</th>
                  <th scope="col">Contact requests</th>
                  <th scope="col">Clicks</th>
                </tr>
              </thead>
              <tbody>
                {report.series.map((v) => (
                  <tr key={v.date}>
                    <th scope="row">{v.date}</th>
                    <td>{v.pageViews}</td>
                    <td>{v.qrVisits}</td>
                    <td>{v.uniqueVisitors}</td>
                    <td>{v.downloads}</td>
                    <td>{v.clicks}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>
      <div className="analytics-breakdowns">
        {(
          [
            ['sources', 'Landing sources'],
            ['devices', 'Devices'],
            ['browsers', 'Browsers'],
            ['systems', 'Operating systems'],
            ['actions', 'Action intent'],
          ] as const
        ).map(([key, label]) => (
          <section className="panel" key={key}>
            <h2>{label}</h2>
            {report[key].length ? (
              <dl className="breakdown-list">
                {report[key].map((item) => (
                  <div key={item.label}>
                    <dt>{item.label.replaceAll('_', ' ')}</dt>
                    <dd>{item.count}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="muted">No data available</p>
            )}
          </section>
        ))}
        <section className="panel">
          <h2>Location</h2>
          <p className="muted">
            Country and region are unavailable. No geolocation provider is
            configured and raw IP addresses are not stored.
          </p>
        </section>
      </div>
      <section className="panel analytics-definitions">
        <h2>What these numbers mean</h2>
        <p>
          A page view is one accepted visible browser visit per card in a
          30-minute window. Refreshing or following an alias within the same
          visit does not add another view. QR landings are visits beginning at
          /q/; a camera scan that never opens the URL cannot be counted.
        </p>
        <p>
          Daily unique estimates sum first-seen browser/card/UTC-day counts, not
          identified people or deduplicated people across days/cards. Visits
          without JavaScript, private previews, detected bots and prefetches are
          excluded. Contact requests and clicks record intent, not completed
          imports, calls or emails.
        </p>
        <p>
          Raw event retention: {report.retention.rawDays} days. Aggregate
          retention: {report.retention.aggregateDays} days. Device/browser
          categories are coarse; no third-party tracking is loaded.
        </p>
        <AnalyticsReset cardId={cardId} />
      </section>
    </main>
  );
}
