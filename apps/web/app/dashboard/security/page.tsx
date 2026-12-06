import Link from 'next/link';
import {
  auditResponseSchema,
  sessionsResponseSchema,
  auditActions,
} from '@vcard/contracts';
import { privateData, requireOwner } from '../../../lib/server-api';
import { SessionAction } from '../../../components/session-action';
const labels: Record<(typeof auditActions)[number], string> = {
  'auth.register': 'Account created',
  'account.recovery': 'Administrative account recovery',
  'system.restore': 'Backup restored; sessions revoked',
  'folder.create': 'Folder created',
  'folder.update': 'Folder renamed',
  'folder.delete': 'Folder removed; cards preserved',
  'preset.create': 'Design preset saved',
  'preset.update': 'Design preset renamed',
  'preset.duplicate': 'Design preset duplicated',
  'preset.apply': 'Design preset applied',
  'preset.delete': 'Design preset deleted',
  'media.rename': 'Image renamed',
  'media.trash': 'Unreferenced image trashed',
  'media.restore': 'Image restored',
  'media.purge': 'Image permanently cleaned up',
  'bulk.move': 'Card moved',
  'bulk.archive': 'Cards archived',
  'bulk.export': 'Cards exported',
  'import.create': 'CSV draft import committed',
  'domain.create': 'Vanity domain added',
  'domain.verify': 'Domain verification checked',
  'domain.activate': 'Verified domain activated',
  'domain.suspend': 'Domain suspended',
  'domain.detach': 'Domain detached',
  'access.policy.update': 'Card access policy changed',
  'access.scans.reset': 'Card QR visit allowance reset',
  'access.status.change': 'Card publication status changed',
  'analytics.reset': 'Analytics reset',
  'owner.bootstrap': 'Owner created',
  'owner.recovery': 'Administrative password recovery',
  'auth.login.success': 'Signed in',
  'auth.login.failure': 'Unsuccessful sign-in attempt',
  'auth.logout': 'Signed out',
  'auth.password.change': 'Password changed',
  'auth.sessions.revoke': 'All sessions signed out',
  'account.update': 'Account details updated',
  'workspace.update': 'Workspace preferences updated',
};
export default async function Security({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; cursor?: string }>;
}) {
  const owner = await requireOwner('/dashboard/security');
  const parameters = await searchParams;
  const raw = parameters.page;
  const cursor =
    parameters.cursor && /^[A-Za-z0-9_-]{1,200}$/.test(parameters.cursor)
      ? parameters.cursor
      : undefined;
  const page = raw && /^[1-9]\d{0,3}$/.test(raw) ? Number(raw) : 1;
  const [events, sessions] = await Promise.all([
    privateData(
      `/audit-events?page=${page}&pageSize=20${cursor ? `&cursor=${cursor}` : ''}`,
      auditResponseSchema,
      '/dashboard/security',
    ),
    privateData(
      '/auth/sessions',
      sessionsResponseSchema,
      '/dashboard/security',
    ),
  ]);
  const date = (value: string) =>
    new Intl.DateTimeFormat(owner.workspace.locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: owner.workspace.timezone,
    }).format(new Date(value));
  return (
    <main id="main-content" className="page-content">
      <p className="eyebrow">Stay in control</p>
      <h1>Security & sessions</h1>
      <p className="page-intro">
        Review access to your workspace. Times shown in{' '}
        {owner.workspace.timezone}.
      </p>
      <section className="panel">
        <div className="section-heading">
          <div>
            <h2>Active sessions</h2>
            <p className="muted">
              Up to 100 most recent active sessions. Sign out all sessions if
              you no longer recognize an access.
            </p>
          </div>
          <SessionAction revokeAll />
        </div>
        <ul className="session-list">
          {sessions.items.map((session) => (
            <li key={session.id}>
              <div>
                <strong>
                  {session.current ? 'This session' : 'Another session'}
                </strong>
                <p>Started {date(session.createdAt)}</p>
              </div>
              <div>
                <p>Last active {date(session.lastSeenAt)}</p>
                <p>Expires {date(session.expiresAt)}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section className="panel">
        <h2>Security activity</h2>
        <p className="muted">
          Recent account and workspace events. Records are retained for up to
          365 days.
        </p>
        {events.items.length ? (
          <ol className="audit-list">
            {events.items.map((event) => (
              <li key={event.id}>
                <span
                  className={
                    event.action === 'auth.login.failure'
                      ? 'audit-dot audit-warning'
                      : 'audit-dot'
                  }
                  aria-hidden="true"
                />
                <div>
                  <strong>{labels[event.action]}</strong>
                  <p>
                    {event.resourceId && (
                      <span>Resource {event.resourceId} · </span>
                    )}
                    <time dateTime={event.occurredAt}>
                      {date(event.occurredAt)}
                    </time>
                  </p>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="notice">No security events on this page.</p>
        )}
        <nav aria-label="Security activity pages" className="pagination">
          {(page > 1 || cursor) && (
            <Link
              className="button button-secondary"
              href="/dashboard/security"
              prefetch={false}
            >
              First page
            </Link>
          )}
          <span>
            Page {page} · {events.total} events
          </span>
          {events.nextCursor && (
            <Link
              className="button button-secondary"
              href={`/dashboard/security?page=${page + 1}&cursor=${events.nextCursor}`}
              prefetch={false}
            >
              Next page
            </Link>
          )}
        </nav>
      </section>
    </main>
  );
}
