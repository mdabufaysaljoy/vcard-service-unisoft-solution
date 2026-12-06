'use client';
import { useHydrated } from '../lib/use-hydrated';
import { useId, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { safeReturnPath } from '@vcard/contracts';
import { ClientFault, mutate } from '../lib/client-api';
export interface Field {
  name: string;
  label: string;
  type?: 'text' | 'email' | 'password';
  value?: string;
  autoComplete?: string;
  help?: string;
  minLength?: number;
  maxLength?: number;
}
export function MutationForm({
  label,
  path,
  method = 'POST',
  fields,
  submitLabel,
  successMessage = 'Changes saved.',
  next,
  login = false,
}: {
  label: string;
  path: string;
  method?: string;
  fields: Field[];
  submitLabel: string;
  successMessage?: string;
  next?: string;
  login?: boolean;
}) {
  const ready = useHydrated();
  const id = useId();
  const router = useRouter();
  const alert = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [success, setSuccess] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setPending(true);
    setError('');
    setErrors({});
    setSuccess('');
    try {
      const body = Object.fromEntries(new FormData(form));
      if (
        'confirmPassword' in body &&
        body.confirmPassword !== (body.newPassword ?? body.password)
      )
        throw new ClientFault('Check the highlighted fields.', {
          confirmPassword: ['Passwords do not match.'],
        });
      delete body.confirmPassword;
      await mutate(path, method, body);
      for (const element of form.querySelectorAll<HTMLInputElement>(
        'input[type="password"]',
      ))
        element.value = '';
      if (login) {
        window.location.assign(safeReturnPath(next));
        return;
      }
      setSuccess(successMessage);
      if (path !== '/account/password') router.refresh();
    } catch (cause) {
      const failure =
        cause instanceof ClientFault
          ? cause
          : new ClientFault('Connection failed. Try again.');
      setError(failure.message);
      setErrors(failure.fieldErrors);
      requestAnimationFrame(() => alert.current?.focus());
    } finally {
      setPending(false);
    }
  }
  return (
    <form
      aria-label={label}
      method="post"
      onSubmit={submit}
      aria-busy={pending}
      className="form-stack"
    >
      <fieldset
        className="form-stack form-fieldset"
        disabled={!ready || pending}
      >
        {error && (
          <div
            ref={alert}
            role="alert"
            tabIndex={-1}
            className="notice notice-error"
          >
            <p>{error}</p>
            {fields
              .filter((field) => errors[field.name])
              .map((field) => (
                <p key={field.name}>
                  <a href={`#${id}-${field.name}`}>
                    {field.label}: {errors[field.name]?.join(' ')}
                  </a>
                </p>
              ))}
          </div>
        )}
        {fields.map((field) => (
          <div className="field" key={field.name}>
            <label htmlFor={`${id}-${field.name}`}>{field.label}</label>
            <input
              id={`${id}-${field.name}`}
              name={field.name}
              type={field.type ?? 'text'}
              defaultValue={field.value}
              autoComplete={field.autoComplete ?? 'off'}
              required
              minLength={field.minLength}
              maxLength={
                field.maxLength ?? (field.type === 'password' ? 128 : 100)
              }
              aria-invalid={!!errors[field.name]}
              aria-describedby={
                field.help || errors[field.name]
                  ? `${id}-${field.name}-help`
                  : undefined
              }
            />
            {(field.help || errors[field.name]) && (
              <p
                className={errors[field.name] ? 'field-error' : 'field-help'}
                id={`${id}-${field.name}-help`}
              >
                {errors[field.name]?.join(' ') ?? field.help}
              </p>
            )}
          </div>
        ))}
        <div>
          <button
            type="submit"
            className="button button-primary"
            disabled={pending}
          >
            {pending ? (login ? 'Signing in…' : 'Saving…') : submitLabel}
          </button>
        </div>
        {success && (
          <p role="status" className="notice notice-success">
            {success}
          </p>
        )}
      </fieldset>
    </form>
  );
}
