'use client';
import { useEffect, useRef, useState } from 'react';
import type { TrackingState } from '@vcard/contracts';
import { publicPost } from './access-gate';
export function TrackingConsent({
  publicId,
  initial,
}: {
  publicId: string;
  initial: TrackingState | null;
}) {
  const config = initial?.config;
  const [choice, setChoice] = useState(initial?.consent ?? 'unknown'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    if (choice !== 'allowed' || !config?.trackClicks) return;
    function click(e: MouseEvent) {
      const a =
        e.target instanceof Element
          ? e.target.closest<HTMLAnchorElement>(
              'a[data-analytics-action],a.contact-download',
            )
          : null;
      if (!a || !e.isTrusted) return;
      const kind = a.classList.contains('contact-download')
        ? 'download'
        : a.protocol === 'tel:'
          ? 'phone'
          : a.protocol === 'mailto:'
            ? 'email'
            : 'link';
      frame.current?.contentWindow?.postMessage(
        { type: 'contact_action', kind },
        '*',
      );
    }
    document.addEventListener('click', click);
    return () => document.removeEventListener('click', click);
  }, [choice, config]);
  if (
    !config ||
    !(['ga4', 'meta', 'gtm'] as const).some((k) => config[k].enabled)
  )
    return null;
  async function decide(value: 'allowed' | 'denied') {
    if (value === 'denied') setChoice(value);
    setBusy(true);
    setError('');
    try {
      await publicPost(publicId, 'session', {});
      await publicPost(publicId, 'consent', { choice: value });
      setChoice(value);
    } catch {
      setChoice('denied');
      setError('Could not save your choice. Optional tracking stays off.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <aside className="tracking-consent" aria-label="Optional analytics consent">
      <p>
        {busy
          ? 'Saving analytics preference…'
          : choice === 'unknown'
            ? 'Allow optional Google/Meta analytics? Providers receive network information and generic page/action events. Your contact details are excluded.'
            : choice === 'allowed'
              ? 'Optional analytics allowed for this card session.'
              : 'Optional analytics declined.'}{' '}
        <a href="/privacy">Privacy details</a>
      </p>
      <div className="button-row">
        {choice !== 'allowed' && (
          <button
            className="button"
            disabled={busy}
            onClick={() => void decide('allowed')}
          >
            Allow optional analytics
          </button>
        )}
        <button
          className="button"
          disabled={busy}
          onClick={() => void decide('denied')}
        >
          {choice === 'allowed'
            ? 'Withdraw analytics consent'
            : 'Decline optional analytics'}
        </button>
      </div>
      {error && <p role="status">{error}</p>}
      {choice === 'allowed' && (
        <iframe
          ref={frame}
          title="Consented optional analytics"
          src={`/q/${publicId}/tracking-frame`}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          className="tracking-frame"
        />
      )}
    </aside>
  );
}
