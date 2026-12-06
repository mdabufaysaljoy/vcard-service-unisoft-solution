'use client';
/* eslint-disable @next/next/no-img-element -- Local verified QR preview is a self-contained SVG data URL. */
import { useState } from 'react';
import {
  presetListSchema,
  cardListSchema,
  cardSchema,
  emptyDraft,
  projectPublicContent,
  type Preset,
} from '@vcard/contracts';
import { PublicCardView } from '@vcard/card-renderer';
import type { z } from 'zod';
import { mutate } from '../../lib/client-api';
import { readData, useWork, PageControls } from './common';
export function Presets({
  initial,
}: {
  initial: z.infer<typeof presetListSchema>;
}) {
  const [data, setData] = useState(initial),
    [q, setQ] = useState(''),
    [cardId, setCardId] = useState(''),
    [cardQuery, setCardQuery] = useState(''),
    [cards, setCards] = useState<z.infer<typeof cardListSchema>['items']>([]),
    [previews, setPreviews] = useState<Record<string, string>>({});
  const { busy, message, run } = useWork();
  async function reload(page = data.page) {
    setData(
      await readData(
        `/templates?page=${page}&q=${encodeURIComponent(q)}`,
        presetListSchema,
      ),
    );
  }
  async function operation(
    p: Preset,
    action: 'rename' | 'duplicate' | 'delete' | 'apply',
  ) {
    if (action === 'apply' && !cardId) return;
    const name = ['rename', 'duplicate'].includes(action)
      ? prompt(
          'Preset name',
          action === 'duplicate' ? `${p.name} copy` : p.name,
        )
      : null;
    if (['rename', 'duplicate'].includes(action) && !name) return;
    if (
      ['delete', 'apply'].includes(action) &&
      !confirm(
        action === 'delete'
          ? 'Delete preset? Previously applied card styles stay unchanged.'
          : 'Apply style to the saved draft? Contact content is preserved; publish separately.',
      )
    )
      return;
    await run(async () => {
      if (action === 'apply') {
        const card = await readData(`/cards/${cardId}`, cardSchema);
        await mutate(`/templates/${p.id}/apply`, 'POST', {
          cardId,
          expectedRevision: card.revision,
          presetRevision: p.revision,
        });
      } else
        await mutate(
          `/templates/${p.id}${action === 'duplicate' ? '/duplicate' : ''}`,
          action === 'delete'
            ? 'DELETE'
            : action === 'rename'
              ? 'PATCH'
              : 'POST',
          action === 'delete'
            ? { expectedRevision: p.revision, confirmation: 'DELETE PRESET' }
            : { expectedRevision: p.revision, name },
        );
      await reload();
      return 'Preset action completed.';
    });
  }
  return (
    <main id="main-content" className="page-content management-page">
      <p className="eyebrow">Independent style copies</p>
      <h1>Design presets</h1>
      <p>
        Save a card appearance or QR preset in its editor. Presets contain
        style/layout only; they do not copy contacts, access rules, usage or
        encoded card identity.
      </p>
      <form
        className="management-search"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => reload(1));
        }}
      >
        <label className="field">
          Search presets
          <input
            value={q}
            maxLength={120}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <button className="button">Search</button>
      </form>
      <div className="panel form-stack">
        <label className="field">
          Find a saved card
          <input
            maxLength={120}
            value={cardQuery}
            onChange={(e) => setCardQuery(e.target.value)}
          />
        </label>
        <button
          className="button"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              setCards(
                (
                  await readData(
                    `/cards?pageSize=100&q=${encodeURIComponent(cardQuery)}`,
                    cardListSchema,
                  )
                ).items,
              );
              return 'Saved cards loaded.';
            })
          }
        >
          Load cards for applying
        </button>
        <label className="field">
          Apply to saved card
          <select value={cardId} onChange={(e) => setCardId(e.target.value)}>
            <option value="">Choose a card</option>
            {cards.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="management-grid">
        {data.items.map((p) => {
          const d = emptyDraft();
          if (p.kind === 'card') {
            d.profile.displayName = p.name;
            d.appearance = p.data.appearance;
            d.sections = p.data.sections;
            d.professional.media.layout = p.data.galleryLayout;
          }
          return (
            <article className="panel" key={p.id}>
              <h2>{p.name}</h2>
              <p>
                {p.kind === 'card' ? 'Card appearance' : 'QR design'} · version{' '}
                {p.schemaVersion}
              </p>
              {p.kind === 'card' ? (
                <div className="preset-card-preview">
                  <PublicCardView
                    content={projectPublicContent(d)}
                    headingLevel={2}
                  />
                </div>
              ) : (
                <>
                  <p>
                    Pattern: {p.data.module} · frame: {p.data.frame.kind} ·
                    correction: {p.data.correction}
                  </p>
                  <button
                    className="button"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        const r = (await (
                          await mutate(`/templates/${p.id}/preview`, 'POST')
                        ).json()) as {
                          svg: string;
                          verification: { message: string };
                        };
                        setPreviews((v) => ({ ...v, [p.id]: r.svg }));
                        return r.verification.message;
                      })
                    }
                  >
                    Preview {p.name}
                  </button>
                  {previews[p.id] && (
                    <figure>
                      <img
                        alt={`${p.name} example QR pattern`}
                        width={256}
                        height={256}
                        src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(previews[p.id]!)}`}
                      />
                      <figcaption>
                        Example pattern only. Apply to a card to export its
                        stable QR.
                      </figcaption>
                    </figure>
                  )}
                </>
              )}
              <div className="button-row">
                {(['rename', 'duplicate', 'delete', 'apply'] as const).map(
                  (action) => (
                    <button
                      className="button"
                      disabled={busy || (action === 'apply' && !cardId)}
                      key={action}
                      onClick={() => void operation(p, action)}
                    >
                      {action[0]!.toUpperCase() + action.slice(1)} {p.name}
                    </button>
                  ),
                )}
              </div>
            </article>
          );
        })}
      </div>
      {!data.items.length && (
        <p className="notice">
          No presets match. Save one from a card editor or QR studio.
        </p>
      )}
      <PageControls {...data} onPage={(n) => void run(() => reload(n))} />
      {message && <p role="status">{message}</p>}
    </main>
  );
}
