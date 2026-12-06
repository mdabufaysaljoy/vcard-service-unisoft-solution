'use client';
import { useEffect } from 'react';
const pending = new Map<string, Promise<{ visitId?: string }>>();
/** Explicit visible-page activation: SSR/JSON, metadata, prefetch and media reads never count. */
export function PublicAnalytics({ publicId }: { publicId: string }) {
  useEffect(() => {
    const path = window.location.pathname.replace(/\/+$/, '');
    const key = `vcard-analytics:${publicId}`;
    async function visit() {
      let eventId = crypto.randomUUID();
      try {
        const prior = JSON.parse(sessionStorage.getItem(key) ?? 'null') as {
          id?: string;
          until?: number;
        } | null;
        if (
          prior?.id &&
          typeof prior.until === 'number' &&
          prior.until > Date.now()
        )
          eventId = prior.id;
        else
          sessionStorage.setItem(
            key,
            JSON.stringify({ id: eventId, until: Date.now() + 1800000 }),
          );
      } catch {
        /* Storage unavailable: server visitor cookie still groups refreshes. */
      }
      const response = await fetch(`/api/v1/public/cards/${publicId}/visit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventId, path }),
        keepalive: true,
      });
      if (!response.ok) throw new Error('Visit temporarily unavailable');
      return (await response.json()) as { visitId?: string };
    }
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    let failures = 0;
    const activate = () => {
      if (document.visibilityState !== 'visible') return;
      const cacheKey = `${publicId}:${path}`;
      if (!pending.has(cacheKey)) pending.set(cacheKey, visit());
      const activation = pending.get(cacheKey)!;
      void activation
        .then(
          () => {
            failures = 0;
          },
          () => {
            if (disposed) return;
            active = undefined;
            if (++failures <= 3)
              retryTimer = setTimeout(() => {
                if (!disposed) active = activate();
              }, failures * 2000);
          },
        )
        .finally(() => {
          if (pending.get(cacheKey) === activation) pending.delete(cacheKey);
        });
      return { activation, startedAt: Date.now() };
    };
    let active:
      | { activation: Promise<{ visitId?: string }>; startedAt: number }
      | undefined;
    active = activate();
    const visible = () => {
      if (!active) {
        failures = 0;
        active = activate();
      }
    };
    document.addEventListener('visibilitychange', visible);
    const clicked = (event: MouseEvent) => {
      const target =
        event.target instanceof Element
          ? event.target.closest<HTMLAnchorElement>('a[data-analytics-action]')
          : null;
      if (
        !target ||
        !document.getElementById('card-content')?.contains(target) ||
        !event.isTrusted
      )
        return;
      if (active && Date.now() - active.startedAt >= 1800000)
        active = undefined;
      if (!active) active = activate();
      const action = target.dataset.analyticsAction;
      if (!action || !active) return;
      void active.activation
        .then(({ visitId }) => {
          if (!visitId) return;
          return fetch(`/api/v1/public/cards/${publicId}/events`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              eventId: crypto.randomUUID(),
              visitId,
              action,
            }),
            keepalive: true,
          });
        })
        .catch(() => undefined);
    };
    document.addEventListener('click', clicked);
    return () => {
      disposed = true;
      clearTimeout(retryTimer);
      document.removeEventListener('click', clicked);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [publicId]);
  return null;
}
