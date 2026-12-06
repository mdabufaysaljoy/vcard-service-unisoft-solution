'use client';
/* eslint-disable @next/next/no-img-element -- Scoped private media thumbnails must bypass public optimization. */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { mediaListSchema, assetSchema, type MediaItem } from '@vcard/contracts';
import type { z } from 'zod';
import { mutate, uploadImage } from '../../lib/client-api';
import { readData, useWork, PageControls } from './common';
export function MediaReuse({
  onSelect,
  disabled,
}: {
  onSelect: (id: string) => void;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<z.infer<typeof mediaListSchema> | null>(
      null,
    ),
    [q, setQ] = useState('');
  const { busy, message, run } = useWork();
  async function load(page = 1, query = q) {
    setData(
      await readData(
        `/assets?page=${page}&q=${encodeURIComponent(query)}`,
        mediaListSchema,
      ),
    );
  }
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  function openModal() {
    setOpen(true);
    void run(() => load(1, q));
  }
  return (
    <div className="media-reuse">
      <button
        type="button"
        className="pill-btn-outline"
        disabled={disabled}
        onClick={openModal}
      >
        Reuse an image from your library
      </button>
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="media-modal-backdrop"
            role="presentation"
            onClick={(e) => {
              if (e.target === e.currentTarget) setOpen(false);
            }}
          >
            <div
              className="media-modal"
              role="dialog"
              aria-modal="true"
              aria-label="Reuse an image from your library"
            >
              <div className="media-modal-header">
                <div>
                  <h2>Media library</h2>
                  <p className="field-help">
                    Click any image below to use it immediately.
                  </p>
                </div>
                <button
                  type="button"
                  className="icon-action-btn"
                  aria-label="Close media library"
                  onClick={() => setOpen(false)}
                >
                  ✕
                </button>
              </div>
              <div className="media-modal-search">
                <input
                  type="search"
                  value={q}
                  maxLength={120}
                  placeholder="Search reusable images…"
                  aria-label="Search reusable images"
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void run(() => load(1, q));
                    }
                  }}
                />
                <button
                  type="button"
                  className="pill-btn-primary"
                  disabled={disabled || busy}
                  onClick={() => void run(() => load(1, q))}
                >
                  {busy ? 'Loading…' : 'Search'}
                </button>
              </div>
              <div className="media-modal-body">
                {busy && !data && <p role="status">Loading media library…</p>}
                {data && (
                  <>
                    <div className="media-modal-grid">
                      {data.items.map((a) => (
                        <button
                          type="button"
                          key={a.id}
                          className="media-modal-tile"
                          disabled={disabled || busy}
                          onClick={() => {
                            onSelect(a.id);
                            setOpen(false);
                          }}
                        >
                          <img
                            width={160}
                            height={120}
                            loading="lazy"
                            alt=""
                            src={`/api/v1/assets/${a.id}?variant=thumb`}
                          />
                          <span className="media-modal-tile-label">
                            {a.label}
                          </span>
                          <small>
                            {a.width} × {a.height}
                          </small>
                        </button>
                      ))}
                    </div>
                    {!data.items.length && (
                      <p className="notice">No matching ready images.</p>
                    )}
                  </>
                )}
                {message && <p role="status">{message}</p>}
              </div>
              {data && (
                <div className="media-modal-footer">
                  <span className="field-help">
                    Page {data.page} · {data.total}{' '}
                    {data.total === 1 ? 'image' : 'images'}
                  </span>
                  <div className="inline-actions">
                    <button
                      type="button"
                      className="pill-btn-outline"
                      disabled={busy || data.page <= 1}
                      onClick={() => void run(() => load(data.page - 1, q))}
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      className="pill-btn-outline"
                      disabled={busy || data.page * data.pageSize >= data.total}
                      onClick={() => void run(() => load(data.page + 1, q))}
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
export function MediaLibrary({
  initial,
}: {
  initial: z.infer<typeof mediaListSchema>;
}) {
  const [data, setData] = useState(initial),
    [q, setQ] = useState(''),
    [state, setState] = useState('ready'),
    [unused, setUnused] = useState(false),
    [progress, setProgress] = useState(0);
  const { busy, message, run } = useWork();
  async function reload(page = data.page) {
    setData(
      await readData(
        `/assets?page=${page}&q=${encodeURIComponent(q)}&state=${state}`,
        mediaListSchema,
      ),
    );
  }
  async function operation(
    a: MediaItem,
    action: 'rename' | 'trash' | 'restore' | 'purge',
  ) {
    const name = action === 'rename' ? prompt('Image label', a.label) : null;
    if (action === 'rename' && !name) return;
    if (
      action !== 'rename' &&
      !confirm(
        action === 'purge'
          ? 'Permanently remove this unreferenced image after retention? Confirm you have a backup. This cannot be undone.'
          : action === 'trash'
            ? 'Move this unreferenced image to recoverable trash?'
            : 'Restore this image?',
      )
    )
      return;
    await run(async () => {
      await mutate(
        `/assets/${a.id}${action === 'rename' ? '' : `/${action}`}`,
        action === 'rename' ? 'PATCH' : 'POST',
        action === 'rename'
          ? { expectedRevision: a.revision, name }
          : {
              expectedRevision: a.revision,
              confirmation:
                action === 'purge'
                  ? 'PERMANENTLY DELETE IMAGE'
                  : action === 'trash'
                    ? 'TRASH IMAGE'
                    : 'RESTORE IMAGE',
              ...(action === 'purge' ? { backupAcknowledged: true } : {}),
            },
      );
      await reload();
      return 'Image action completed.';
    });
  }
  return (
    <main id="main-content" className="page-content management-page">
      <p className="eyebrow">Protected workspace images</p>
      <h1>Media library</h1>
      <p>
        Reuse images in any card from its upload control. Drafts, immutable
        published versions and saved QR presets protect their references. Trash
        is recoverable; permanent cleanup requires {data.trashDays} days and
        backup acknowledgement. Unknown filesystem files are never swept.
      </p>
      <label className="field">
        Upload a library image
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file)
              void run(async () => {
                assetSchema.parse(
                  await uploadImage(file, 'gallery', setProgress),
                );
                await reload(1);
                return 'Image uploaded.';
              });
          }}
        />
      </label>
      {busy && progress > 0 && (
        <progress
          aria-label="Image upload progress"
          max={100}
          value={progress}
        />
      )}
      <form
        className="management-search"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => reload(1));
        }}
      >
        <label className="field">
          Search images
          <input
            value={q}
            maxLength={120}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <label className="field">
          Image state
          <select value={state} onChange={(e) => setState(e.target.value)}>
            <option value="ready">Ready</option>
            <option value="trashed">Trash</option>
            <option value="purging">Interrupted cleanup</option>
          </select>
        </label>
        <button className="button">Search</button>
      </form>
      <label className="check-label">
        <input
          type="checkbox"
          checked={unused}
          onChange={(e) => setUnused(e.target.checked)}
        />
        Show only unreferenced images on this page
      </label>
      <div className="management-grid">
        {data.items
          .filter((a) => !unused || !a.referenced)
          .map((a) => (
            <article className="panel" key={a.id}>
              <h2>{a.label}</h2>
              {a.state === 'ready' && (
                <img
                  width={240}
                  height={180}
                  loading="lazy"
                  alt={a.label}
                  src={`/api/v1/assets/${a.id}?variant=thumb`}
                />
              )}
              <p>
                {a.width} × {a.height} · {Math.ceil(a.size / 1024)} KiB ·{' '}
                {a.state}
              </p>
              <p>
                {a.referenced
                  ? 'Protected by saved references'
                  : 'Unreferenced in saved cards/presets'}
                {a.trashedAt && ` · trashed ${a.trashedAt}`}
              </p>
              <div className="button-row">
                {(a.state === 'ready'
                  ? ['rename', 'trash']
                  : a.state === 'trashed'
                    ? ['restore', 'purge']
                    : ['purge']
                ).map((action) => (
                  <button
                    className="button"
                    key={action}
                    disabled={
                      busy ||
                      ((action === 'trash' || action === 'purge') &&
                        a.referenced)
                    }
                    onClick={() =>
                      void operation(
                        a,
                        action as 'rename' | 'trash' | 'restore' | 'purge',
                      )
                    }
                  >
                    {action === 'purge'
                      ? 'Permanently delete'
                      : action[0]!.toUpperCase() + action.slice(1)}{' '}
                    {a.label}
                  </button>
                ))}
              </div>
            </article>
          ))}
      </div>
      {!data.items.length && <p className="notice">No matching images.</p>}
      <PageControls {...data} onPage={(n) => void run(() => reload(n))} />
      {message && <p role="status">{message}</p>}
    </main>
  );
}
