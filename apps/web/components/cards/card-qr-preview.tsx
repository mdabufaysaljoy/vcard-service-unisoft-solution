'use client';
/* eslint-disable @next/next/no-img-element -- Owner-triggered QR SVG previews must remain outside shared image caches. */
import { useState } from 'react';
import { qrStateSchema, qrPreviewResponseSchema } from '@vcard/contracts';
import { mutate } from '../../lib/client-api';
export function CardQrPreview({ id }: { id: string }) {
  const [svg, setSvg] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false);
  async function show() {
    setBusy(true);
    setNotice('');
    try {
      const response = await fetch(`/api/v1/cards/${id}/qr`, {
        cache: 'no-store',
      });
      if (!response.ok) throw new Error('Could not load QR settings.');
      const state = qrStateSchema.parse(await response.json());
      const preview = qrPreviewResponseSchema.parse(
        await (
          await mutate(`/cards/${id}/qr/preview`, 'POST', {
            design: state.design,
            pixels: 256,
          })
        ).json(),
      );
      setSvg(preview.svg);
      setNotice(
        `Draft QR · ${preview.verification.passed ? 'decode verified' : 'decode failed; open the designer'}`,
      );
    } catch (e) {
      setNotice(
        e instanceof Error ? e.message : 'QR preview unavailable. Retry.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="list-qr-preview">
      <button
        type="button"
        className="small-button"
        disabled={busy}
        onClick={() => void show()}
      >
        {busy
          ? 'Rendering QR…'
          : svg
            ? 'Refresh QR preview'
            : 'Show QR preview'}
      </button>
      {svg && (
        <img
          src={`data:image/svg+xml;base64,${btoa(svg)}`}
          alt="Saved draft QR preview"
          width={96}
          height={96}
        />
      )}
      {notice && (
        <p role="status" className="field-help">
          {notice}
        </p>
      )}
    </div>
  );
}
