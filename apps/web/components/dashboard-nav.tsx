'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { WorkspaceIcon } from './workspace-icon';
const routes = [
  ['/dashboard', 'Overview', 'overview'],
  ['/dashboard/cards', 'Cards', 'cards'],
  ['/dashboard/analytics', 'Analytics', 'analytics'],
  ['/dashboard/folders', 'Folders', 'folders'],
  ['/dashboard/templates', 'Presets', 'presets'],
  ['/dashboard/media', 'Media', 'media'],
  ['/dashboard/import', 'CSV import', 'import'],
  ['/dashboard/domains', 'Domains', 'domains'],
  ['/dashboard/settings', 'Settings', 'settings'],
  ['/dashboard/security', 'Security', 'security'],
] as const;
export function DashboardNav() {
  const path = usePathname();
  return (
    <nav aria-label="Workspace navigation" className="workspace-nav">
      {routes.map(([href, label, icon]) => (
        <Link
          key={href}
          href={href}
          prefetch={false}
          aria-current={
            path === href ||
            (href === '/dashboard/cards' &&
              path.startsWith('/dashboard/cards/'))
              ? 'page'
              : undefined
          }
        >
          <span className="nav-icon" aria-hidden="true">
            <WorkspaceIcon name={icon} />
          </span>
          {label}
        </Link>
      ))}
    </nav>
  );
}
