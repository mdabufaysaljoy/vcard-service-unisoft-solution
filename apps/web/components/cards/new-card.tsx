'use client';
import { useHydrated } from '../../lib/use-hydrated';
import { useState, type FormEvent } from 'react';
import { Select } from './fields';
import { cardSchema, type CardDraft } from '@vcard/contracts';
import { mutate, ClientFault } from '../../lib/client-api';
export function NewCard() {
  const ready = useHydrated();
  const [entityType, setEntityType] =
    useState<NonNullable<CardDraft['profile']['entityType']>>('individual');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError('');
    try {
      const label = String(
        new FormData(event.currentTarget).get('label') ?? '',
      );
      const result = cardSchema.parse(
        await (await mutate('/cards', 'POST', { label, entityType })).json(),
      );
      window.location.assign(
        new URL(`/dashboard/cards/${result.id}/edit`, window.location.origin)
          .href,
      );
    } catch (cause) {
      setError(
        cause instanceof ClientFault
          ? cause.message
          : 'Could not create the card. Try again.',
      );
      setPending(false);
    }
  }
  return (
    <form
      className="form-stack"
      aria-label="Create card"
      method="post"
      onSubmit={create}
      aria-busy={pending}
    >
      <fieldset
        className="form-stack form-fieldset"
        disabled={!ready || pending}
      >
        {error && (
          <p role="alert" className="notice notice-error">
            {error}
          </p>
        )}
        <Select
          label="Create a card for"
          value={entityType}
          options={['individual', 'company', 'agency', 'organization']}
          onChange={setEntityType}
        />
        <div className="field">
          <label htmlFor="new-card-label">Internal card name</label>
          <input
            id="new-card-label"
            name="label"
            required
            maxLength={120}
            autoComplete="off"
            aria-describedby="new-card-help"
          />
          <p id="new-card-help" className="field-help">
            A private label to help you find this card. It will start as an
            unpublished draft.
          </p>
        </div>
        <div>
          <button
            type="submit"
            className="button button-primary"
            disabled={pending}
          >
            {pending ? 'Creating…' : 'Create card'}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
