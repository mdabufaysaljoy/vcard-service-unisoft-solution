'use client';
import { useState } from 'react';
import { mutate } from '../lib/client-api';
export function SessionAction({ revokeAll = false }: { revokeAll?: boolean }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function run() {
    if (
      revokeAll &&
      !window.confirm(
        'Sign out every session, including this one? You will need your password to sign in again.',
      )
    )
      return;
    setPending(true);
    setError('');
    try {
      await mutate(
        revokeAll ? '/auth/revoke-sessions' : '/auth/logout',
        'POST',
      );
      // Discard cached private router state after invalidating the session.
      window.location.assign(new URL('/login', window.location.origin).href);
    } catch {
      setError('Could not sign out. Check your connection and try again.');
      setPending(false);
    }
  }
  return (
    <div>
      <button
        type="button"
        className={
          revokeAll ? 'button button-danger' : 'button button-secondary'
        }
        disabled={pending}
        onClick={run}
      >
        {pending
          ? 'Signing out…'
          : revokeAll
            ? 'Sign out all sessions'
            : 'Sign out'}
      </button>
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}
