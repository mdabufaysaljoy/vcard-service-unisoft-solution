'use client';
import { useState } from 'react';
import { useHydrated } from '../../lib/use-hydrated';
import type { CardList, Folder } from '@vcard/contracts';
import { mutate } from '../../lib/client-api';
import { useWork, downloadBytes, FolderChoice } from './common';
export function BulkCards({
  items,
  folders,
}: {
  items: CardList['items'];
  folders: Folder[];
}) {
  const [selected, setSelected] = useState<string[]>([]),
    [action, setAction] = useState('move'),
    [folder, setFolder] = useState(''),
    [format, setFormat] = useState('png'),
    [source, setSource] = useState('draft'),
    [results, setResults] = useState<
      { id: string; status: string; message: string }[]
    >([]);
  const { busy, message, run } = useWork();
  const ready = useHydrated();
  if (!ready)
    return (
      <p className="panel" role="status">
        Loading card selection…
      </p>
    );
  return (
    <details className="panel bulk-controls">
      <summary>Select cards for bulk operations</summary>
      <p>
        Up to 25 cards per action; QR ZIP up to 10 files / 32 MiB. Saved
        revisions are checked per card. ZIP includes per-item results;
        unreadable QR designs are skipped with errors.
      </p>
      <div className="bulk-selection">
        {items.map((c) => (
          <label className="check-label" key={c.id}>
            <input
              type="checkbox"
              checked={selected.includes(c.id)}
              disabled={
                busy || (!selected.includes(c.id) && selected.length >= 25)
              }
              onChange={(e) =>
                setSelected((v) =>
                  e.target.checked
                    ? [...v, c.id]
                    : v.filter((id) => id !== c.id),
                )
              }
            />
            {c.label}
          </label>
        ))}
      </div>
      <div className="button-row">
        <button
          type="button"
          className="button"
          onClick={() => setSelected(items.slice(0, 25).map((c) => c.id))}
          disabled={busy}
        >
          Select first {Math.min(25, items.length)} cards
        </button>
        <button
          type="button"
          className="button"
          onClick={() => setSelected([])}
          disabled={busy}
        >
          Clear selection
        </button>
      </div>
      <div className="field-grid">
        <label className="field">
          Bulk action
          <select
            aria-label="Bulk action"
            value={action}
            onChange={(e) => setAction(e.target.value)}
          >
            <option value="move">Move to folder</option>
            <option value="archive">Archive</option>
            <option value="export">Export card CSV</option>
            <option value="zip">Export QR ZIP</option>
          </select>
        </label>
        {action === 'move' && (
          <FolderChoice
            label="Destination folder"
            value={folder}
            onChange={setFolder}
            initial={folders}
          />
        )}
        {action === 'zip' && (
          <>
            <label className="field">
              QR source
              <select
                value={source}
                onChange={(e) => setSource(e.target.value)}
              >
                <option value="draft">Saved draft</option>
                <option value="published">Published design</option>
              </select>
            </label>
            <label className="field">
              QR format
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value)}
              >
                {['png', 'svg', 'pdf'].map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </select>
            </label>
          </>
        )}
      </div>
      <button
        className="button button-primary"
        disabled={
          busy || !selected.length || (action === 'zip' && selected.length > 10)
        }
        onClick={() => {
          if (
            !confirm(
              `${action === 'archive' ? 'Archive selected cards and disable their public links' : action === 'move' ? 'Move selected cards, preserving all content' : action === 'zip' ? 'Export selected QR files with per-item results' : 'Export selected card metadata as CSV'}?`,
            )
          )
            return;
          void run(async () => {
            const ids = items
              .filter((c) => selected.includes(c.id))
              .map((c) => ({ id: c.id, expectedRevision: c.revision }));
            const response = await mutate(
              action === 'zip' ? '/cards/qr-export' : '/cards/bulk',
              'POST',
              action === 'zip'
                ? {
                    items: ids,
                    source,
                    format,
                    pixels: 512,
                    printMm: 50,
                    confirmation: 'EXPORT QR ZIP',
                  }
                : {
                    items: ids,
                    action,
                    folderId: folder || null,
                    confirmation: `${action.toUpperCase()} CARDS`,
                  },
            );
            if (action === 'zip') {
              downloadBytes(
                await response.arrayBuffer(),
                'card-qr-export.zip',
                'application/zip',
              );
              return 'QR archive downloaded. Inspect results.json for per-card success/errors.';
            }
            const result = (await response.json()) as {
              items: typeof results;
              csv?: string;
            };
            setResults(result.items);
            if (result.csv)
              downloadBytes(
                result.csv,
                'card-export.csv',
                'text/csv;charset=utf-8',
              );
            return 'Bulk action complete. Refresh the list for new saved revisions.';
          });
        }}
      >
        Run selected action ({selected.length})
      </button>
      {results.length > 0 && (
        <ul>
          {results.map((r) => (
            <li key={r.id}>
              {items.find((c) => c.id === r.id)?.label ?? 'Card'}: {r.status} ·{' '}
              {r.message}
            </li>
          ))}
        </ul>
      )}
      {message && <p role="status">{message}</p>}
      <button
        type="button"
        className="button"
        disabled={busy}
        onClick={() => window.location.reload()}
      >
        Refresh saved card list
      </button>
    </details>
  );
}
