import { BulkCards } from '../../../components/management/bulk';
import {
  templates,
  cardListSchema,
  cardQuerySchema,
  folderListSchema,
} from '@vcard/contracts';
import { privateData, requireOwner } from '../../../lib/server-api';
import { CardQrPreview } from '../../../components/cards/card-qr-preview';
import { CardActions } from '../../../components/cards/card-actions';
export const dynamic = 'force-dynamic';
export default async function Cards({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const owner = await requireOwner('/dashboard/cards');
  const params = await searchParams;
  const parsed = cardQuerySchema.safeParse(params);
  const query = parsed.success ? parsed.data : cardQuerySchema.parse({});
  const encode = (changes: Record<string, string>) =>
    new URLSearchParams({
      ...Object.fromEntries(
        Object.entries(query).map(([key, value]) => [key, String(value)]),
      ),
      ...changes,
    }).toString();
  const cards = await privateData(
    `/cards?${encode({})}`,
    cardListSchema,
    '/dashboard/cards',
  );
  const folders = await privateData(
    '/folders?pageSize=100',
    folderListSchema,
    '/dashboard/cards',
  );
  const date = (value: string) =>
    new Intl.DateTimeFormat(owner.workspace.locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: owner.workspace.timezone,
    }).format(new Date(value));
  return (
    <main id="main-content" className="page-content">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Your professional identities</p>
          <h1>Cards</h1>
          <p className="page-intro">
            Create and manage independent cards. Draft edits stay private until
            publication.
          </p>
        </div>
        <a className="button button-primary" href="/dashboard/cards/new">
          Create card
        </a>
      </div>
      {!parsed.success && (
        <p className="notice notice-error" role="alert">
          Some list options were invalid. Showing the default view.
        </p>
      )}
      <form
        className="panel card-filters"
        aria-label="Filter cards"
        method="GET"
      >
        <div className="field">
          <label htmlFor="card-search">Search cards</label>
          <input
            id="card-search"
            name="q"
            defaultValue={query.q}
            maxLength={2048}
            placeholder="Label, name, organization or URL"
          />
        </div>
        <div className="field">
          <label htmlFor="card-status">Status</label>
          <select id="card-status" name="status" defaultValue={query.status}>
            {['all', 'draft', 'published', 'unpublished', 'archived'].map(
              (value) => (
                <option key={value} value={value}>
                  {value === 'all'
                    ? 'All statuses'
                    : value[0]!.toUpperCase() + value.slice(1)}
                </option>
              ),
            )}
          </select>
        </div>
        <div className="field">
          <label htmlFor="card-template">Template</label>
          <select
            id="card-template"
            name="template"
            defaultValue={query.template}
          >
            <option value="all">All templates</option>
            {templates.map((t) => (
              <option key={t} value={t}>
                {t[0]!.toUpperCase() + t.slice(1)}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="card-folder">Folder</label>
          <select
            id="card-folder"
            name="folderId"
            defaultValue={query.folderId}
          >
            <option value="all">All folders</option>
            <option value="unassigned">Unassigned</option>
            {folders.items.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="card-sort">Sort by</label>
          <select id="card-sort" name="sort" defaultValue={query.sort}>
            <option value="updated">Recently updated</option>
            <option value="name">Card name</option>
          </select>
        </div>
        <input type="hidden" name="view" value={query.view} />
        <button className="button button-secondary" type="submit">
          Apply filters
        </button>
        <a className="text-link" href="/dashboard/cards">
          Clear
        </a>
      </form>
      {cards.items.length > 0 && (
        <BulkCards items={cards.items} folders={folders.items} />
      )}
      <div className="card-list-toolbar">
        <p>
          {cards.total} {cards.total === 1 ? 'card' : 'cards'}
        </p>
        <nav aria-label="Card presentation">
          <a
            className="small-button"
            aria-current={query.view === 'grid' ? 'page' : undefined}
            href={`?${encode({ view: 'grid' })}`}
          >
            Grid
          </a>
          <a
            className="small-button"
            aria-current={query.view === 'list' ? 'page' : undefined}
            href={`?${encode({ view: 'list' })}`}
          >
            List
          </a>
        </nav>
      </div>
      {cards.items.length ? (
        <div
          className={`card-collection card-collection-${query.view}`}
          role="list"
        >
          {cards.items.map((card) => (
            <article
              className="panel card-tile"
              key={card.id}
              role="listitem"
              aria-label={card.label}
            >
              <div
                className="card-thumbnail"
                style={{ borderTopColor: card.appearance.accent }}
                aria-hidden="true"
              >
                <span>
                  {(card.displayName || card.organization || card.label)
                    .slice(0, 1)
                    .toUpperCase()}
                </span>
                <p>
                  {card.displayName || card.organization || 'Unfinished draft'}
                </p>
                <small>{card.appearance.template}</small>
              </div>
              <div className="card-tile-body">
                <div className="section-heading">
                  <h2>
                    <a
                      className="text-link"
                      href={`/dashboard/cards/${card.id}/edit`}
                    >
                      {card.label}
                    </a>
                  </h2>
                  <span className={`status-badge status-${card.status}`}>
                    {card.status}
                  </span>
                </div>
                <p className="address-value">{card.shareUrl}</p>
                <p className="field-help">Updated {date(card.updatedAt)}</p>
                <div className="card-row-actions">
                  <a
                    className="button button-secondary"
                    href={`/dashboard/cards/${card.id}/edit`}
                  >
                    Edit card
                  </a>
                  <a
                    className="button button-secondary"
                    href={`/dashboard/cards/${card.id}/preview`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Private preview
                  </a>
                  {card.status === 'published' && (
                    <a
                      className="text-link"
                      href={card.stableUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open public card ↗
                    </a>
                  )}
                </div>
                <a
                  className="text-link"
                  href={`/dashboard/cards/${card.id}/qr`}
                >
                  QR design & downloads
                </a>
                <div className="card-metrics">
                  <span>
                    {card.metrics
                      ? `${card.metrics.pageViews} views · ${card.metrics.qrVisits} QR landings · ${card.metrics.downloads} contact requests`
                      : 'Metrics temporarily unavailable'}
                  </span>
                  <small>Rolling 30 days</small>
                </div>
                <a
                  className="text-link"
                  href={`/dashboard/cards/${card.id}/analytics`}
                >
                  View analytics →
                </a>
                <a
                  className="text-link"
                  href={`/dashboard/cards/${card.id}/access`}
                >
                  Access & tracking →
                </a>
                <CardQrPreview id={card.id} />
                <CardActions
                  id={card.id}
                  revision={card.revision}
                  status={card.status}
                />
              </div>
            </article>
          ))}
        </div>
      ) : (
        <section className="panel empty-workspace">
          <h2>
            {query.q || query.status !== 'all'
              ? 'No matching cards'
              : 'No cards yet'}
          </h2>
          <p>
            {query.q || query.status !== 'all'
              ? 'Try a different search or clear the filters.'
              : 'Create your first card. It stays private until you choose to publish it.'}
          </p>
        </section>
      )}
      <nav className="pagination" aria-label="Card list pages">
        {query.page > 1 && (
          <a
            className="button button-secondary"
            href={`?${encode({ page: String(query.page - 1) })}`}
          >
            Previous page
          </a>
        )}
        <span>Page {query.page}</span>
        {query.page * query.pageSize < cards.total && (
          <a
            className="button button-secondary"
            href={`?${encode({ page: String(query.page + 1) })}`}
          >
            Next page
          </a>
        )}
      </nav>
    </main>
  );
}
