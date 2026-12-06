import Link from 'next/link';
import { analyticsReportSchema, cardListSchema } from '@vcard/contracts';
import { MetricTiles } from '../../components/analytics/report';
import { privateData, requireOwner } from '../../lib/server-api';
export const dynamic = 'force-dynamic';
export default async function Overview() {
  const owner = await requireOwner('/dashboard');
  const [report, cards] = await Promise.all([
    privateData('/analytics/overview', analyticsReportSchema, '/dashboard'),
    privateData('/cards?pageSize=6&sort=updated', cardListSchema, '/dashboard'),
  ]);
  return (
    <main id="main-content" className="page-content">
      <p className="eyebrow">Workspace overview</p>
      <h1>Welcome, {owner.account.displayName}</h1>
      <p className="page-intro">
        A workspace for your company, agency, organization or personal brand.
      </p>
      <MetricTiles report={report} />
      {cards.items.length > 0 && (
        <section className="panel dashboard-card-views">
          <div className="section-heading">
            <div>
              <h2>Card views & activity</h2>
              <p className="field-help">
                Rolling 30-day views, QR landings and .vcf contact downloads per
                card.
              </p>
            </div>
            <a className="text-link" href="/dashboard/analytics">
              Full analytics →
            </a>
          </div>
          <ul className="card-views-list">
            {cards.items.map((card) => (
              <li key={card.id} className="card-views-row">
                <div>
                  <a
                    className="text-link"
                    href={`/dashboard/cards/${card.id}/edit`}
                  >
                    {card.label}
                  </a>
                  <span className={`status-badge status-${card.status}`}>
                    {card.status}
                  </span>
                </div>
                <div className="card-views-counts">
                  <span>
                    <strong>{card.metrics?.pageViews ?? 0}</strong> views
                  </span>
                  <span>
                    <strong>{card.metrics?.qrVisits ?? 0}</strong> QR
                  </span>
                  <span>
                    <strong>{card.metrics?.downloads ?? 0}</strong> .vcf
                  </span>
                  <a
                    className="small-button"
                    href={`/dashboard/cards/${card.id}/analytics`}
                  >
                    Analytics
                  </a>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="panel overview-welcome">
        <span className="empty-symbol" aria-hidden="true">
          ◈
        </span>
        <h2>Your next connection starts here</h2>
        <p>
          Create, design and publish your cards, then follow real visitor
          activity from one private workspace.
        </p>
        <div className="inline-actions">
          <a className="text-link" href="/dashboard/cards">
            View all cards
          </a>
          <a className="text-link" href="/dashboard/analytics">
            Explore analytics →
          </a>
          <Link
            prefetch={false}
            className="button button-primary"
            href="/dashboard/cards/new"
          >
            Create card
          </Link>
          <Link
            prefetch={false}
            className="text-link"
            href="/dashboard/security"
          >
            View security activity →
          </Link>
        </div>
      </section>
      <div className="summary-grid">
        <section className="panel">
          <h2>Workspace preferences</h2>
          <dl className="detail-list">
            <div>
              <dt>Workspace</dt>
              <dd>{owner.workspace.name}</dd>
            </div>
            <div>
              <dt>Timezone</dt>
              <dd>{owner.workspace.timezone}</dd>
            </div>
            <div>
              <dt>Default locale</dt>
              <dd>{owner.workspace.locale}</dd>
            </div>
          </dl>
        </section>
        <section className="panel">
          <h2>Private by design</h2>
          <p className="muted">
            Only the owner can access this workspace. Review your active
            sessions and recent security events at any time.
          </p>
          <Link
            prefetch={false}
            className="text-link"
            href="/dashboard/security"
          >
            Manage security →
          </Link>
        </section>
      </div>
    </main>
  );
}
