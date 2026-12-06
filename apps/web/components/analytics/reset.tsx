'use client';
import { useState } from 'react';
import { mutate } from '../../lib/client-api';
export function AnalyticsReset({ cardId }: { cardId?: string | undefined }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return (
    <div className="analytics-reset">
      <p className="field-help">
        Reset removes only this {cardId ? 'card’s' : 'workspace’s'} analytics.
        It preserves cards, published content and URLs.
      </p>
      <button
        type="button"
        className="button button-danger"
        disabled={busy}
        onClick={async () => {
          if (
            !window.confirm(
              'Permanently reset these analytics? Cards and published URLs will stay unchanged.',
            )
          )
            return;
          setBusy(true);
          setError('');
          try {
            await mutate('/analytics/reset', 'POST', {
              confirmation: 'RESET ANALYTICS',
              ...(cardId ? { cardId } : {}),
            });
            window.location.reload();
          } catch {
            setError('Could not reset analytics. Please retry.');
            setBusy(false);
          }
        }}
      >
        {busy ? 'Resetting…' : 'Reset analytics'}
      </button>
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}
