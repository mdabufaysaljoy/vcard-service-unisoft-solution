'use client';
import { boundedFetch } from '../../lib/bounded-fetch';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useHydrated } from '../../lib/use-hydrated';
import type { AccessState } from '@vcard/contracts';
export async function publicPost(
  publicId: string,
  action: string,
  body: object,
) {
  const response = await boundedFetch(
    `/api/v1/public/cards/${publicId}/${action}`,
    {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
    },
  );
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error?.message ?? 'Card unavailable. Please retry.');
  }
}
export function AccessGate({ access }: { access: AccessState }) {
  const [password, setPassword] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const started = useRef(false);
  const ready = useHydrated();
  async function enter(unlock: boolean) {
    setBusy(true);
    setError('');
    try {
      await publicPost(access.publicId, 'session', {});
      if (unlock) await publicPost(access.publicId, 'unlock', { password });
      await publicPost(access.publicId, 'activate', {
        path: window.location.pathname,
      });
      window.location.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Retry shortly.');
      setBusy(false);
      setPassword('');
    }
  }
  useEffect(() => {
    function visible() {
      if (
        access.state === 'activation_required' &&
        !started.current &&
        document.visibilityState === 'visible'
      ) {
        started.current = true;
        void enter(false);
      }
    }
    visible();
    document.addEventListener('visibilitychange', visible);
    return () => document.removeEventListener('visibilitychange', visible);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const messages = {
    pending: 'This card is not available yet.',
    expired: 'This card has expired.',
    exhausted: 'This card’s visit allowance has been reached.',
    locked: 'Enter the password to view this card.',
    activation_required: 'Opening this card…',
    available: 'Open this card again.',
  };
  return (
    <main className="access-gate page-content">
      <section className="panel surface">
        <p className="eyebrow">Digital business card</p>
        <h1>{access.state === 'locked' ? 'Protected card' : 'Card access'}</h1>
        <p>{messages[access.state]}</p>
        {access.state === 'locked' && (
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              void enter(true);
            }}
          >
            <label className="field">
              Card password
              <input
                type="password"
                disabled={busy || !ready}
                required
                maxLength={128}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <button className="button button-primary" disabled={busy || !ready}>
              {busy ? 'Unlocking…' : 'Unlock card'}
            </button>
          </form>
        )}
        {error && <p role="alert">{error}</p>}
        {access.state === 'activation_required' && error && (
          <button
            className="button"
            disabled={busy || !ready}
            onClick={() => void enter(false)}
          >
            Retry opening card
          </button>
        )}
        <noscript>
          JavaScript is required to authorize protected or visit-limited cards.
          No visit is counted until authorization succeeds.
        </noscript>
      </section>
    </main>
  );
}
