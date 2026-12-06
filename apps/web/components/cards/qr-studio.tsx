'use client';
/* eslint-disable @next/next/no-img-element -- QR previews are already rendered policy-checked self-contained SVGs, not public optimizer inputs. */
import { qrPresets, QrPresetPreview } from './preset-gallery';
import { PresetControls } from '../management/preset-controls';
import { useState, useEffect, useRef, useCallback } from 'react';
import {
  emptyQrDesign,
  qrDesignSchema,
  qrStateSchema,
  qrPreviewResponseSchema,
  type QrDesign,
  type QrPaint,
  type QrState,
  type QrVerification,
} from '@vcard/contracts';
import { useHydrated } from '../../lib/use-hydrated';
import { ClientFault, mutate } from '../../lib/client-api';
import {
  Select,
  Check,
  NumberField,
  Text,
  ImageSlot,
  ContentValidation,
} from './fields';
import {
  AccordionCard,
  ColorHexInput,
  QrCorrectionSvg,
  QrCornerSvg,
  QrFrameSvg,
  QrLogoSvg,
  QrModuleSvg,
  StudioIcon,
  ToggleSwitch,
} from './studio-ui';
type Preview = {
  payload: string;
  svg: string;
  verification: QrVerification;
  warnings: string[];
};
function PaintFields({
  name,
  value,
  onChange,
}: {
  name: string;
  value: QrPaint;
  onChange: (p: QrPaint) => void;
}) {
  const isGradient = value.kind !== 'solid';
  return (
    <div className="studio-soft-box">
      <strong style={{ fontSize: '0.84rem', color: '#334155' }}>{name}</strong>
      <ToggleSwitch
        label="Use gradients?"
        checked={isGradient}
        onChange={(enabled) =>
          onChange({ ...value, kind: enabled ? 'linear' : 'solid' })
        }
      />
      <div className="studio-color-row">
        <ColorHexInput
          label={isGradient ? 'Start color' : 'Color'}
          value={value.color}
          onChange={(color) => onChange({ ...value, color })}
        />
        {isGradient && (
          <ColorHexInput
            label="End color"
            value={value.endColor}
            onChange={(endColor) => onChange({ ...value, endColor })}
          />
        )}
      </div>
      {isGradient && (
        <div className="studio-color-row">
          <div className="studio-tabs" role="group" aria-label={`${name} gradient type`}>
            {(['linear', 'radial'] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                aria-pressed={value.kind === kind}
                onClick={() => onChange({ ...value, kind })}
              >
                {kind[0]!.toUpperCase() + kind.slice(1)}
              </button>
            ))}
          </div>
          {value.kind === 'linear' && (
            <NumberField
              label="Angle (°)"
              min={0}
              max={360}
              value={value.angle}
              onChange={(angle) => {
                if (angle !== null) onChange({ ...value, angle });
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
export function QrStudio({ initial }: { initial: QrState }) {
  const ready = useHydrated();
  const [state, setState] = useState(initial),
    [draftDesign, setDesign] = useState(initial.design),
    [status, setStatus] = useState<
      'saved' | 'editing' | 'saving' | 'error' | 'conflict'
    >('saved'),
    [message, setMessage] = useState(''),
    [errors, setErrors] = useState<Record<string, string[]>>({});
  const [actionError, setActionError] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [qrTab, setQrTab] = useState<'design' | 'templates'>('design');
  const [mobileView, setMobileView] = useState<'design' | 'preview'>('design');
  const [source, setSource] = useState<'draft' | 'published'>('draft'),
    [preview, setPreview] = useState<Preview | null>(null),
    [previewError, setPreviewError] = useState(''),
    [previewBusy, setPreviewBusy] = useState(false),
    [retry, setRetry] = useState(0),
    [busy, setBusy] = useState(false),
    [pixels, setPixels] = useState<'256' | '512' | '1024' | '2048'>('1024'),
    [printMm, setPrintMm] = useState<'30' | '50' | '75' | '100'>('50'),
    [backing, setBacking] = useState<'white' | 'black'>('white');
  const design =
    source === 'published' && state.publishedDesign
      ? state.publishedDesign
      : draftDesign;
  const current = useRef(state);
  current.current = state;
  const latest = useRef(draftDesign);
  latest.current = draftDesign;
  const saved = useRef(JSON.stringify(draftDesign));
  const promise = useRef<Promise<QrState> | null>(null);
  const allowLeave = useRef(false);
  const previewSequence = useRef(0);
  const dirty = JSON.stringify(draftDesign) !== saved.current;
  const renderDesign = source === 'draft' ? draftDesign : state.publishedDesign;
  function update(next: QrDesign) {
    latest.current = next;
    setDesign(next);
    setStatus((s) => (s === 'conflict' ? 'conflict' : 'editing'));
    setErrors({});
    setActionError(false);
    if (status !== 'conflict') setMessage('');
  }
  const save = useCallback(async function persist(): Promise<QrState> {
    if (promise.current) {
      await promise.current;
      return persist();
    }
    const payload = structuredClone(latest.current),
      snapshot = JSON.stringify(payload);
    if (snapshot === saved.current) return current.current;
    const parsed = qrDesignSchema.safeParse(payload);
    if (!parsed.success) {
      const fields: Record<string, string[]> = {};
      for (const e of parsed.error.issues)
        (fields[e.path.join('.')] ??= []).push(e.message);
      setErrors(fields);
      setStatus('error');
      setMessage(
        'Check the highlighted QR settings. Your local design is preserved.',
      );
      throw new ClientFault('Check QR settings.');
    }
    setStatus('saving');
    setMessage('');
    const task = (async () =>
      qrStateSchema.parse(
        await (
          await mutate(`/cards/${current.current.id}/qr`, 'PATCH', {
            expectedRevision: current.current.revision,
            design: parsed.data,
          })
        ).json(),
      ))();
    promise.current = task;
    try {
      const result = await task;
      current.current = result;
      saved.current = snapshot;
      setState(result);
      setStatus(
        JSON.stringify(latest.current) === snapshot ? 'saved' : 'editing',
      );
      return result;
    } catch (e) {
      const fault =
        e instanceof ClientFault
          ? e
          : new ClientFault(
              'Save failed. Your QR changes are still here. Retry saving.',
            );
      setStatus(fault.code === 'REVISION_CONFLICT' ? 'conflict' : 'error');
      setMessage(fault.message);
      setErrors(fault.fieldErrors);
      throw fault;
    } finally {
      promise.current = null;
    }
  }, []);
  useEffect(() => {
    if (
      !dirty ||
      status !== 'editing' ||
      busy ||
      uploading ||
      state.status === 'archived'
    )
      return;
    const timer = setTimeout(() => {
      void save().catch(() => undefined);
    }, 700);
    return () => clearTimeout(timer);
  }, [draftDesign, dirty, status, busy, uploading, state.status, save]);
  useEffect(() => {
    function unload(e: BeforeUnloadEvent) {
      if ((dirty || uploading) && !allowLeave.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    }
    function click(e: MouseEvent) {
      if (
        (!dirty && !uploading) ||
        allowLeave.current ||
        !(e.target instanceof Element)
      )
        return;
      const a = e.target.closest('a');
      if (!a || a.target === '_blank' || a.download) return;
      if (
        !confirm(
          'Leave with unsaved QR changes or an upload in progress? Your local design may be lost.',
        )
      ) {
        e.preventDefault();
        e.stopPropagation();
      } else allowLeave.current = true;
    }
    addEventListener('beforeunload', unload);
    document.addEventListener('click', click, true);
    return () => {
      removeEventListener('beforeunload', unload);
      document.removeEventListener('click', click, true);
    };
  }, [dirty, uploading]);
  useEffect(() => {
    const sequence = ++previewSequence.current,
      controller = new AbortController();
    setPreview(null);
    setPreviewError('');
    if (uploading && source === 'draft') {
      setPreviewBusy(true);
      return;
    }
    if (!renderDesign) {
      setPreviewBusy(false);
      return;
    }
    setPreviewBusy(true);
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const result = qrPreviewResponseSchema.parse(
            await (
              await mutate(
                `/cards/${initial.id}/qr/preview`,
                'POST',
                { design: renderDesign, pixels: 512 },
                controller.signal,
              )
            ).json(),
          );
          if (
            previewSequence.current === sequence &&
            !controller.signal.aborted
          )
            setPreview(result);
        } catch (e) {
          if (
            !controller.signal.aborted &&
            previewSequence.current === sequence
          )
            setPreviewError(
              e instanceof Error ? e.message : 'Preview failed. Retry.',
            );
        } finally {
          if (
            !controller.signal.aborted &&
            previewSequence.current === sequence
          )
            setPreviewBusy(false);
        }
      })();
    }, 500);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [renderDesign, initial.id, retry, uploading, source]);
  async function reload() {
    if (uploading) return;
    if (
      dirty &&
      !confirm('Discard local QR changes and load the latest saved design?')
    )
      return;
    setBusy(true);
    try {
      const response = await fetch(`/api/v1/cards/${state.id}/qr`, {
        cache: 'no-store',
      });
      if (!response.ok) throw new Error();
      const next = qrStateSchema.parse(await response.json());
      current.current = next;
      latest.current = next.design;
      saved.current = JSON.stringify(next.design);
      setDesign(next.design);
      setState(next);
      setStatus('saved');
      setErrors({});
      setMessage('Latest saved QR loaded.');
    } catch {
      setMessage('Could not reload. Your local QR design is still here.');
    } finally {
      setBusy(false);
    }
  }
  async function nextStep() {
    if (status === 'conflict' || uploading) return;
    setBusy(true);
    try {
      await save();
      if (JSON.stringify(latest.current) !== saved.current) await save();
      allowLeave.current = true;
      window.location.assign(
        new URL(
          `/dashboard/cards/${state.id}/edit?step=review`,
          window.location.origin,
        ).href,
      );
    } catch {
      /* Save reports the error and retains the local design. */
    } finally {
      setBusy(false);
    }
  }
  async function download(format: 'png' | 'svg' | 'pdf') {
    if (status === 'conflict' || dirty || uploading) return;
    setBusy(true);
    setMessage('');
    setActionError(false);
    try {
      const result = await mutate(`/cards/${state.id}/qr/export`, 'POST', {
        expectedRevision: current.current.revision,
        source,
        format,
        pixels: Number(pixels),
        printMm: Number(printMm),
      });
      const blob = await result.blob(),
        url = URL.createObjectURL(blob),
        anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `card-${state.publicId}-qr-${source}.${format}`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage(
        `${format.toUpperCase()} downloaded. The exported raster decoded to the exact stable URL.`,
      );
    } catch (e) {
      const fault =
        e instanceof ClientFault
          ? e
          : new ClientFault('Export failed. Retry or simplify the design.');
      setActionError(true);
      setMessage(fault.message);
      if (fault.code === 'REVISION_CONFLICT') setStatus('conflict');
    } finally {
      setBusy(false);
    }
  }
  const disabled =
    !ready ||
    busy ||
    uploading ||
    state.status === 'archived' ||
    source === 'published';
  return (
    <ContentValidation.Provider value={errors}>
      <main id="main-content" className="studio-shell qr-page">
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
            <a
              className="studio-step-pill step-done"
              href={`/dashboard/cards/${state.id}/edit`}
            >
              <span className="studio-step-num" aria-hidden="true">
                ✓
              </span>
              Content
            </a>
            <button
              type="button"
              className="studio-step-pill"
              aria-pressed="true"
            >
              <span className="studio-step-num">3</span>
              QR design
            </button>
            <button
              type="button"
              className="studio-step-pill"
              disabled={busy || uploading || status === 'conflict'}
              onClick={() => void nextStep()}
            >
              <span className="studio-step-num">4</span>
              Review &amp; publish
            </button>
          </div>
          <div className="studio-stepper-actions">
            <span className="studio-save-pill" role="status">
              {uploading
                ? 'Uploading…'
                : status === 'saving'
                  ? 'Saving…'
                  : status === 'conflict'
                    ? 'Conflict'
                    : status === 'error'
                      ? 'Save failed'
                      : dirty
                        ? 'Unsaved'
                        : 'Saved'}
            </span>
            <a
              className="pill-btn-outline"
              href={`/dashboard/cards/${state.id}/edit`}
            >
              ← Back
            </a>
            {dirty && (
              <button
                type="button"
                className="pill-btn-outline"
                disabled={disabled || status === 'conflict'}
                onClick={() => void save().catch(() => undefined)}
              >
                {status === 'error' ? 'Retry save' : 'Save'}
              </button>
            )}
            <button
              type="button"
              className="pill-btn-primary"
              disabled={busy || uploading || status === 'conflict'}
              onClick={() => void nextStep()}
            >
              Complete
            </button>
          </div>
        </header>
        {message && (
          <div
            role={
              status === 'conflict' || status === 'error' || actionError
                ? 'alert'
                : 'status'
            }
            className={`notice ${status === 'conflict' || status === 'error' || actionError ? 'notice-error' : 'notice-success'}`}
          >
            <p>{message}</p>
            {Object.keys(errors).length > 0 && (
              <ul>
                {Object.entries(errors).map(([path, m]) => (
                  <li key={path}>
                    {path}: {m.join(' ')}
                  </li>
                ))}
              </ul>
            )}
            {status === 'conflict' && (
              <button
                type="button"
                className="small-button"
                disabled={busy || uploading}
                onClick={() => void reload()}
              >
                Reload latest QR design
              </button>
            )}
          </div>
        )}
        <div
          className="mobile-editor-toggle"
          role="group"
          aria-label="QR studio view"
        >
          <button
            type="button"
            aria-pressed={mobileView === 'design'}
            onClick={() => setMobileView('design')}
          >
            Design settings
          </button>
          <button
            type="button"
            aria-pressed={mobileView === 'preview'}
            onClick={() => setMobileView('preview')}
          >
            QR preview
          </button>
        </div>
        <div className={`qr-layout mobile-qr-${mobileView}`}>
          <div className="qr-controls">
            <div className="studio-title-block">
              <h1>Design the QR</h1>
            </div>
            <div className="studio-toolbar-row">
              <div className="studio-tabs" role="group" aria-label="QR design mode">
                <button
                  type="button"
                  aria-pressed={qrTab === 'design'}
                  onClick={() => setQrTab('design')}
                >
                  Personalized design
                </button>
                <button
                  type="button"
                  aria-pressed={qrTab === 'templates'}
                  onClick={() => setQrTab('templates')}
                >
                  Templates ({qrPresets.length})
                </button>
              </div>
              {qrTab === 'design' && (
                <button
                  type="button"
                  className="studio-expand-btn"
                  onClick={() =>
                    document
                      .querySelectorAll<HTMLDetailsElement>(
                        '.qr-controls details.studio-card',
                      )
                      .forEach((section) => {
                        section.open = false;
                      })
                  }
                >
                  ⤡ Collapse all
                </button>
              )}
            </div>

            {qrTab === 'templates' ? (
              <div className="form-stack">
                <div className="studio-card">
                  <div className="studio-card-body">
                    <strong>Visual QR templates</strong>
                    <div
                      className="preset-gallery"
                      role="group"
                      aria-label="QR starting designs"
                    >
                      {qrPresets.map((preset) => (
                        <div
                          className="preset-tile"
                          key={preset.name}
                          data-selected={
                            JSON.stringify(design) ===
                            JSON.stringify(preset.design)
                          }
                        >
                          <QrPresetPreview
                            cardId={initial.id}
                            design={preset.design}
                          />
                          <button
                            type="button"
                            aria-pressed={
                              JSON.stringify(design) ===
                              JSON.stringify(preset.design)
                            }
                            disabled={disabled}
                            onClick={() => update(preset.design)}
                          >
                            Use {preset.name}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
                <PresetControls
                  cardId={initial.id}
                  kind="qr"
                  capture={save}
                  disabled={disabled}
                  apply={(p) => {
                    if (p.kind === 'qr') update(p.data);
                  }}
                />
              </div>
            ) : (
              <fieldset className="editor-fieldset" disabled={disabled}>
                <AccordionCard
                  icon="frame"
                  title="Frame"
                  subtitle="Define the QR code outline by choosing from preset frames."
                  badge={design.frame.kind}
                  defaultOpen
                  groupName="qr-editor"
                >
                  <div
                    className="qr-visual-grid"
                    role="group"
                    aria-label="QR frame"
                  >
                    {(
                      [
                        'none',
                        'outline',
                        'envelope',
                        'phone',
                        'ticket',
                        'banner',
                        'badge',
                        'ribbon',
                        'speech',
                        'card',
                        'bag',
                        'cup',
                        'cloche',
                      ] as const
                    ).map(
                      (kind) => (
                        <button
                          key={kind}
                          type="button"
                          className="qr-visual-tile"
                          aria-pressed={design.frame.kind === kind}
                          onClick={() =>
                            update({
                              ...design,
                              frame: { ...design.frame, kind },
                            })
                          }
                        >
                          <QrFrameSvg kind={kind} />
                          <span>{kind[0]!.toUpperCase() + kind.slice(1)}</span>
                        </button>
                      ),
                    )}
                  </div>
                  {design.frame.kind !== 'none' && (
                    <div className="studio-soft-box">
                      <Text
                        label="Frame CTA text"
                        value={design.frame.text}
                        max={40}
                        path="frame.text"
                        onChange={(text) =>
                          update({ ...design, frame: { ...design.frame, text } })
                        }
                        help="Up to 40 characters (Latin and Bengali supported)."
                      />
                      <div className="studio-color-row">
                        <ColorHexInput
                          label="Frame color"
                          value={design.frame.color}
                          onChange={(color) =>
                            update({
                              ...design,
                              frame: { ...design.frame, color },
                            })
                          }
                        />
                        <ColorHexInput
                          label="CTA text color"
                          value={design.frame.textColor}
                          onChange={(textColor) =>
                            update({
                              ...design,
                              frame: { ...design.frame, textColor },
                            })
                          }
                        />
                      </div>
                    </div>
                  )}
                </AccordionCard>

                <AccordionCard
                  icon="qr"
                  title="QR code style"
                  subtitle="Customize the central area of the QR code by combining shapes and colors."
                  badge={design.module}
                  groupName="qr-editor"
                >
                  <div
                    className="qr-visual-grid"
                    role="group"
                    aria-label="Module pattern"
                  >
                    {(
                      [
                        'square',
                        'rounded',
                        'dots',
                        'mixed',
                        'classy',
                        'horizontal',
                        'vertical',
                        'diamond',
                        'star',
                      ] as const
                    ).map(
                      (module) => (
                        <button
                          key={module}
                          type="button"
                          className="qr-visual-tile"
                          aria-pressed={design.module === module}
                          onClick={() => update({ ...design, module })}
                        >
                          <QrModuleSvg style={module} />
                          <span>
                            {module[0]!.toUpperCase() + module.slice(1)}
                          </span>
                        </button>
                      ),
                    )}
                  </div>
                  <div className="studio-info-banner">
                    <StudioIcon name="info" />
                    <span>
                      Remember! For optimal reading of the QR code, use high
                      contrast colors (a dark foreground on a light background).
                    </span>
                  </div>
                  <PaintFields
                    name="Foreground color"
                    value={design.foreground}
                    onChange={(foreground) => update({ ...design, foreground })}
                  />
                  <PaintFields
                    name="Background color"
                    value={design.background}
                    onChange={(background) => update({ ...design, background })}
                  />
                  <div className="inline-actions">
                    <Check
                      label="Transparent background"
                      value={design.transparent}
                      onChange={(transparent) =>
                        update({ ...design, transparent })
                      }
                    />
                    <ToggleSwitch
                      label="Invert colors"
                      checked={design.inverted}
                      onChange={(inverted) => update({ ...design, inverted })}
                    />
                  </div>
                </AccordionCard>

                <AccordionCard
                  icon="corners"
                  title="Corners"
                  subtitle="Modify the shape and color of the corners for a unique finish."
                  badge={`${design.corners.outer} / ${design.corners.eye}`}
                  groupName="qr-editor"
                >
                  <div className="field">
                    <span>Border style</span>
                    <div
                      className="qr-visual-grid"
                      role="group"
                      aria-label="Outer corner shape"
                    >
                      {(
                        [
                          'square',
                          'rounded',
                          'cushion',
                          'circle',
                          'leaf',
                          'cut',
                        ] as const
                      ).map(
                        (outer) => (
                          <button
                            key={outer}
                            type="button"
                            className="qr-visual-tile"
                            aria-pressed={design.corners.outer === outer}
                            onClick={() =>
                              update({
                                ...design,
                                corners: { ...design.corners, outer },
                              })
                            }
                          >
                            <QrCornerSvg part="outer" shape={outer} />
                            <span>
                              {outer[0]!.toUpperCase() + outer.slice(1)}
                            </span>
                          </button>
                        ),
                      )}
                    </div>
                  </div>
                  <div className="field">
                    <span>Center style</span>
                    <div
                      className="qr-visual-grid"
                      role="group"
                      aria-label="Center eye shape"
                    >
                      {(
                        [
                          'square',
                          'rounded',
                          'dot',
                          'diamond',
                          'star',
                          'plus',
                          'leaf',
                        ] as const
                      ).map((eye) => (
                        <button
                          key={eye}
                          type="button"
                          className="qr-visual-tile"
                          aria-pressed={design.corners.eye === eye}
                          onClick={() =>
                            update({
                              ...design,
                              corners: { ...design.corners, eye },
                            })
                          }
                        >
                          <QrCornerSvg part="eye" shape={eye} />
                          <span>{eye[0]!.toUpperCase() + eye.slice(1)}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <PaintFields
                    name="Border color"
                    value={design.corners.outerPaint}
                    onChange={(outerPaint) =>
                      update({
                        ...design,
                        corners: { ...design.corners, outerPaint },
                      })
                    }
                  />
                  <PaintFields
                    name="Center eye color"
                    value={design.corners.eyePaint}
                    onChange={(eyePaint) =>
                      update({
                        ...design,
                        corners: { ...design.corners, eyePaint },
                      })
                    }
                  />
                </AccordionCard>

                <AccordionCard
                  icon="sliders"
                  title="Error correction & quiet zone"
                  subtitle="Higher levels improve readability when using a logo or print wear."
                  badge={`Level ${design.correction}`}
                  groupName="qr-editor"
                >
                  <div
                    className="qr-correction-grid"
                    role="group"
                    aria-label="Error correction"
                  >
                    {(
                      [
                        ['Q', '25%'],
                        ['H', '30%'],
                        ['M', '15%'],
                        ['L', '7%'],
                      ] as const
                    ).map(([level, pct]) => (
                      <button
                        key={level}
                        type="button"
                        className="qr-correction-card"
                        aria-pressed={design.correction === level}
                        onClick={() =>
                          update({ ...design, correction: level })
                        }
                      >
                        <QrCorrectionSvg level={level} />
                        <span className="qr-correction-meta">
                          Level {level}
                          <span className="qr-correction-pct">{pct}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                  <NumberField
                    label="Quiet zone (modules)"
                    value={design.quietZone}
                    min={4}
                    max={16}
                    onChange={(quietZone) => {
                      if (quietZone !== null) update({ ...design, quietZone });
                    }}
                  />
                </AccordionCard>

                <AccordionCard
                  icon="logo"
                  title="Add logo"
                  subtitle="Add a central logo by uploading your image or choosing one of our designs."
                  badge={design.logo.kind}
                  groupName="qr-editor"
                >
                  <div
                    className="qr-visual-grid"
                    role="group"
                    aria-label="Logo"
                  >
                    {(
                      [
                        'none',
                        'whatsapp',
                        'link',
                        'location',
                        'wifi',
                        'vcard',
                        'email',
                        'scanme',
                        'diamond',
                        'plus',
                        'person',
                        'custom',
                      ] as const
                    ).map((kind) => (
                      <button
                        key={kind}
                        type="button"
                        className="qr-visual-tile"
                        aria-pressed={design.logo.kind === kind}
                        onClick={() =>
                          update({
                            ...design,
                            correction: kind === 'none' ? design.correction : 'H',
                            logo: { ...design.logo, kind },
                          })
                        }
                      >
                        <QrLogoSvg kind={kind} />
                        <span>{kind[0]!.toUpperCase() + kind.slice(1)}</span>
                      </button>
                    ))}
                  </div>
                  {design.logo.kind !== 'none' && (
                    <div className="studio-soft-box">
                      <div className="field-grid">
                        <NumberField
                          label="Logo width (%)"
                          value={Math.round(design.logo.size * 100)}
                          min={8}
                          max={20}
                          onChange={(value) => {
                            if (value !== null)
                              update({
                                ...design,
                                logo: { ...design.logo, size: value / 100 },
                              });
                          }}
                        />
                        <NumberField
                          label="Logo padding (modules)"
                          value={design.logo.padding}
                          min={0}
                          max={2}
                          onChange={(padding) => {
                            if (padding !== null)
                              update({
                                ...design,
                                logo: { ...design.logo, padding },
                              });
                          }}
                        />
                      </div>
                      {design.logo.kind === 'custom' && (
                        <ImageSlot
                          label="Add your logo"
                          onBusyChange={setUploading}
                          purpose="qr-logo"
                          assetId={design.logo.assetId}
                          onChange={(assetId) =>
                            update({
                              ...latest.current,
                              logo: {
                                ...latest.current.logo,
                                assetId,
                                kind: assetId ? 'custom' : 'none',
                              },
                            })
                          }
                        />
                      )}
                    </div>
                  )}
                </AccordionCard>

                <button
                  type="button"
                  className="pill-btn-outline"
                  onClick={() => {
                    if (
                      confirm(
                        'Reset this QR design to the original defaults? The payload stays the same.',
                      )
                    )
                      update(emptyQrDesign());
                  }}
                >
                  Reset QR design
                </button>
              </fieldset>
            )}
          </div>
          <aside
            className="qr-preview-column"
            aria-label="QR preview and exports"
          >
            <section className="phone-preview-shell">
              <div className="phone-preview-top">
                <span className="phone-preview-brand">
                  <StudioIcon name="qr" />
                  vCard Plus
                </span>
                <div
                  role="group"
                  aria-label="QR version"
                  className="studio-tabs"
                >
                  <button
                    type="button"
                    aria-pressed={source === 'draft'}
                    onClick={() => setSource('draft')}
                  >
                    Draft
                  </button>
                  <button
                    type="button"
                    aria-pressed={source === 'published'}
                    disabled={!state.publishedDesign}
                    onClick={() => setSource('published')}
                  >
                    Published
                  </button>
                </div>
              </div>
              <div className="studio-info-banner" style={{ marginBottom: '0.85rem' }}>
                <StudioIcon name="info" />
                <span>
                  IMPORTANT: Don&apos;t forget to test your QR code before
                  printing.
                </span>
              </div>
              {previewBusy && <p role="status">Rendering and decoding QR…</p>}
              {previewError && (
                <div className="notice notice-error" role="alert">
                  <p>{previewError}</p>
                  <button
                    type="button"
                    className="small-button"
                    onClick={() => setRetry((v) => v + 1)}
                  >
                    Retry QR preview
                  </button>
                </div>
              )}
              {preview && (
                <>
                  <div
                    className={`qr-image qr-print-image qr-backing-${backing}`}
                  >
                    <img
                      src={`data:image/svg+xml;base64,${btoa(preview.svg)}`}
                      width={512}
                      height={Math.round(
                        (512 * preview.verification.height) /
                          preview.verification.width,
                      )}
                      alt="Live QR code pointing to the stable card URL"
                    />
                  </div>
                  {renderDesign?.transparent && (
                    <Select
                      label="Preview backing surface"
                      value={backing}
                      options={['white', 'black']}
                      onChange={setBacking}
                    />
                  )}
                  <div
                    role="status"
                    className={`notice ${preview.verification.passed ? 'notice-success' : 'notice-error'}`}
                  >
                    <strong>
                      {preview.verification.passed
                        ? 'Decode verified'
                        : 'Decode failed'}
                    </strong>
                    <p>{preview.verification.message}</p>
                    <small>
                      {preview.verification.decoder} ·{' '}
                      {preview.verification.width} ×{' '}
                      {preview.verification.height}px
                    </small>
                  </div>
                  {preview.warnings.length > 0 && (
                    <ul
                      className="qr-warnings"
                      aria-label="Scanability warnings"
                    >
                      {preview.warnings.map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                    </ul>
                  )}
                </>
              )}
              <h3>Exact encoded payload</h3>
              <p className="address-value qr-payload">{state.payload}</p>
              <p className="field-help">
                Primary immutable URL. The alias, contact fields and design are
                not embedded. Automated decoding is not a guarantee for every
                camera or printing surface.
              </p>
            </section>
            <section className="panel">
              <h2>Download QR</h2>
              <button
                type="button"
                className="button button-secondary"
                disabled={
                  !ready ||
                  busy ||
                  uploading ||
                  dirty ||
                  status === 'conflict' ||
                  previewBusy ||
                  !preview?.verification.passed
                }
                onClick={() => window.print()}
              >
                Print QR
              </button>
              <p className="field-help">
                Print uses this verified preview. For exact physical sizing,
                download the PDF.
              </p>
              <Select
                label="Export width (pixels)"
                value={pixels}
                options={['256', '512', '1024', '2048']}
                onChange={setPixels}
              />
              <Select
                label="PDF print width (mm)"
                value={printMm}
                options={['30', '50', '75', '100']}
                onChange={setPrintMm}
              />
              <p className="field-help">
                Frames may add height; aspect ratio and quiet zone are
                preserved. PDF embeds the verified raster at this print width.
                Each download is decoded again at its requested size.
              </p>
              <div className="inline-actions">
                {(['png', 'svg', 'pdf'] as const).map((format) => (
                  <button
                    key={format}
                    type="button"
                    className="button button-primary"
                    disabled={
                      !ready ||
                      uploading ||
                      busy ||
                      dirty ||
                      status === 'conflict' ||
                      !preview?.verification.passed ||
                      previewBusy
                    }
                    onClick={() => void download(format)}
                  >
                    Download {format.toUpperCase()}
                  </button>
                ))}
              </div>
              <p className="field-help">
                Before printing a batch: inspect a 100%-scale proof, measure its
                clear margin, and scan with real Android/iPhone cameras in the
                intended lighting and on the intended material.
              </p>
            </section>
          </aside>
        </div>
      </main>
    </ContentValidation.Provider>
  );
}
