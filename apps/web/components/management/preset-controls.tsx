'use client';
import { AppearancePreview, QrPresetPreview } from '../cards/preset-gallery';
import { StudioIcon } from '../cards/studio-ui';
import { useState } from 'react';
import { presetListSchema, type Preset } from '@vcard/contracts';
import { mutate } from '../../lib/client-api';
import { readData, useWork } from './common';
export function PresetControls({
  kind,
  cardId,
  capture,
  apply,
  disabled,
}: {
  kind: 'card' | 'qr';
  cardId: string;
  capture: () => Promise<{ id: string; revision: number }>;
  apply: (p: Preset) => void;
  disabled: boolean;
}) {
  const [items, setItems] = useState<Preset[]>([]),
    [name, setName] = useState(''),
    [selected, setSelected] = useState(''),
    [q, setQ] = useState(''),
    [loaded, setLoaded] = useState(false);
  const { busy, message, run } = useWork();
  return (
    <details
      className="studio-card preset-controls"
      name={kind === 'card' ? 'card-editor' : 'qr-editor'}
      onToggle={(event) => {
        if (event.currentTarget.open && !loaded && !disabled) {
          setLoaded(true);
          void run(async () => {
            setItems(
              (
                await readData(
                  `/templates?kind=${kind}&pageSize=100`,
                  presetListSchema,
                )
              ).items,
            );
            return 'Saved presets loaded.';
          });
        }
      }}
    >
      <summary className="studio-card-header">
        <span className="studio-icon-box" aria-hidden="true">
          <StudioIcon name="preset" />
        </span>
        <span className="studio-card-heading">
          <strong>
            Saved {kind === 'qr' ? 'QR' : 'card appearance'} templates
          </strong>
          <span>Save or reuse your custom style presets across cards.</span>
        </span>
        {items.length > 0 && (
          <span className="summary-badge">{items.length} saved</span>
        )}
        <span className="studio-chevron" aria-hidden="true">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
      </summary>
      <div className="studio-card-body form-stack">
        <p className="field-help">
          Capture saves pending edits first. Applying copies style only into
          this draft; content and the live publication stay unchanged.
        </p>
        <label className="field">
          New {kind} preset name
          <input
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="button"
          disabled={disabled || busy || !name.trim()}
          onClick={() =>
            void run(async () => {
              const card = await capture();
              await mutate('/templates', 'POST', {
                name,
                kind,
                cardId: card.id,
                expectedRevision: card.revision,
              });
              setName('');
              setItems(
                (
                  await readData(
                    `/templates?kind=${kind}&pageSize=100`,
                    presetListSchema,
                  )
                ).items,
              );
              setLoaded(true);
              return 'Preset saved.';
            })
          }
        >
          Save {kind} preset
        </button>
        <label className="field">
          Search {kind} presets
          <input
            value={q}
            maxLength={120}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="button"
          disabled={disabled || busy}
          onClick={() =>
            void run(async () => {
              setItems(
                (
                  await readData(
                    `/templates?kind=${kind}&q=${encodeURIComponent(q)}&pageSize=100`,
                    presetListSchema,
                  )
                ).items,
              );
              return 'Presets loaded. Refine search to find more.';
            })
          }
        >
          Load {kind} presets
        </button>
        <div
          className="preset-gallery"
          role="group"
          aria-label={`Saved ${kind} presets`}
        >
          {items.map((preset) => (
            <div
              className="preset-tile"
              key={preset.id}
              data-selected={selected === preset.id}
            >
              {preset.kind === 'card' ? (
                <AppearancePreview appearance={preset.data.appearance} />
              ) : (
                <QrPresetPreview cardId={cardId} design={preset.data} />
              )}
              <button
                type="button"
                aria-pressed={selected === preset.id}
                disabled={disabled || busy}
                onClick={() => {
                  setSelected(preset.id);
                  apply(preset);
                }}
              >
                Apply {preset.name}
              </button>
            </div>
          ))}
        </div>
        {!items.length && (
          <p className="field-help">
            Load your saved presets to preview and apply a style.
          </p>
        )}
        <a href="/dashboard/templates" className="text-link">
          Manage saved presets
        </a>
        {message && <p role="status">{message}</p>}
      </div>
    </details>
  );
}
