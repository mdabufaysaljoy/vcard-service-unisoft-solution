'use client';
import { useState } from 'react';
import {
  parseCsv,
  importFields,
  importPlanSchema,
  type ImportInput,
  type ImportPlan,
} from '@vcard/contracts';
import { mutate } from '../../lib/client-api';
import { useHydrated } from '../../lib/use-hydrated';
import { useWork } from './common';
export function Imports() {
  const [csv, setCsv] = useState(''),
    [headers, setHeaders] = useState<string[]>([]),
    [mapping, setMapping] = useState<ImportInput['mapping']>({}),
    [duplicates, setDuplicates] = useState<'skip' | 'allow'>('skip'),
    [plan, setPlan] = useState<ImportPlan | null>(null),
    [confirmation, setConfirmation] = useState('');
  const { busy, message, run } = useWork(),
    ready = useHydrated();
  function change(value: string) {
    setCsv(value);
    setPlan(null);
  }
  return (
    <main id="main-content" className="page-content management-page">
      <p className="eyebrow">Preview before creating</p>
      <h1>CSV import</h1>
      <p>
        Up to 200 records / 256 KiB per batch. Imports create drafts with fresh
        QR identities, never overwrite or publish. Duplicate labels are compared
        case-insensitively. Folder names and saved card presets must already
        exist; built-in template names also work.
      </p>
      <a className="button" href="/api/v1/imports/sample" download>
        Download sample CSV
      </a>
      <form
        className="panel form-stack"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const rows = parseCsv(csv);
            setHeaders(rows[0]!);
            setMapping(
              Object.fromEntries(
                importFields.flatMap((f) => {
                  const column = rows[0]!.find(
                    (h) =>
                      h.replaceAll('_', '').toLowerCase() === f.toLowerCase(),
                  );
                  return column ? [[f, column]] : [];
                }),
              ),
            );
            return 'Headers read. Review the column mapping.';
          });
        }}
      >
        <label className="field">
          Choose CSV file
          <input
            type="file"
            accept=".csv,text/csv"
            disabled={busy || !ready}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file)
                void run(async () => {
                  if (file.size > 262144)
                    throw new Error('CSV exceeds 256 KiB.');
                  change(await file.text());
                  return 'CSV loaded. Read headers to map columns.';
                });
            }}
          />
        </label>
        <div className="field">
          <label htmlFor="csv-source">CSV data</label>
          <textarea
            id="csv-source"
            rows={8}
            disabled={busy || !ready}
            value={csv}
            onChange={(e) => change(e.target.value)}
            maxLength={262144}
            required
          />
        </div>
        <button className="button" disabled={busy || !ready}>
          Read CSV headers
        </button>
      </form>
      {headers.length > 0 && (
        <section className="panel form-stack">
          <h2>Column mapping</h2>
          <div className="field-grid">
            {importFields.map((f) => (
              <label className="field" key={f}>
                {f} column
                <select
                  value={mapping[f] ?? ''}
                  onChange={(e) => {
                    setMapping((v) => ({ ...v, [f]: e.target.value }));
                    setPlan(null);
                  }}
                >
                  <option value="">Not mapped</option>
                  {headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <label className="field">
            Duplicate labels
            <select
              value={duplicates}
              onChange={(e) => {
                setDuplicates(e.target.value as typeof duplicates);
                setPlan(null);
              }}
            >
              <option value="skip">Skip duplicates; keep existing cards</option>
              <option value="allow">
                Create additional independent drafts
              </option>
            </select>
          </label>
          <button
            className="button button-primary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                setPlan(
                  importPlanSchema.parse(
                    await (
                      await mutate('/imports/validate', 'POST', {
                        csv,
                        mapping,
                        duplicates,
                      })
                    ).json(),
                  ),
                );
                return 'Dry run complete. Review each record before creating drafts.';
              })
            }
          >
            Validate dry run
          </button>
        </section>
      )}
      {plan && (
        <section className="panel">
          <h2>
            {plan.status === 'complete' ? 'Import results' : 'Import preview'}
          </h2>
          <p>
            Plan expires {plan.expiresAt}. Retrying a committed plan returns the
            same result without making duplicate cards.
          </p>
          <div className="table-scroll" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th>Record</th>
                  <th>Label</th>
                  <th>Status</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {plan.rows.map((r) => (
                  <tr key={r.row}>
                    <td>{r.row}</td>
                    <td>{r.label}</td>
                    <td>{r.status}</td>
                    <td>
                      {r.errors.join(' ')}
                      {r.cardId && (
                        <a href={`/dashboard/cards/${r.cardId}/edit`}>
                          Open draft
                        </a>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {plan.status === 'preview' && (
            <>
              <label className="field">
                Type CREATE DRAFTS to confirm
                <input
                  value={confirmation}
                  onChange={(e) => setConfirmation(e.target.value)}
                />
              </label>
              <button
                className="button button-primary"
                disabled={busy || confirmation !== 'CREATE DRAFTS'}
                onClick={() =>
                  void run(async () => {
                    setPlan(
                      importPlanSchema.parse(
                        await (
                          await mutate('/imports', 'POST', {
                            planId: plan.id,
                            confirmation,
                          })
                        ).json(),
                      ),
                    );
                    setConfirmation('');
                    return 'Import completed. Review drafts before publishing.';
                  })
                }
              >
                Create valid drafts
              </button>
            </>
          )}
        </section>
      )}
      {message && <p role="status">{message}</p>}
    </main>
  );
}
