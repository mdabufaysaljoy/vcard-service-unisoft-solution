'use client';
/* eslint-disable @next/next/no-img-element -- Policy-checked preoptimized media. */
import { useEffect, useRef, useState } from 'react';
import type { PublicContent } from '@vcard/contracts';

export function WelcomeScreen({
  config,
  assetBase,
  publicId,
  preview = false,
}: {
  config: PublicContent['professional']['welcome'];
  assetBase: string;
  publicId: string;
  preview?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const failed = useRef(false);
  const started = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (!config.enabled || !config.assetId || (preview && attempt === 0))
      return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // A cached/broken response may finish before React attaches onError.
    if (
      failed.current ||
      (image.current?.complete && image.current.naturalWidth === 0)
    )
      return;
    const key = `vcard-welcome:${publicId}`;
    try {
      if (
        !preview &&
        config.policy === 'session' &&
        !started.current &&
        sessionStorage.getItem(key)
      )
        return;
      if (!preview && config.policy === 'session')
        sessionStorage.setItem(key, 'seen');
    } catch {
      /* Storage denied: fall back to once per page visit. */
    }
    started.current = true;
    const element = dialog.current;
    const picture = image.current;
    if (!element || !picture) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = () => {
      if (cancelled || picture.naturalWidth === 0) return;
      clearTimeout(deadline);
      element.showModal();
      timer = setTimeout(() => element.close(), config.seconds * 1000);
    };
    // Keep the actual card available while media loads. Slow or broken media
    // never opens an empty blocking dialog, even if a hydration event was lost.
    const deadline = setTimeout(() => {
      cancelled = true;
      picture.removeEventListener('load', show);
    }, 1500);
    if (picture.complete) show();
    else picture.addEventListener('load', show, { once: true });
    return () => {
      cancelled = true;
      clearTimeout(deadline);
      clearTimeout(timer);
      picture.removeEventListener('load', show);
      element.close();
    };
  }, [
    config.enabled,
    config.assetId,
    config.policy,
    config.seconds,
    publicId,
    preview,
    attempt,
  ]);
  if (!config.enabled || !config.assetId) return null;
  return (
    <>
      {preview && (
        <div className="welcome-preview-action">
          <button
            className="button button-secondary"
            onClick={() => {
              failed.current = false;
              setAttempt((v) => v + 1);
              setMessage(
                window.matchMedia('(prefers-reduced-motion: reduce)').matches
                  ? 'Reduced motion is enabled; the welcome screen is skipped.'
                  : '',
              );
            }}
          >
            Preview welcome screen
          </button>
          <p role="status">{message}</p>
        </div>
      )}
      <dialog
        ref={dialog}
        className="welcome-dialog"
        aria-labelledby={`welcome-${publicId}`}
      >
        <h2 id={`welcome-${publicId}`}>Welcome</h2>
        <img
          ref={image}
          src={`${assetBase}/${config.assetId}`}
          alt={config.alt || 'Welcome image'}
          width={600}
          height={400}
          onError={() => {
            failed.current = true;
            dialog.current?.close();
          }}
        />
        <p>Your card opens automatically. You can continue now.</p>
        <button
          className="button button-primary"
          type="button"
          onClick={() => dialog.current?.close()}
        >
          Skip welcome
        </button>
      </dialog>
    </>
  );
}
