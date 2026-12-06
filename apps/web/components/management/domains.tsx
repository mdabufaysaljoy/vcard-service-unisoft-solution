'use client';
import { useState } from 'react';
import { domainListSchema, type Domain } from '@vcard/contracts';
import type { z } from 'zod';
import { mutate } from '../../lib/client-api';
import { useHydrated } from '../../lib/use-hydrated';
import { readData, useWork, PageControls } from './common';
export function Domains({
  initial,
}: {
  initial: z.infer<typeof domainListSchema>;
}) {
  const [data, setData] = useState(initial),
    [host, setHost] = useState(''),
    [q, setQ] = useState('');
  const { busy, message, run } = useWork(),
    ready = useHydrated();
  async function reload(page = data.page) {
    setData(
      await readData(
        `/domains?page=${page}&q=${encodeURIComponent(q)}`,
        domainListSchema,
      ),
    );
  }
  async function action(
    d: Domain,
    kind: 'verify' | 'activate' | 'suspend' | 'detach',
  ) {
    if (
      !confirm(
        kind === 'detach'
          ? 'Detach this vanity domain? Its custom links will stop working. Primary QR links and cards remain unchanged.'
          : kind === 'activate'
            ? 'Activate this verified vanity redirect? Primary QR identities remain unchanged.'
            : kind === 'verify'
              ? 'Check DNS ownership, public routing and HTTPS certificate for this host? No DNS records or certificates will be changed.'
              : 'Suspend this vanity domain?',
      )
    )
      return;
    await run(async () => {
      await mutate(`/domains/${d.id}/${kind}`, 'POST', {
        expectedRevision: d.revision,
        confirmation: `${kind.toUpperCase()} DOMAIN`,
      });
      await reload();
      return 'Domain state refreshed. Review its verification result.';
    });
  }
  return (
    <main id="main-content" className="page-content management-page">
      <p className="eyebrow">Verified vanity links</p>
      <h1>Custom domains</h1>
      <p>
        Primary printed QR links stay on {data.primaryOrigin}. Active custom
        hosts redirect owned public q/v links to the primary host, where access
        restrictions apply. They never serve owner login, management APIs or
        session cookies. Detaching a custom host stops its links.
      </p>
      <p className="notice">
        Live DNS/certificate verification needs a domain you control and an
        approved server setup. This application does not change DNS, issue
        certificates or deploy your site. Verification expires after seven days.
      </p>
      <form
        className="panel form-stack"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await mutate('/domains', 'POST', { host });
            setHost('');
            await reload(1);
            return 'Domain added as pending; it is not active.';
          });
        }}
      >
        <label className="field">
          Public hostname
          <input
            required
            value={host}
            maxLength={253}
            placeholder="cards.example.com"
            onChange={(e) => setHost(e.target.value)}
          />
        </label>
        <button className="button button-primary" disabled={busy || !ready}>
          Add pending domain
        </button>
      </form>
      <p>
        Approved routing addresses:{' '}
        {data.routingAddresses.join(', ') ||
          'Not configured. Administrator must set DOMAIN_ROUTING_ADDRESSES to this instance’s public ingress IPs.'}
      </p>
      <form
        className="management-search"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => reload(1));
        }}
      >
        <label className="field">
          Search domains
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            maxLength={120}
          />
        </label>
        <button className="button">Search</button>
      </form>
      <div className="management-grid">
        {data.items.map((d) => (
          <article className="panel" key={d.id}>
            <h2>{d.host}</h2>
            <p>
              <strong>{d.state}</strong> · {d.message}
            </p>
            <p>
              TXT record name: <code>_vcard-challenge.{d.host}</code>
              <br />
              TXT value: <code>{d.challenge}</code>
            </p>
            <p>
              Point A/AAAA at the approved ingress, configure Nginx and a valid
              HTTPS certificate, and route{' '}
              <code>/.well-known/vcard-domain</code> to this instance. Then
              verify and activate explicitly. See the deployment guide.
            </p>
            {d.verifiedUntil && <p>Proof expires {d.verifiedUntil}</p>}
            <div className="button-row">
              {d.state !== 'detached' && (
                <>
                  <button
                    className="button"
                    disabled={busy}
                    onClick={() => void action(d, 'verify')}
                  >
                    Verify DNS & HTTPS for {d.host}
                  </button>
                  <button
                    className="button"
                    disabled={busy || d.state !== 'verified'}
                    onClick={() => void action(d, 'activate')}
                  >
                    Activate {d.host}
                  </button>
                  <button
                    className="button"
                    disabled={busy}
                    onClick={() => void action(d, 'suspend')}
                  >
                    Suspend {d.host}
                  </button>
                  <button
                    className="button"
                    disabled={busy}
                    onClick={() => void action(d, 'detach')}
                  >
                    Detach {d.host}
                  </button>
                </>
              )}
            </div>
          </article>
        ))}
      </div>
      {!data.items.length && (
        <p className="notice">
          No custom domains match. The primary host continues to work.
        </p>
      )}
      <PageControls {...data} onPage={(n) => void run(() => reload(n))} />
      {message && <p role="status">{message}</p>}
    </main>
  );
}
