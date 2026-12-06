import { AnalyticsRefresh } from '../../components/analytics/refresh';
import { BrandMark } from '../../components/workspace-icon';
import type { ReactNode } from 'react';
import { readOwner } from '../../lib/server-api';
import { DashboardNav } from '../../components/dashboard-nav';
import { SessionAction } from '../../components/session-action';
export const dynamic = 'force-dynamic';
export default async function DashboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  const owner = await readOwner();
  // Each page authenticates itself; an anonymous layout must not race its return-path redirect.
  if (!owner) return children;
  return (
    <div className="dashboard-shell">
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>
      <aside className="sidebar">
        <div className="brand-mark" aria-hidden="true">
          <BrandMark />
        </div>
        <p className="brand-name">{owner.workspace.appName}</p>
        <p className="workspace-label">Private workspace</p>
        <div className="desktop-nav">
          <DashboardNav />
        </div>
        <details className="mobile-menu">
          <summary>Workspace menu</summary>
          <DashboardNav />
        </details>
        <div className="sidebar-owner">
          <p>{owner.account.displayName}</p>
          <span>Owner</span>
          <SessionAction />
        </div>
      </aside>
      <div className="dashboard-main">
        <AnalyticsRefresh />
        <header className="workspace-header">
          <span>{owner.workspace.name}</span>
          <span className="workspace-badge">Business workspace</span>
        </header>
        {children}
      </div>
    </div>
  );
}
