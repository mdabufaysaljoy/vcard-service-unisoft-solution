'use client';
import { boundedFetch } from '../../lib/bounded-fetch';
import { useState } from 'react';
import type { ZodType } from 'zod';
import { ClientFault } from '../../lib/client-api';
import {
  folderListSchema,
  type Folder,
  apiErrorSchema,
} from '@vcard/contracts';
export async function readData<T>(
  path: string,
  schema: ZodType<T>,
): Promise<T> {
  const r = await boundedFetch(`/api/v1${path}`, { cache: 'no-store' });
  if (!r.ok) {
    const d = apiErrorSchema.safeParse(await r.json().catch(() => null));
    throw new Error(
      d.success ? d.data.error.message : 'Service unavailable. Retry shortly.',
    );
  }
  return schema.parse(await r.json());
}
export function useWork() {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  async function run(fn: () => Promise<string | void>) {
    setBusy(true);
    setMessage('Working…');
    try {
      setMessage((await fn()) ?? 'Saved.');
    } catch (e) {
      setMessage(
        e instanceof ClientFault && Object.keys(e.fieldErrors).length
          ? Object.entries(e.fieldErrors)
              .map(([field, errors]) => `${field}: ${errors.join(' ')}`)
              .join(' · ')
          : e instanceof Error
            ? e.message
            : 'Operation failed. Retry shortly.',
      );
    } finally {
      setBusy(false);
    }
  }
  return { busy, message, run };
}
export function PageControls({
  page,
  total,
  pageSize,
  onPage,
}: {
  page: number;
  total: number;
  pageSize: number;
  onPage: (n: number) => void;
}) {
  return (
    <nav aria-label="Results pages" className="pagination">
      <button
        className="button"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      >
        Previous page
      </button>
      <span>
        Page {page} · {total} results
      </span>
      <button
        className="button"
        disabled={page * pageSize >= total}
        onClick={() => onPage(page + 1)}
      >
        Next page
      </button>
    </nav>
  );
}
export function downloadBytes(bytes: BlobPart, name: string, type: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([bytes], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function FolderChoice({
  label,
  value,
  onChange,
  initial,
}: {
  label: string;
  value: string;
  onChange: (id: string) => void;
  initial: Folder[];
}) {
  const [query, setQuery] = useState(''),
    [found, setFound] = useState<Folder[] | null>(null);
  const { busy, message, run } = useWork();
  const options = found ?? initial;
  return (
    <div className="form-stack">
      <label className="field">
        {label}
        <select
          aria-label={label}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">Unassigned</option>
          {value && !options.some((f) => f.id === value) && (
            <option value={value}>Selected folder</option>
          )}
          {options.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </label>
      <details>
        <summary>Find another folder</summary>
        <label className="field">
          Search {label.toLowerCase()}
          <input
            value={query}
            maxLength={80}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              setFound(
                (
                  await readData(
                    `/folders?q=${encodeURIComponent(query)}&pageSize=100`,
                    folderListSchema,
                  )
                ).items,
              );
              return 'Matching folders loaded. Refine the name to find more.';
            })
          }
        >
          Find matching folders
        </button>
        {message && <p role="status">{message}</p>}
      </details>
    </div>
  );
}
