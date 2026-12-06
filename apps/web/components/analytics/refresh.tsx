'use client';
import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';

/** Refresh server-rendered metrics when returning from a public card tab. */
export function AnalyticsRefresh() {
  const pathname = usePathname();
  const router = useRouter();
  const enabled =
    pathname === '/dashboard' ||
    pathname === '/dashboard/cards' ||
    pathname.includes('/analytics');
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => {
      if (document.visibilityState === 'visible') router.refresh();
    };
    const timer = setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [enabled, router]);
  return enabled ? (
    <div className="metrics-refresh">
      <span className="field-help">
        Counts refresh every 30 seconds. Repeat visits are grouped for 30
        minutes.
      </span>
      <button
        type="button"
        className="small-button"
        onClick={() => router.refresh()}
      >
        Refresh counts
      </button>
    </div>
  ) : null;
}
