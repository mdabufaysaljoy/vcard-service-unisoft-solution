'use client';
import { useState } from 'react';
import { folderListSchema, type Folder } from '@vcard/contracts';
import type { z } from 'zod';
import { mutate } from '../../lib/client-api';
import { useHydrated } from '../../lib/use-hydrated';
import { readData, useWork, PageControls, FolderChoice } from './common';
export function Folders({
  initial,
}: {
  initial: z.infer<typeof folderListSchema>;
}) {
  const [data, setData] = useState(initial),
    [q, setQ] = useState(''),
    [name, setName] = useState(''),
    [target, setTarget] = useState('');
  const { busy, message, run } = useWork(),
    ready = useHydrated();
  async function reload(page = data.page) {
    setData(
      await readData(
        `/folders?page=${page}&q=${encodeURIComponent(q)}`,
        folderListSchema,
      ),
    );
  }
  async function edit(f: Folder, remove = false) {
    const value = remove ? null : prompt('New folder name', f.name);
    if (!remove && !value) return;
    if (
      remove &&
      !confirm(
        'Delete this folder? Cards are preserved and moved to the selected destination or unassigned.',
      )
    )
      return;
    await run(async () => {
      await mutate(
        `/folders/${f.id}`,
        remove ? 'DELETE' : 'PATCH',
        remove
          ? {
              expectedRevision: f.revision,
              targetFolderId: target || null,
              confirmation: 'DELETE FOLDER',
            }
          : { expectedRevision: f.revision, name: value },
      );
      await reload();
      return remove ? 'Folder removed. Cards preserved.' : 'Folder renamed.';
    });
  }
  return (
    <main id="main-content" className="page-content management-page">
      <p className="eyebrow">Organize your workspace</p>
      <h1>Folders</h1>
      <form
        className="panel form-stack"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await mutate('/folders', 'POST', { name });
            setName('');
            await reload(1);
            return 'Folder created.';
          });
        }}
      >
        <label className="field">
          Folder name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={80}
          />
        </label>
        <button className="button button-primary" disabled={busy || !ready}>
          Create folder
        </button>
      </form>
      <form
        className="management-search"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => reload(1));
        }}
      >
        <label className="field">
          Search folders
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            maxLength={120}
          />
        </label>
        <button className="button" disabled={busy}>
          Search
        </button>
      </form>
      <FolderChoice
        label="Move contents when deleting"
        value={target}
        onChange={setTarget}
        initial={data.items}
      />
      <div className="management-grid">
        {data.items.map((f) => (
          <article className="panel" key={f.id}>
            <h2>{f.name}</h2>
            <a className="text-link" href={`/dashboard/cards?folderId=${f.id}`}>
              View cards in folder
            </a>
            <div className="button-row">
              <button
                className="button"
                disabled={busy}
                onClick={() => void edit(f)}
              >
                Rename {f.name}
              </button>
              <button
                className="button"
                disabled={busy}
                onClick={() => void edit(f, true)}
              >
                Delete {f.name}
              </button>
            </div>
          </article>
        ))}
      </div>
      {!data.items.length && (
        <p className="notice">
          No folders match. Create one or adjust your search.
        </p>
      )}
      <PageControls {...data} onPage={(n) => void run(() => reload(n))} />
      {message && <p role="status">{message}</p>}
    </main>
  );
}
