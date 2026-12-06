'use client';
import { useEffect, useState } from 'react';
import { policySchema, type Policy } from '@vcard/contracts';
import { mutate } from '../../lib/client-api';
export function AccessSettings({ initial }: { initial: Policy }) {
  const [saved, setSaved] = useState(initial),
    [p, setP] = useState(initial),
    [action, setAction] = useState<'keep' | 'set' | 'remove'>('keep'),
    [password, setPassword] = useState(''),
    [limit, setLimit] = useState(initial.scanLimit?.toString() ?? ''),
    [confirmed, setConfirmed] = useState(false),
    [reset, setReset] = useState(''),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const dirty =
    JSON.stringify(p) !== JSON.stringify(saved) ||
    action !== 'keep' ||
    password !== '' ||
    limit !== (saved.scanLimit?.toString() ?? '');
  useEffect(() => {
    function unload(e: BeforeUnloadEvent) {
      if (dirty || busy) e.preventDefault();
    }
    function navigate(e: MouseEvent) {
      const a =
        e.target instanceof Element ? e.target.closest('a[href]') : null;
      if (
        a &&
        (dirty || busy) &&
        !window.confirm('Leave without saving these access settings?')
      )
        e.preventDefault();
    }
    window.addEventListener('beforeunload', unload);
    document.addEventListener('click', navigate);
    return () => {
      window.removeEventListener('beforeunload', unload);
      document.removeEventListener('click', navigate);
    };
  }, [dirty, busy]);
  async function save(resetUsage = false) {
    setBusy(true);
    setMessage('');
    try {
      const response = resetUsage
        ? await mutate(`/cards/${p.id}/reset-scans`, 'POST', {
            expectedRevision: saved.revision,
            confirmation: reset,
          })
        : await mutate(`/cards/${p.id}/policy`, 'PATCH', {
            expectedRevision: saved.revision,
            enabled: p.enabled,
            timezone: p.timezone,
            startsLocal: p.startsLocal || null,
            endsLocal: p.endsLocal || null,
            scanLimit: limit === '' ? null : Number(limit),
            confirmLimitChange: confirmed,
            passwordAction: action,
            ...(action === 'set' ? { password } : {}),
            tracking: p.tracking,
          });
      const result = policySchema.parse(await response.json());
      setSaved(result);
      setP(result);
      setLimit(result.scanLimit?.toString() ?? '');
      setPassword('');
      setAction('keep');
      setConfirmed(false);
      setReset('');
      setMessage(
        'Access settings saved. Previous visitor grants were revoked.',
      );
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <main id="main-content" className="page-content access-settings">
      <a className="text-link" href={`/dashboard/cards/${p.id}/preview`}>
        ← Back to review
      </a>
      <p className="eyebrow">Publication controls</p>
      <h1>Access & tracking</h1>
      <p>
        Rules apply immediately to the published card, aliases, contact files
        and images. Private owner preview remains available.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <fieldset disabled={busy}>
          <legend>Visitor access</legend>
          <label className="check-label">
            <input
              type="checkbox"
              checked={p.enabled}
              onChange={(e) => setP({ ...p, enabled: e.target.checked })}
            />
            Enable public access
          </label>
          <label className="field">
            Password protection
            <select
              value={action}
              onChange={(e) => {
                setAction(e.target.value as typeof action);
                setPassword('');
              }}
            >
              <option value="keep">
                {p.hasPassword
                  ? 'Keep current password'
                  : 'No password configured'}
              </option>
              <option value="set">Set or replace password</option>
              <option value="remove">Remove password</option>
            </select>
          </label>
          {action === 'set' && (
            <label className="field">
              New card password
              <input
                type="password"
                minLength={12}
                maxLength={128}
                required
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <span className="field-help">
                12–128 characters. Stored as an adaptive hash. Never shown
                again.
              </span>
            </label>
          )}
          <div className="form-grid">
            <label className="field">
              IANA timezone
              <input
                required
                value={p.timezone}
                maxLength={80}
                onChange={(e) => setP({ ...p, timezone: e.target.value })}
              />
            </label>
            <label className="field">
              Available from
              <input
                type="datetime-local"
                value={p.startsLocal ?? ''}
                onChange={(e) =>
                  setP({ ...p, startsLocal: e.target.value || null })
                }
              />
            </label>
            <label className="field">
              Available until
              <input
                type="datetime-local"
                value={p.endsLocal ?? ''}
                onChange={(e) =>
                  setP({ ...p, endsLocal: e.target.value || null })
                }
              />
            </label>
          </div>
          <p className="field-help">
            Dates use the selected timezone. Start is inclusive; end is
            exclusive. Ambiguous/nonexistent daylight-saving times are rejected.
            Saved UTC: {saved.startsAt ?? 'no start'} /{' '}
            {saved.endsAt ?? 'no end'}.
          </p>
          <label className="field">
            Total accepted QR visits
            <input
              type="number"
              min={1}
              max={1000000000}
              value={limit}
              onChange={(e) => {
                setLimit(e.target.value);
                setConfirmed(false);
              }}
              placeholder="Unlimited"
            />
          </label>
          <p>
            {saved.scanCount} accepted QR visits used. A visit is an accepted QR
            page opening, not a physical camera scan. One browser grant lasts 30
            minutes. Alias visits do not consume QR allowance; new aliases are
            blocked after exhaustion.
          </p>
          {limit !== (saved.scanLimit?.toString() ?? '') && (
            <label className="check-label">
              <input
                type="checkbox"
                required
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              Confirm limit change; existing usage is preserved.
            </label>
          )}
        </fieldset>
        <fieldset disabled={busy}>
          <legend>Optional visitor tracking</legend>
          <p>
            All providers start disabled. Visitor consent is required. Only
            generic page and optional action types are shared, inside an
            isolated frame. Provider failures do not block the card.
          </p>
          {(['ga4', 'meta', 'gtm'] as const).map((k) => (
            <div key={k} className="tracking-setting">
              <label className="check-label">
                <input
                  type="checkbox"
                  disabled={
                    k === 'gtm' && !p.gtmAllowed && !p.tracking.gtm.enabled
                  }
                  checked={p.tracking[k].enabled}
                  onChange={(e) =>
                    setP({
                      ...p,
                      tracking: {
                        ...p.tracking,
                        [k]: { ...p.tracking[k], enabled: e.target.checked },
                      },
                    })
                  }
                />
                {k === 'ga4'
                  ? 'Google Analytics 4'
                  : k === 'meta'
                    ? 'Meta Pixel'
                    : 'Google Tag Manager'}
              </label>
              <label className="field">
                {k.toUpperCase()} ID
                <input
                  value={p.tracking[k].id}
                  maxLength={25}
                  placeholder={
                    k === 'ga4'
                      ? 'G-XXXXXXXX'
                      : k === 'meta'
                        ? '1234567890'
                        : 'GTM-XXXXXXX'
                  }
                  onChange={(e) =>
                    setP({
                      ...p,
                      tracking: {
                        ...p.tracking,
                        [k]: { ...p.tracking[k], id: e.target.value.trim() },
                      },
                    })
                  }
                />
              </label>
            </div>
          ))}
          <label className="check-label">
            <input
              type="checkbox"
              disabled={!p.gtmAllowed && !p.tracking.gtm.trusted}
              checked={p.tracking.gtm.trusted}
              onChange={(e) =>
                setP({
                  ...p,
                  tracking: {
                    ...p.tracking,
                    gtm: { ...p.tracking.gtm, trusted: e.target.checked },
                  },
                })
              }
            />
            I configured a trusted GTM container and reviewed its consent/CSP
            setup.
          </label>
          {!p.gtmAllowed && (
            <p className="field-help">
              GTM is locked until deployment explicitly sets
              TRACKING_GTM_ALLOWED=true after reviewing the trusted container.
              No live provider is configured automatically.
            </p>
          )}
          <label className="check-label">
            <input
              type="checkbox"
              checked={p.tracking.trackClicks}
              onChange={(e) =>
                setP({
                  ...p,
                  tracking: { ...p.tracking, trackClicks: e.target.checked },
                })
              }
            />
            Send coarse contact action types after consent
          </label>
        </fieldset>
        <button className="button button-primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save access settings'}
        </button>
      </form>
      <section className="panel surface">
        <h2>Reset QR allowance</h2>
        <p>
          Resets only the quota counter, preserves native analytics and revokes
          visitor grants. Type RESET SCAN COUNT to confirm.
        </p>
        <label className="field">
          Reset confirmation
          <input
            value={reset}
            onChange={(e) => setReset(e.target.value)}
            autoComplete="off"
          />
        </label>
        <button
          className="button"
          disabled={busy || reset !== 'RESET SCAN COUNT'}
          onClick={() => void save(true)}
        >
          Reset QR allowance
        </button>
      </section>
      {message && <p role="status">{message}</p>}
    </main>
  );
}
