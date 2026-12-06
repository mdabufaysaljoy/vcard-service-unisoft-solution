'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { cardSchema } from '@vcard/contracts';
import { ClientFault, mutate } from '../../lib/client-api';
export function CardActions({
  id,
  revision,
  status,
}: {
  id: string;
  revision: number;
  status: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(action: 'clone' | 'archive' | 'restore' | 'unpublish') {
    if (
      action === 'archive' &&
      !window.confirm(
        'Archive this card? Its public links will stop working. The draft and history will be kept.',
      )
    )
      return;
    if (
      action === 'unpublish' &&
      !window.confirm(
        'Unpublish this card? Public links will be unavailable until you publish it again.',
      )
    )
      return;
    setBusy(true);
    setError('');
    try {
      const card = cardSchema.parse(
        await (
          await mutate(`/cards/${id}/${action}`, 'POST', {
            expectedRevision: revision,
          })
        ).json(),
      );
      if (action === 'clone') {
        window.location.assign(
          new URL(`/dashboard/cards/${card.id}/edit`, window.location.origin)
            .href,
        );
        return;
      }
      router.refresh();
    } catch (cause) {
      setError(
        cause instanceof ClientFault
          ? cause.message
          : 'Could not update the card. Try again.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <div className="card-row-actions">
        <button
          type="button"
          className="button button-secondary"
          onClick={() => run('clone')}
          disabled={busy}
        >
          Clone
        </button>
        {status === 'published' && (
          <button
            type="button"
            className="button button-secondary"
            onClick={() => run('unpublish')}
            disabled={busy}
          >
            Unpublish
          </button>
        )}
        {status === 'archived' ? (
          <button
            type="button"
            className="button button-secondary"
            onClick={() => run('restore')}
            disabled={busy}
          >
            Restore as unpublished
          </button>
        ) : (
          <button
            type="button"
            className="button button-danger"
            onClick={() => run('archive')}
            disabled={busy}
          >
            Archive
          </button>
        )}
      </div>
      {error && (
        <div role="alert" className="notice notice-error">
          <p>{error}</p>
          <button
            type="button"
            className="text-link"
            onClick={() => router.refresh()}
          >
            Reload card list
          </button>
        </div>
      )}
    </div>
  );
}
