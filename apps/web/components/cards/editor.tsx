'use client';
import { PresetControls } from '../management/preset-controls';
import { ShareControls } from './share-controls';
import { useHydrated } from '../../lib/use-hydrated';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  cardSchema,
  projectPublicContent,
  publishDraftSchema,
  type Card,
  type CardDraft,
  type PublicContent,
  sectionIds,
} from '@vcard/contracts';
import { PublicCardView } from '@vcard/card-renderer';
import { ContentValidation, ImageSlot, Select } from './fields';
import {
  AppearanceSection,
  LocationSubSection,
  ProfessionalFields,
  RichSummary,
} from './professional-fields';
import {
  AccordionCard,
  StudioIcon,
  SubSection,
  ToggleSwitch,
} from './studio-ui';
import { ClientFault, mutate } from '../../lib/client-api';

type Form = { label: string; draft: CardDraft };
type SaveState = 'saved' | 'idle' | 'saving' | 'error' | 'conflict';
export function CardEditor({
  initial,
  initialStep = 'content',
}: {
  initial: Card;
  initialStep?: 'content' | 'review';
}) {
  const ready = useHydrated();
  const [card, setCard] = useState(initial);
  const [form, setForm] = useState<Form>({
    label: initial.label,
    draft: initial.draft,
  });
  const [state, setState] = useState<SaveState>('saved');
  const [message, setMessage] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [step, setStep] = useState<'content' | 'review'>(initialStep);
  const [mobileView, setMobileView] = useState<'edit' | 'preview'>('edit');
  const [previewWidth, setPreviewWidth] = useState<'mobile' | 'desktop'>(
    'mobile',
  );
  const [busy, setBusy] = useState(false);
  const [alias, setAlias] = useState(initial.slug ?? '');
  const latest = useRef(form);
  latest.current = form;
  const current = useRef(card);
  current.current = card;
  const saved = useRef(JSON.stringify(form));
  const savePromise = useRef<Promise<Card> | null>(null);
  const allowLeave = useRef(false);
  const lastPreview = useRef<PublicContent>(
    projectPublicContent(initial.draft),
  );
  const previewContent = useMemo(() => {
    try {
      const next = projectPublicContent(form.draft);
      lastPreview.current = next;
      return next;
    } catch {
      return lastPreview.current;
    }
  }, [form.draft]);
  const dirty = JSON.stringify(form) !== saved.current;
  const navigationDirty = dirty || alias.trim() !== (card.slug ?? '');
  const save = useCallback(async function persist(): Promise<Card> {
    if (savePromise.current) {
      await savePromise.current;
      return persist();
    }
    const payload = structuredClone(latest.current);
    const snapshot = JSON.stringify(payload);
    if (snapshot === saved.current) return current.current;
    setState('saving');
    setMessage('');
    setFieldErrors({});
    const promise = (async () =>
      cardSchema.parse(
        await (
          await mutate(`/cards/${current.current.id}/draft`, 'PATCH', {
            ...payload,
            expectedRevision: current.current.revision,
          })
        ).json(),
      ))();
    savePromise.current = promise;
    try {
      const result = await promise;
      current.current = result;
      saved.current = snapshot;
      setCard(result);
      setState(JSON.stringify(latest.current) === snapshot ? 'saved' : 'idle');
      return result;
    } catch (cause) {
      const error =
        cause instanceof ClientFault
          ? cause
          : new ClientFault(
              'Connection failed. Your local edits are preserved. Retry saving.',
            );
      setState(error.code === 'REVISION_CONFLICT' ? 'conflict' : 'error');
      setMessage(error.message);
      setFieldErrors(error.fieldErrors);
      throw error;
    } finally {
      savePromise.current = null;
    }
  }, []);
  useEffect(() => {
    if (!dirty || state !== 'idle' || busy || card.status === 'archived')
      return;
    const timer = setTimeout(() => {
      void save().catch(() => undefined);
    }, 700);
    return () => clearTimeout(timer);
  }, [dirty, state, busy, card.status, form, save]);
  useEffect(() => {
    function beforeUnload(event: BeforeUnloadEvent) {
      if (navigationDirty && !allowLeave.current) {
        event.preventDefault();
        event.returnValue = '';
      }
    }
    function click(event: MouseEvent) {
      if (
        !navigationDirty ||
        allowLeave.current ||
        !(event.target instanceof Element)
      )
        return;
      const anchor = event.target.closest('a');
      if (
        !anchor ||
        anchor.target === '_blank' ||
        anchor.href.startsWith(`${window.location.href}#`)
      )
        return;
      if (
        !window.confirm(
          'Leave this editor with unsaved changes? Your latest local changes may be lost.',
        )
      ) {
        event.preventDefault();
        event.stopPropagation();
      } else allowLeave.current = true;
    }
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('click', click, true);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('click', click, true);
    };
  }, [navigationDirty]);
  function update(next: Form) {
    latest.current = next;
    setForm(next);
    setState((previous) => (previous === 'conflict' ? 'conflict' : 'idle'));
    if (state !== 'conflict') setMessage('');
    setFieldErrors({});
  }
  function draft(next: CardDraft) {
    update({ ...latest.current, draft: next });
  }
  function fail(cause: unknown) {
    const error =
      cause instanceof ClientFault
        ? cause
        : new ClientFault('Could not update this card. Try again.');
    setMessage(error.message);
    setFieldErrors(error.fieldErrors);
    if (error.code === 'REVISION_CONFLICT') setState('conflict');
  }
  async function reload() {
    if (
      dirty &&
      !window.confirm('Discard local changes and load the latest saved draft?')
    )
      return;
    setBusy(true);
    try {
      const response = await fetch(`/api/v1/cards/${card.id}`, {
        cache: 'no-store',
      });
      if (!response.ok) throw new Error();
      const next = cardSchema.parse(await response.json());
      const data = { label: next.label, draft: next.draft };
      latest.current = data;
      current.current = next;
      saved.current = JSON.stringify(data);
      setForm(data);
      setCard(next);
      setAlias(next.slug ?? '');
      setState('saved');
      setMessage('Latest saved version loaded.');
      setFieldErrors({});
    } catch {
      setMessage(
        'Could not reload the saved version. Your local changes are still here.',
      );
    } finally {
      setBusy(false);
    }
  }
  async function action(
    name: 'publish' | 'unpublish' | 'archive' | 'restore' | 'clone',
  ) {
    if (state === 'conflict') return;
    if (
      (name === 'archive' || name === 'unpublish') &&
      !window.confirm(
        `${name === 'archive' ? 'Archive' : 'Unpublish'} this card? Public links will stop working. Your draft will be kept.`,
      )
    )
      return;
    if (name === 'publish') {
      if (
        document.querySelector(
          '.editor-fields input[aria-invalid="true"], .editor-fields textarea[aria-invalid="true"]',
        )
      ) {
        setMessage('Correct the highlighted fields before publishing.');
        setStep('content');
        setMobileView('edit');
        return;
      }
      const valid = publishDraftSchema.safeParse(latest.current.draft);
      if (!valid.success) {
        const errors: Record<string, string[]> = {};
        for (const issue of valid.error.issues)
          (errors[issue.path.join('.')] ??= []).push(issue.message);
        setFieldErrors(errors);
        setMessage('Complete the highlighted fields before publishing.');
        setStep('content');
        setMobileView('edit');
        return;
      }
    }
    setBusy(true);
    setMessage('');
    try {
      let latestCard = current.current;
      if (name !== 'restore') {
        latestCard = await save();
        if (JSON.stringify(latest.current) !== saved.current)
          latestCard = await save();
      }
      const result = cardSchema.parse(
        await (
          await mutate(`/cards/${card.id}/${name}`, 'POST', {
            expectedRevision: latestCard.revision,
          })
        ).json(),
      );
      if (name === 'clone') {
        allowLeave.current = true;
        window.location.assign(
          new URL(`/dashboard/cards/${result.id}/edit`, window.location.origin)
            .href,
        );
        return;
      }
      current.current = result;
      setCard(result);
      setMessage(
        name === 'publish'
          ? 'Card published. Only this saved snapshot is public.'
          : name === 'restore'
            ? 'Card restored as unpublished. Publish explicitly when ready.'
            : `Card ${name === 'archive' ? 'archived' : 'unpublished'}. Public links are unavailable.`,
      );
      setState('saved');
    } catch (cause) {
      fail(cause);
    } finally {
      setBusy(false);
    }
  }
  async function saveAlias() {
    if (state === 'conflict') return;
    setBusy(true);
    setMessage('');
    try {
      const result = await save();
      const next = cardSchema.parse(
        await (
          await mutate(`/cards/${card.id}/slug`, 'PATCH', {
            expectedRevision: result.revision,
            slug: alias.trim() || null,
          })
        ).json(),
      );
      current.current = next;
      setCard(next);
      setAlias(next.slug ?? '');
      setMessage(
        'Alias saved. Previously used aliases remain reserved for this card.',
      );
    } catch (cause) {
      fail(cause);
    } finally {
      setBusy(false);
    }
  }
  async function openQr() {
    if (state === 'conflict') return;
    if (
      alias.trim() !== (card.slug ?? '') &&
      !confirm(
        'Continue with an unsaved alias? Save it first to keep that alias change.',
      )
    )
      return;
    setBusy(true);
    try {
      await save();
      if (JSON.stringify(latest.current) !== saved.current) await save();
      allowLeave.current = true;
      window.location.assign(
        new URL(`/dashboard/cards/${card.id}/qr`, window.location.origin).href,
      );
    } catch (cause) {
      fail(cause);
    } finally {
      setBusy(false);
    }
  }
  function moveSection(index: number, direction: number) {
    const sections = [...form.draft.sections];
    const target = index + direction;
    if (target < 0 || target >= sections.length) return;
    const item = sections[index]!;
    sections[index] = sections[target]!;
    sections[target] = item;
    draft({ ...form.draft, sections });
  }
  useEffect(() => {
    if (!Object.keys(fieldErrors).length) return;
    const invalid = document.querySelector<HTMLElement>(
      '.editor-fields [aria-invalid="true"]',
    );
    const section = invalid?.closest('details');
    if (section) section.open = true;
    invalid?.focus();
  }, [fieldErrors]);
  function errorFor(path: string) {
    return fieldErrors[path]?.join(' ');
  }
  function profileField(
    key: 'displayName' | 'title' | 'organization',
    label: string,
  ) {
    const path = `profile.${key}`;
    return (
      <div className="field">
        <label htmlFor={`profile-${key}`}>{label}</label>
        <div className="input-reset">
          <input
            id={`profile-${key}`}
            value={form.draft.profile[key]}
            maxLength={key === 'organization' ? 160 : 120}
            onChange={(event) =>
              draft({
                ...form.draft,
                profile: { ...form.draft.profile, [key]: event.target.value },
              })
            }
            aria-invalid={!!errorFor(path)}
            aria-describedby={errorFor(path) ? `${path}-error` : undefined}
          />
          <button
            type="button"
            className="small-button"
            onClick={() =>
              draft({
                ...form.draft,
                profile: { ...form.draft.profile, [key]: '' },
              })
            }
            aria-label={`Clear ${label.toLowerCase()}`}
          >
            Clear
          </button>
        </div>
        {errorFor(path) && (
          <p id={`${path}-error`} className="field-error">
            {errorFor(path)}
          </p>
        )}
      </div>
    );
  }
  const locked = !ready || busy || card.status === 'archived';
  const isOrg = Boolean(
    form.draft.profile.entityType &&
    form.draft.profile.entityType !== 'individual',
  );
  const phones = form.draft.contacts
    .map((c, idx) => ({ c, idx }))
    .filter(({ c }) => c.kind === 'phone');
  const emails = form.draft.contacts
    .map((c, idx) => ({ c, idx }))
    .filter(({ c }) => c.kind === 'email');
  const websites = form.draft.contacts
    .map((c, idx) => ({ c, idx }))
    .filter(({ c }) => c.kind === 'website');
  function addContact(kind: 'phone' | 'email' | 'website') {
    draft({
      ...form.draft,
      contacts: [
        ...form.draft.contacts,
        {
          id: crypto.randomUUID(),
          kind,
          label:
            kind === 'phone'
              ? 'Mobile Phone'
              : kind === 'email'
                ? 'Email'
                : 'Website',
          value: '',
          visible: true,
          ...(kind === 'phone'
            ? { countryCode: '+880', type: 'mobile' as const }
            : {}),
        },
      ],
    });
  }
  function toggleAllSections(open: boolean) {
    document
      .querySelectorAll<HTMLDetailsElement>(
        '.editor-fields details.studio-card, .editor-fields details.studio-subsection',
      )
      .forEach((section) => {
        if (open) section.removeAttribute('name');
        section.open = open;
      });
  }
  return (
    <ContentValidation.Provider value={fieldErrors}>
      <main id="main-content" className="studio-shell editor-page">
        <header className="studio-stepper">
          <div
            className="studio-steps-list"
            role="group"
            aria-label="Builder steps"
          >
            <span className="studio-step-pill step-done">
              <span className="studio-step-num" aria-hidden="true">
                ✓
              </span>
              Type of card
            </span>
            <button
              type="button"
              className="studio-step-pill"
              aria-pressed={step === 'content'}
              onClick={() => setStep('content')}
            >
              <span className="studio-step-num">2</span>
              Content
            </button>
            <button
              type="button"
              className="studio-step-pill"
              disabled={busy || state === 'conflict' || !ready}
              onClick={() => void openQr()}
            >
              <span className="studio-step-num">3</span>
              QR design
            </button>
            <button
              type="button"
              className="studio-step-pill"
              aria-pressed={step === 'review'}
              onClick={() => setStep('review')}
            >
              <span className="studio-step-num">4</span>
              Review &amp; publish
            </button>
          </div>
          <div className="studio-stepper-actions">
            <span className="studio-save-pill" role="status" aria-live="polite">
              {state === 'saving'
                ? 'Saving…'
                : state === 'conflict'
                  ? 'Conflict'
                  : state === 'error'
                    ? 'Save failed'
                    : dirty
                      ? 'Unsaved'
                      : 'Saved'}
            </span>
            <a className="pill-btn-outline" href="/dashboard/cards">
              ← Back
            </a>
            {dirty && (
              <button
                type="button"
                className="pill-btn-outline"
                disabled={locked || state === 'conflict'}
                onClick={() => void save().catch(() => undefined)}
              >
                {state === 'error' ? 'Retry save' : 'Save'}
              </button>
            )}
            <button
              type="button"
              className="pill-btn-primary"
              disabled={busy || state === 'conflict' || !ready}
              onClick={() =>
                step === 'content' ? void openQr() : void action('publish')
              }
            >
              {step === 'content'
                ? 'Next →'
                : card.status === 'published'
                  ? 'Republish'
                  : 'Publish card'}
            </button>
          </div>
        </header>
        {message && (
          <div
            role={
              state === 'error' ||
              state === 'conflict' ||
              Object.keys(fieldErrors).length
                ? 'alert'
                : 'status'
            }
            className={`notice ${state === 'conflict' || state === 'error' || Object.keys(fieldErrors).length ? 'notice-error' : 'notice-success'}`}
          >
            <p>{message}</p>
            {Object.keys(fieldErrors).length > 0 && (
              <ul>
                {Object.entries(fieldErrors).map(([path, errors]) => (
                  <li key={path}>
                    {path.replace(/^professional\./, '').replaceAll('.', ' › ')}
                    : {errors.join(' ')}
                  </li>
                ))}
              </ul>
            )}
            {state === 'conflict' && (
              <button
                type="button"
                className="text-link"
                onClick={() => void reload()}
                disabled={busy}
              >
                Reload latest saved version
              </button>
            )}
          </div>
        )}
        <div
          className="mobile-editor-toggle"
          role="group"
          aria-label="Editor view"
        >
          <button
            type="button"
            aria-pressed={mobileView === 'edit'}
            onClick={() => setMobileView('edit')}
          >
            Edit
          </button>
          <button
            type="button"
            aria-pressed={mobileView === 'preview'}
            onClick={() => setMobileView('preview')}
          >
            Live preview
          </button>
        </div>
        <div className={`editor-layout mobile-show-${mobileView}`}>
          <div className="editor-fields">
            {step === 'content' ? (
              <fieldset disabled={locked} className="editor-fieldset">
                <div className="studio-title-block">
                  <h1>Complete the content of your card</h1>
                  <input
                    id="card-label"
                    aria-label="Internal card name"
                    className="studio-name-input"
                    value={form.label}
                    maxLength={120}
                    required
                    placeholder="Name of your card…"
                    onChange={(event) =>
                      update({ ...form, label: event.target.value })
                    }
                  />
                  {errorFor('label') && (
                    <p className="field-error">{errorFor('label')}</p>
                  )}
                </div>
                <div className="studio-toolbar-row">
                  <div
                    className="studio-tabs"
                    role="group"
                    aria-label="This card represents"
                  >
                    {(
                      [
                        'individual',
                        'company',
                        'agency',
                        'organization',
                      ] as const
                    ).map((entityType) => (
                      <button
                        key={entityType}
                        type="button"
                        aria-pressed={
                          (form.draft.profile.entityType ?? 'individual') ===
                          entityType
                        }
                        onClick={() =>
                          draft({
                            ...form.draft,
                            profile: { ...form.draft.profile, entityType },
                          })
                        }
                      >
                        {entityType[0]!.toUpperCase() + entityType.slice(1)}
                      </button>
                    ))}
                  </div>
                  <div className="inline-actions">
                    <button
                      type="button"
                      className="studio-expand-btn"
                      onClick={() => toggleAllSections(true)}
                    >
                      ⤢ Expand all
                    </button>
                    <button
                      type="button"
                      className="studio-expand-btn"
                      onClick={() => toggleAllSections(false)}
                    >
                      ⤡ Collapse all
                    </button>
                  </div>
                </div>

                <AppearanceSection
                  draft={form.draft}
                  onChange={(fn) => draft(fn(latest.current.draft))}
                />

                <AccordionCard
                  icon="info"
                  title="Basic Information"
                  subtitle="Add essential information."
                  badge={`${form.draft.contacts.length} contacts`}
                  groupName="card-editor"
                >
                  <SubSection
                    title={isOrg ? 'About organization' : 'About you'}
                    defaultOpen
                  >
                    <ImageSlot
                      label={isOrg ? 'Company / brand logo' : 'Profile photo'}
                      purpose="profile"
                      assetId={form.draft.professional.media.avatar}
                      onChange={(avatar) =>
                        draft({
                          ...form.draft,
                          professional: {
                            ...form.draft.professional,
                            media: {
                              ...form.draft.professional.media,
                              avatar,
                            },
                            download:
                              !form.draft.professional.media.avatar && avatar
                                ? {
                                    ...form.draft.professional.download,
                                    includePhoto: true,
                                  }
                                : form.draft.professional.download,
                          },
                        })
                      }
                    />
                    <ToggleSwitch
                      label="Include profile photo / logo in downloaded .vcf contact"
                      checked={form.draft.professional.download.includePhoto}
                      onChange={(includePhoto) =>
                        draft({
                          ...form.draft,
                          professional: {
                            ...form.draft.professional,
                            download: {
                              ...form.draft.professional.download,
                              includePhoto,
                            },
                          },
                        })
                      }
                    />
                    <ImageSlot
                      label="Cover image"
                      purpose="cover"
                      assetId={form.draft.professional.media.cover}
                      onChange={(cover) =>
                        draft({
                          ...form.draft,
                          professional: {
                            ...form.draft.professional,
                            media: { ...form.draft.professional.media, cover },
                          },
                        })
                      }
                    />
                    {profileField(
                      'displayName',
                      isOrg
                        ? 'Company, agency or organization name'
                        : 'Display name',
                    )}
                    <div className="field-grid">
                      <div className="field">
                        <label htmlFor="prof-first-name">
                          {isOrg ? 'Contact first name (optional)' : 'Name'}
                        </label>
                        <input
                          id="prof-first-name"
                          value={form.draft.professional.firstName}
                          maxLength={100}
                          onChange={(e) =>
                            draft({
                              ...form.draft,
                              professional: {
                                ...form.draft.professional,
                                firstName: e.target.value,
                              },
                            })
                          }
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="prof-last-name">
                          {isOrg ? 'Contact last name (optional)' : 'Surname'}
                        </label>
                        <input
                          id="prof-last-name"
                          value={form.draft.professional.lastName}
                          maxLength={100}
                          onChange={(e) =>
                            draft({
                              ...form.draft,
                              professional: {
                                ...form.draft.professional,
                                lastName: e.target.value,
                              },
                            })
                          }
                        />
                      </div>
                    </div>
                    {profileField(
                      'title',
                      isOrg ? 'Tagline or specialty' : 'Title',
                    )}
                    {profileField(
                      'organization',
                      'Organization or parent company (optional)',
                    )}
                  </SubSection>

                  <SubSection title="Contact info" defaultOpen={false}>
                    <div className="contact-group-head">
                      <strong>Telephone</strong>
                      <button
                        type="button"
                        className="pill-btn-outline"
                        disabled={form.draft.contacts.length >= 10}
                        onClick={() => addContact('phone')}
                      >
                        + Add Phone
                      </button>
                    </div>
                    {phones.map(({ c: contact, idx: index }) => (
                      <div className="contact-row-bar" key={contact.id}>
                        <div className="contact-row-inputs">
                          <div className="field">
                            <label htmlFor={`contact-${contact.id}-label`}>
                              Label
                            </label>
                            <input
                              id={`contact-${contact.id}-label`}
                              value={contact.label}
                              maxLength={50}
                              placeholder="Mobile Phone"
                              onChange={(event) =>
                                draft({
                                  ...form.draft,
                                  contacts: form.draft.contacts.map((item) =>
                                    item.id === contact.id
                                      ? { ...item, label: event.target.value }
                                      : item,
                                  ),
                                })
                              }
                            />
                          </div>
                          <div className="field">
                            <label htmlFor={`contact-${contact.id}-code`}>
                              Code
                            </label>
                            <input
                              id={`contact-${contact.id}-code`}
                              value={contact.countryCode ?? ''}
                              maxLength={12}
                              type="tel"
                              placeholder="+880"
                              aria-invalid={
                                !!errorFor(`contacts.${index}.countryCode`) ||
                                (!!contact.countryCode?.trim() &&
                                  !/^\+[0-9]{1,4}$/.test(
                                    contact.countryCode.trim(),
                                  ))
                              }
                              onChange={(e) => {
                                const raw = e.target.value.replace(
                                  /[^0-9+]/g,
                                  '',
                                );
                                draft({
                                  ...form.draft,
                                  contacts: form.draft.contacts.map((item) =>
                                    item.id === contact.id
                                      ? { ...item, countryCode: raw }
                                      : item,
                                  ),
                                });
                              }}
                            />
                          </div>
                          <div className="field">
                            <label htmlFor={`contact-${contact.id}-value`}>
                              Phone number
                            </label>
                            <input
                              id={`contact-${contact.id}-value`}
                              value={contact.value}
                              maxLength={2048}
                              type="tel"
                              placeholder="1712 345678"
                              onChange={(event) =>
                                draft({
                                  ...form.draft,
                                  contacts: form.draft.contacts.map((item) =>
                                    item.id === contact.id
                                      ? { ...item, value: event.target.value }
                                      : item,
                                  ),
                                })
                              }
                              aria-invalid={
                                !!errorFor(`contacts.${index}.value`)
                              }
                            />
                          </div>
                        </div>
                        {errorFor(`contacts.${index}.value`) && (
                          <p className="field-error">
                            {errorFor(`contacts.${index}.value`)}
                          </p>
                        )}
                        {errorFor(`contacts.${index}.countryCode`) && (
                          <p className="field-error">
                            {errorFor(`contacts.${index}.countryCode`)}
                          </p>
                        )}
                        <div className="contact-row-footer">
                          <Select
                            label={`Phone ${index + 1} category`}
                            value={contact.type ?? 'mobile'}
                            options={['mobile', 'work', 'home', 'fax', 'other']}
                            onChange={(type) =>
                              draft({
                                ...form.draft,
                                contacts: form.draft.contacts.map((item) =>
                                  item.id === contact.id
                                    ? { ...item, type }
                                    : item,
                                ),
                              })
                            }
                          />
                          <div className="inline-actions">
                            <label className="check-label">
                              <input
                                type="checkbox"
                                checked={contact.primary ?? false}
                                onChange={(e) =>
                                  draft({
                                    ...form.draft,
                                    contacts: form.draft.contacts.map((c) =>
                                      c.id === contact.id
                                        ? { ...c, primary: e.target.checked }
                                        : c.kind === contact.kind
                                          ? { ...c, primary: false }
                                          : c,
                                    ),
                                  })
                                }
                              />
                              Primary
                            </label>
                            <label className="check-label">
                              <input
                                type="checkbox"
                                checked={contact.visible}
                                onChange={(e) =>
                                  draft({
                                    ...form.draft,
                                    contacts: form.draft.contacts.map((item) =>
                                      item.id === contact.id
                                        ? { ...item, visible: e.target.checked }
                                        : item,
                                    ),
                                  })
                                }
                              />
                              Show
                            </label>
                            <button
                              type="button"
                              className="icon-action-btn"
                              aria-label={`Remove contact ${index + 1}`}
                              onClick={() =>
                                draft({
                                  ...form.draft,
                                  contacts: form.draft.contacts.filter(
                                    (item) => item.id !== contact.id,
                                  ),
                                })
                              }
                            >
                              <StudioIcon name="trash" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}

                    <div className="contact-group-head">
                      <strong>Email</strong>
                      <button
                        type="button"
                        className="pill-btn-outline"
                        disabled={form.draft.contacts.length >= 10}
                        onClick={() => addContact('email')}
                      >
                        + Add email
                      </button>
                    </div>
                    {emails.map(({ c: contact, idx: index }) => (
                      <div className="contact-row-bar" key={contact.id}>
                        <div className="contact-row-inputs">
                          <div className="field">
                            <label htmlFor={`contact-${contact.id}-label`}>
                              Label
                            </label>
                            <input
                              id={`contact-${contact.id}-label`}
                              value={contact.label}
                              maxLength={50}
                              placeholder="Email"
                              onChange={(event) =>
                                draft({
                                  ...form.draft,
                                  contacts: form.draft.contacts.map((item) =>
                                    item.id === contact.id
                                      ? { ...item, label: event.target.value }
                                      : item,
                                  ),
                                })
                              }
                            />
                          </div>
                          <div className="field">
                            <label htmlFor={`contact-${contact.id}-value`}>
                              Email address
                            </label>
                            <input
                              id={`contact-${contact.id}-value`}
                              value={contact.value}
                              maxLength={2048}
                              type="email"
                              placeholder="hello@company.com"
                              onChange={(event) =>
                                draft({
                                  ...form.draft,
                                  contacts: form.draft.contacts.map((item) =>
                                    item.id === contact.id
                                      ? { ...item, value: event.target.value }
                                      : item,
                                  ),
                                })
                              }
                              aria-invalid={
                                !!errorFor(`contacts.${index}.value`)
                              }
                            />
                          </div>
                        </div>
                        {errorFor(`contacts.${index}.value`) && (
                          <p className="field-error">
                            {errorFor(`contacts.${index}.value`)}
                          </p>
                        )}
                        <div className="contact-row-footer">
                          <div className="inline-actions">
                            <label className="check-label">
                              <input
                                type="checkbox"
                                checked={contact.primary ?? false}
                                onChange={(e) =>
                                  draft({
                                    ...form.draft,
                                    contacts: form.draft.contacts.map((c) =>
                                      c.id === contact.id
                                        ? { ...c, primary: e.target.checked }
                                        : c.kind === contact.kind
                                          ? { ...c, primary: false }
                                          : c,
                                    ),
                                  })
                                }
                              />
                              Primary
                            </label>
                            <label className="check-label">
                              <input
                                type="checkbox"
                                checked={contact.visible}
                                onChange={(e) =>
                                  draft({
                                    ...form.draft,
                                    contacts: form.draft.contacts.map((item) =>
                                      item.id === contact.id
                                        ? { ...item, visible: e.target.checked }
                                        : item,
                                    ),
                                  })
                                }
                              />
                              Show
                            </label>
                          </div>
                          <button
                            type="button"
                            className="icon-action-btn"
                            aria-label={`Remove contact ${index + 1}`}
                            onClick={() =>
                              draft({
                                ...form.draft,
                                contacts: form.draft.contacts.filter(
                                  (item) => item.id !== contact.id,
                                ),
                              })
                            }
                          >
                            <StudioIcon name="trash" />
                          </button>
                        </div>
                      </div>
                    ))}

                    <div className="contact-group-head">
                      <strong>Website</strong>
                      <button
                        type="button"
                        className="pill-btn-outline"
                        disabled={form.draft.contacts.length >= 10}
                        onClick={() => addContact('website')}
                      >
                        + Add website
                      </button>
                    </div>
                    {websites.map(({ c: contact, idx: index }) => (
                      <div className="contact-row-bar" key={contact.id}>
                        <div className="contact-row-inputs">
                          <div className="field">
                            <label htmlFor={`contact-${contact.id}-label`}>
                              Label
                            </label>
                            <input
                              id={`contact-${contact.id}-label`}
                              value={contact.label}
                              maxLength={50}
                              placeholder="Website"
                              onChange={(event) =>
                                draft({
                                  ...form.draft,
                                  contacts: form.draft.contacts.map((item) =>
                                    item.id === contact.id
                                      ? { ...item, label: event.target.value }
                                      : item,
                                  ),
                                })
                              }
                            />
                          </div>
                          <div className="field">
                            <label htmlFor={`contact-${contact.id}-value`}>
                              HTTPS URL
                            </label>
                            <input
                              id={`contact-${contact.id}-value`}
                              value={contact.value}
                              maxLength={2048}
                              type="url"
                              placeholder="https://example.com"
                              onChange={(event) =>
                                draft({
                                  ...form.draft,
                                  contacts: form.draft.contacts.map((item) =>
                                    item.id === contact.id
                                      ? { ...item, value: event.target.value }
                                      : item,
                                  ),
                                })
                              }
                              aria-invalid={
                                !!errorFor(`contacts.${index}.value`)
                              }
                            />
                          </div>
                        </div>
                        {errorFor(`contacts.${index}.value`) && (
                          <p className="field-error">
                            {errorFor(`contacts.${index}.value`)}
                          </p>
                        )}
                        <div className="contact-row-footer">
                          <label className="check-label">
                            <input
                              type="checkbox"
                              checked={contact.visible}
                              onChange={(e) =>
                                draft({
                                  ...form.draft,
                                  contacts: form.draft.contacts.map((item) =>
                                    item.id === contact.id
                                      ? { ...item, visible: e.target.checked }
                                      : item,
                                  ),
                                })
                              }
                            />
                            Show
                          </label>
                          <button
                            type="button"
                            className="icon-action-btn"
                            aria-label={`Remove contact ${index + 1}`}
                            onClick={() =>
                              draft({
                                ...form.draft,
                                contacts: form.draft.contacts.filter(
                                  (item) => item.id !== contact.id,
                                ),
                              })
                            }
                          >
                            <StudioIcon name="trash" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </SubSection>

                  <LocationSubSection
                    draft={form.draft}
                    onChange={(fn) => draft(fn(latest.current.draft))}
                  />
                  <RichSummary draft={form.draft} onChange={draft} />
                </AccordionCard>

                <ProfessionalFields
                  draft={form.draft}
                  onChange={(fn) => draft(fn(latest.current.draft))}
                />

                <PresetControls
                  cardId={card.id}
                  kind="card"
                  capture={save}
                  disabled={busy || !ready}
                  apply={(p) => {
                    if (p.kind === 'card')
                      draft({
                        ...latest.current.draft,
                        appearance: p.data.appearance,
                        sections: p.data.sections,
                        professional: {
                          ...latest.current.draft.professional,
                          media: {
                            ...latest.current.draft.professional.media,
                            layout: p.data.galleryLayout,
                          },
                        },
                      });
                  }}
                />

                <AccordionCard
                  icon="sliders"
                  title="Section order & visibility"
                  subtitle="Reorder or hide sections on your public card."
                  badge={`${form.draft.sections.filter((s) => s.visible).length} visible`}
                  groupName="card-editor"
                >
                  <div className="form-stack">
                    <ol className="section-order" aria-label="Section order">
                      {form.draft.sections.map((section, index) => (
                        <li
                          key={section.id}
                          draggable
                          onDragStart={(event) =>
                            event.dataTransfer.setData('text/plain', section.id)
                          }
                          onDragOver={(event) => event.preventDefault()}
                          onDrop={(event) => {
                            event.preventDefault();
                            const from = form.draft.sections.findIndex(
                              (item) =>
                                item.id ===
                                event.dataTransfer.getData('text/plain'),
                            );
                            if (from >= 0) moveSection(from, index - from);
                          }}
                        >
                          <label className="check-label">
                            <input
                              type="checkbox"
                              checked={section.visible}
                              onChange={(event) =>
                                draft({
                                  ...form.draft,
                                  sections: form.draft.sections.map((item) =>
                                    item.id === section.id
                                      ? {
                                          ...item,
                                          visible: event.target.checked,
                                        }
                                      : item,
                                  ),
                                })
                              }
                            />
                            Show {section.id}
                          </label>
                          <div>
                            <button
                              type="button"
                              className="small-button"
                              disabled={index === 0}
                              aria-label={`Move ${section.id} up`}
                              onClick={() => moveSection(index, -1)}
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              className="small-button"
                              disabled={
                                index === form.draft.sections.length - 1
                              }
                              aria-label={`Move ${section.id} down`}
                              onClick={() => moveSection(index, 1)}
                            >
                              ↓
                            </button>
                          </div>
                        </li>
                      ))}
                    </ol>
                    {sectionIds
                      .filter(
                        (id) => !form.draft.sections.some((s) => s.id === id),
                      )
                      .map((id) => (
                        <button
                          key={id}
                          type="button"
                          className="small-button"
                          onClick={() =>
                            draft({
                              ...form.draft,
                              sections: [
                                ...form.draft.sections,
                                { id, visible: true },
                              ],
                            })
                          }
                        >
                          Add {id} section
                        </button>
                      ))}
                  </div>
                </AccordionCard>
              </fieldset>
            ) : (
              <div>
                <section className="panel">
                  <h2>Review your card</h2>
                  <p className="muted">
                    Publishing validates this draft and commits a separate
                    immutable public snapshot. Later edits remain private until
                    you publish again.
                  </p>
                  <dl className="detail-list">
                    <div>
                      <dt>Status</dt>
                      <dd>{card.status}</dd>
                    </div>
                    <div>
                      <dt>Revision</dt>
                      <dd>{card.revision}</dd>
                    </div>
                  </dl>
                  <div className="inline-actions">
                    {card.status !== 'archived' ? (
                      <button
                        className="button button-primary"
                        type="button"
                        disabled={busy || state === 'conflict'}
                        onClick={() => void action('publish')}
                      >
                        {busy
                          ? 'Working…'
                          : card.status === 'published'
                            ? 'Republish card'
                            : 'Publish card'}
                      </button>
                    ) : (
                      <button
                        className="button button-primary"
                        type="button"
                        disabled={busy}
                        onClick={() => void action('restore')}
                      >
                        Restore as unpublished
                      </button>
                    )}
                    {card.status === 'published' && (
                      <button
                        className="button button-secondary"
                        type="button"
                        disabled={busy}
                        onClick={() => void action('unpublish')}
                      >
                        Unpublish
                      </button>
                    )}
                  </div>
                </section>
                <section className="panel">
                  <h2>Stable public link</h2>
                  <p className="address-value">{card.stableUrl}</p>
                  <p className="field-help">
                    This immutable URL stays the same when you edit content or
                    rename the alias. QR design uses this exact URL.
                  </p>
                  {card.status === 'published' && (
                    <a
                      className="text-link"
                      href={card.stableUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open published card ↗
                    </a>
                  )}
                  <a
                    className="text-link saved-preview-link"
                    href={`/dashboard/cards/${card.id}/preview`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open saved private preview ↗
                  </a>
                </section>
                <section className="panel">
                  <h2>Share alias</h2>
                  <p className="field-help">
                    Optional: lowercase letters, numbers and hyphens, 3–64
                    characters. Earlier aliases remain attached to this card.
                  </p>
                  <div className="field">
                    <label htmlFor="card-alias">Alias</label>
                    <input
                      id="card-alias"
                      value={alias}
                      maxLength={64}
                      onChange={(event) => setAlias(event.target.value)}
                      disabled={locked}
                    />
                  </div>
                  <button
                    className="button button-secondary"
                    type="button"
                    disabled={locked || state === 'conflict'}
                    onClick={() => void saveAlias()}
                  >
                    Save alias
                  </button>
                  <p className="address-value">{card.shareUrl}</p>
                  <ShareControls
                    url={card.shareUrl}
                    title={card.draft.profile.displayName || card.label}
                  />
                </section>
                <section className="panel">
                  <h2>Card management</h2>
                  <div className="inline-actions">
                    <button
                      className="button button-secondary"
                      type="button"
                      disabled={busy || state === 'conflict'}
                      onClick={() => void action('clone')}
                    >
                      Clone card
                    </button>
                    {card.status !== 'archived' && (
                      <button
                        className="button button-danger"
                        type="button"
                        disabled={busy || state === 'conflict'}
                        onClick={() => void action('archive')}
                      >
                        Archive card
                      </button>
                    )}
                  </div>
                </section>
              </div>
            )}
          </div>
          <aside className="editor-preview" aria-label="Live card preview">
            <div className="phone-preview-shell">
              <div className="phone-preview-top">
                <span className="phone-preview-brand">
                  <StudioIcon name="content" />
                  vCard Plus
                </span>
                <div
                  className="studio-tabs"
                  role="group"
                  aria-label="Preview size"
                >
                  <button
                    type="button"
                    aria-pressed={previewWidth === 'mobile'}
                    onClick={() => setPreviewWidth('mobile')}
                  >
                    Mobile
                  </button>
                  <button
                    type="button"
                    aria-pressed={previewWidth === 'desktop'}
                    onClick={() => setPreviewWidth('desktop')}
                  >
                    Desktop
                  </button>
                </div>
              </div>
              <div
                className={`phone-bezel${previewWidth === 'desktop' ? ' phone-bezel-desktop' : ''}`}
              >
                <PublicCardView content={previewContent} headingLevel={2} />
              </div>
            </div>
          </aside>
        </div>
      </main>
    </ContentValidation.Provider>
  );
}
