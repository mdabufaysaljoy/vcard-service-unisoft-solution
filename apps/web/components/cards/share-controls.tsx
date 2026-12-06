'use client';
import { useState } from 'react';

export function ShareControls({
  url,
  title = 'Business card',
}: {
  url: string;
  title?: string;
}) {
  const [message, setMessage] = useState('');
  const [manual, setManual] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setMessage('Link copied.');
      setManual(false);
    } catch {
      setManual(true);
      setMessage('Select and copy the link below.');
    }
  }
  async function share() {
    if (navigator.share) {
      try {
        await navigator.share({ title, url });
        setMessage('Share request opened.');
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          setMessage('Sharing cancelled.');
          return;
        }
      }
    }
    await copy();
  }
  return (
    <div className="card-share-controls">
      <div className="inline-actions">
        <button
          className="button button-secondary"
          type="button"
          onClick={() => void share()}
        >
          Share card
        </button>
        <button
          className="button button-secondary"
          type="button"
          onClick={() => void copy()}
        >
          Copy link
        </button>
      </div>
      <p className="field-help" role="status">
        {message}
      </p>
      {manual && (
        <label className="field">
          Shareable URL
          <input
            readOnly
            value={url}
            onFocus={(e) => e.currentTarget.select()}
          />
        </label>
      )}
    </div>
  );
}
