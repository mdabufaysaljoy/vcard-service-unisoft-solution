'use client';
import { MediaReuse } from '../management/media';
/* eslint-disable @next/next/no-img-element -- Authenticated optimized thumbnails bypass the public Next image optimizer. */
import { useId, useState, createContext, useContext } from 'react';
import { assetSchema } from '@vcard/contracts';
import { uploadImage } from '../../lib/client-api';
export const ContentValidation = createContext<Record<string, string[]>>({});
export function Text({
  label,
  value,
  onChange,
  max = 2048,
  multiline = false,
  help,
  path,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  max?: number;
  multiline?: boolean;
  help?: string;
  path?: string;
}) {
  const id = useId();
  const errors = useContext(ContentValidation);
  const error = path
    ? (errors[path] ?? errors[`draft.${path}`])?.join(' ')
    : undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {multiline ? (
        <textarea
          id={id}
          value={value}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : undefined}
          maxLength={max}
          rows={3}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          id={id}
          value={value}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : undefined}
          maxLength={max}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {help && <p className="field-help">{help}</p>}
      {error && (
        <p className="field-error" id={`${id}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}
export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  labels,
}: {
  label: string;
  value: T;
  options: readonly T[];
  onChange: (v: T) => void;
  labels?: Partial<Record<T, string>>;
}) {
  const id = useId();
  const symbols: Record<string, string> = {
    left: '☰',
    center: '≡',
    right: '☷',
    small: 'A⁻',
    normal: 'Aa',
    large: 'A⁺',
    sans: 'Aa',
    serif: 'Aa',
    mono: 'Aa',
    square: '■',
    rounded: '▢',
    dots: '⠿',
    mixed: '▦',
    none: '∅',
    dot: '●',
    cushion: '▣',
    diamond: '◆',
    plus: '+',
    person: '♙',
    custom: '✦',
    outline: '▭',
    ticket: '🎟',
    banner: '⚑',
    badge: '⬟',
    solid: '●',
    linear: '▤',
    radial: '◎',
    L: 'L',
    M: 'M',
    Q: 'Q',
    H: 'H',
    phone: '☎',
    email: '✉',
    website: '↗',
    directions: '⌖',
    mobile: '📱',
    work: '💼',
    home: '⌂',
    fax: '📠',
    other: '◈',
    individual: '◉',
    company: '▦',
    agency: '✦',
    organization: '◎',
    full: '⌂',
    map: '⌖',
    coordinates: '⊕',
    carousel: '◫',
    vertical: '☰',
    balanced: '⊞',
    mosaic: '◰',
    filmstrip: '🎞',
    spotlight: '▣',
    tiles: '❖',
    editorial: '▤',
    visit: '↻',
    session: '◷',
    title: 'T',
    both: '⊞',
  };
  const fontStyles: Record<string, string> = {
    sans: 'Arial, Helvetica, sans-serif',
    serif: 'Georgia, Times New Roman, serif',
    mono: 'ui-monospace, Menlo, monospace',
  };
  return (
    <div className="field">
      <span id={id}>{label}</span>
      <div className="visual-options" role="group" aria-label={label}>
        {options.map((v) => {
          const text =
            labels?.[v] ?? `${v[0]?.toUpperCase() ?? ''}${v.slice(1)}`;
          return (
            <button
              type="button"
              key={v}
              aria-pressed={value === v}
              onClick={() => onChange(v)}
            >
              <span
                className={`option-symbol option-${v}`}
                style={
                  fontStyles[v] ? { fontFamily: fontStyles[v] } : undefined
                }
                aria-hidden="true"
              >
                {symbols[v] ?? '◈'}
              </span>
              {text}
            </button>
          );
        })}
      </div>
    </div>
  );
}
export function SmartVisualPicker<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly T[];
  onChange: (v: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const filtered = query.trim()
    ? options.filter((o) =>
        o.toLowerCase().includes(query.trim().toLowerCase()),
      )
    : options;
  return (
    <div className="field smart-picker">
      <span>{label}</span>
      <button
        type="button"
        className="smart-picker-trigger"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="option-symbol" aria-hidden="true">
          {value === 'Twitter/X' ? 'X' : value.slice(0, 2)}
        </span>
        <strong>{value}</strong>
        <span className="smart-picker-chevron" aria-hidden="true">
          {open ? '▲' : '▼'}
        </span>
      </button>
      {open && (
        <div className="smart-picker-panel">
          <input
            type="search"
            value={query}
            placeholder={`Filter ${label.toLowerCase()}…`}
            aria-label={`Filter ${label.toLowerCase()}`}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="visual-options" role="group" aria-label={label}>
            {filtered.map((option) => (
              <button
                type="button"
                key={option}
                aria-pressed={value === option}
                onClick={() => {
                  onChange(option);
                  setOpen(false);
                  setQuery('');
                }}
              >
                <span className="option-symbol" aria-hidden="true">
                  {option === 'Twitter/X' ? 'X' : option.slice(0, 2)}
                </span>
                {option}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
export function Check({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="check-label">
      <input
        type="checkbox"
        checked={value}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}
export function NumberField({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string;
  value: number | null;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number | null) => void;
}) {
  const id = useId();
  const [input, setInput] = useState(value === null ? '' : String(value));
  const [previous, setPrevious] = useState(value);
  if (previous !== value) {
    setPrevious(value);
    setInput(value === null ? '' : String(value));
  }
  const numeric = Number(input),
    valid =
      input === '' ||
      (Number.isFinite(numeric) &&
        numeric >= min &&
        numeric <= max &&
        Math.abs(numeric / step - Math.round(numeric / step)) < 0.00001);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        value={input}
        aria-invalid={!valid}
        aria-describedby={!valid ? `${id}-error` : undefined}
        onChange={(e) => {
          const text = e.target.value;
          setInput(text);
          const number = Number(text);
          if (text === '') onChange(null);
          else if (
            Number.isFinite(number) &&
            number >= min &&
            number <= max &&
            Math.abs(number / step - Math.round(number / step)) < 0.00001
          )
            onChange(number);
        }}
      />
      {!valid && (
        <p className="field-error" id={`${id}-error`}>
          Enter a value from {min} to {max} in steps of {step}.
        </p>
      )}
    </div>
  );
}
export function Color({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const id = useId();
  const [input, setInput] = useState(value);
  const [previous, setPrevious] = useState(value);
  if (value !== previous) {
    setPrevious(value);
    setInput(value);
  }
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="color-pair">
        <input
          type="color"
          aria-label={`${label} picker`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <input
          id={id}
          value={input}
          maxLength={7}
          pattern="#[0-9a-fA-F]{6}"
          onChange={(e) => {
            setInput(e.target.value);
            if (/^#[0-9a-fA-F]{6}$/.test(e.target.value))
              onChange(e.target.value);
          }}
          aria-invalid={!/^#[0-9a-fA-F]{6}$/.test(input)}
        />
      </div>
    </div>
  );
}
export function reorder<T>(items: T[], index: number, direction: number) {
  const next = [...items],
    target = index + direction;
  if (target < 0 || target >= items.length) return items;
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}
export function Order({
  name,
  index,
  count,
  onMove,
  onRemove,
  onDuplicate,
}: {
  name: string;
  index: number;
  count: number;
  onMove: (delta: number) => void;
  onRemove: () => void;
  onDuplicate?: () => void;
}) {
  return (
    <div className="card-row-actions">
      <button
        type="button"
        className="small-button"
        disabled={index === 0}
        aria-label={`Move ${name} up`}
        onClick={() => onMove(-1)}
      >
        ↑
      </button>
      <button
        type="button"
        className="small-button"
        disabled={index === count - 1}
        aria-label={`Move ${name} down`}
        onClick={() => onMove(1)}
      >
        ↓
      </button>
      {onDuplicate && (
        <button type="button" className="small-button" onClick={onDuplicate}>
          Duplicate {name}
        </button>
      )}
      <button type="button" className="small-button" onClick={onRemove}>
        Remove {name}
      </button>
    </div>
  );
}
export function ImageSlot({
  label,
  purpose,
  assetId,
  onChange,
  onBusyChange,
}: {
  label: string;
  purpose: string;
  assetId: string | null;
  onChange: (id: string | null) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const id = useId(),
    [progress, setProgress] = useState<number | null>(null),
    [error, setError] = useState('');
  async function upload(file: File) {
    setError('');
    setProgress(0);
    onBusyChange?.(true);
    try {
      const asset = assetSchema.parse(
        await uploadImage(file, purpose, setProgress),
      );
      onChange(asset.id);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Could not upload image. Retry.',
      );
    } finally {
      setProgress(null);
      onBusyChange?.(false);
    }
  }
  return (
    <div className="image-slot">
      <MediaReuse onSelect={onChange} disabled={progress !== null} />
      <label htmlFor={id}>
        {assetId ? `Replace ${label.toLowerCase()}` : label}
      </label>
      {assetId && (
        <img
          src={`/api/v1/assets/${assetId}?variant=thumb`}
          width={160}
          height={120}
          alt={`${label} preview`}
          loading="lazy"
        />
      )}
      <input
        id={id}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        disabled={progress !== null}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void upload(file);
        }}
      />
      <p className="field-help">
        JPEG, PNG or WebP · {purpose === 'qr-logo' ? '2' : '15'} MB maximum.
        Images are optimized and metadata is removed.
      </p>
      {progress !== null && (
        <div role="status">
          <label htmlFor={`${id}-progress`}>
            {progress < 100 ? 'Uploading' : 'Processing image'}… {progress}%
          </label>
          <progress id={`${id}-progress`} max={100} value={progress} />
        </div>
      )}
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      {assetId && (
        <button
          type="button"
          className="small-button"
          onClick={() => onChange(null)}
        >
          Remove {label.toLowerCase()}
        </button>
      )}
    </div>
  );
}
