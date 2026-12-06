'use client';
import { useRef, useState } from 'react';
import type { CardDraft, RichParagraph } from '@vcard/contracts';
import { ColorHexInput, SubSection } from './studio-ui';
import { Order, reorder } from './fields';

export function RichSummary({
  draft,
  onChange,
}: {
  draft: CardDraft;
  onChange: (draft: CardDraft) => void;
}) {
  const history = useRef<{
    undo: Pick<CardDraft, 'summary' | 'professional'>[];
    redo: Pick<CardDraft, 'summary' | 'professional'>[];
  }>({ undo: [], redo: [] });
  const [counts, setCounts] = useState({ undo: 0, redo: 0 });
  const p = draft.professional;
  const isOrg = Boolean(
    draft.profile.entityType && draft.profile.entityType !== 'individual',
  );
  function change(paragraphs: RichParagraph[]) {
    history.current.undo.push({
      summary: draft.summary,
      professional: structuredClone(p),
    });
    if (history.current.undo.length > 50) history.current.undo.shift();
    history.current.redo = [];
    setCounts({ undo: history.current.undo.length, redo: 0 });
    onChange({
      ...draft,
      summary: paragraphs.map((r) => r.text).join('\n'),
      professional: { ...p, richSummary: paragraphs },
    });
  }
  function travel(from: 'undo' | 'redo', to: 'undo' | 'redo') {
    const item = history.current[from].pop();
    if (!item) return;
    history.current[to].push({
      summary: draft.summary,
      professional: structuredClone(p),
    });
    onChange({
      ...draft,
      summary: item.summary,
      professional: { ...p, richSummary: item.professional.richSummary },
    });
    setCounts({
      undo: history.current.undo.length,
      redo: history.current.redo.length,
    });
  }
  const paragraphs = p.richSummary.length
    ? p.richSummary
    : [
        {
          id: 'plain',
          text: draft.summary,
          bold: false,
          italic: false,
          underline: false,
          align: 'left' as const,
          size: 'normal' as const,
          color: null,
        },
      ];
  const patch = (index: number, next: Partial<RichParagraph>) =>
    change(
      paragraphs.map((r, i) => ({
        ...r,
        id: r.id === 'plain' ? crypto.randomUUID() : r.id,
        ...(index === i ? next : {}),
      })),
    );
  return (
    <SubSection
      title={isOrg ? 'About our organization' : 'Summary'}
      defaultOpen={false}
    >
      {paragraphs.map((r, i) => (
        <div key={i} className="form-stack">
          <div>
            <div
              className="rich-toolbar"
              role="group"
              aria-label={`Paragraph ${i + 1} formatting`}
            >
              <button
                type="button"
                disabled={!counts.undo}
                title="Undo"
                aria-label="Undo summary"
                onClick={() => travel('undo', 'redo')}
              >
                ↶
              </button>
              <button
                type="button"
                disabled={!counts.redo}
                title="Redo"
                aria-label="Redo summary"
                onClick={() => travel('redo', 'undo')}
              >
                ↷
              </button>
              <button
                type="button"
                aria-pressed={r.bold}
                onClick={() => patch(i, { bold: !r.bold })}
              >
                B
              </button>
              <button
                type="button"
                aria-pressed={r.italic}
                style={{ fontStyle: 'italic' }}
                onClick={() => patch(i, { italic: !r.italic })}
              >
                I
              </button>
              <button
                type="button"
                aria-pressed={r.underline}
                style={{ textDecoration: 'underline' }}
                onClick={() => patch(i, { underline: !r.underline })}
              >
                U
              </button>
              {(['small', 'normal', 'large'] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  aria-pressed={r.size === sz}
                  onClick={() => patch(i, { size: sz })}
                >
                  {sz === 'small' ? '13px' : sz === 'normal' ? '15px' : '18px'}
                </button>
              ))}
              {(['left', 'center', 'right'] as const).map((al) => (
                <button
                  key={al}
                  type="button"
                  aria-pressed={r.align === al}
                  onClick={() => patch(i, { align: al })}
                >
                  {al === 'left' ? '☰' : al === 'center' ? '≡' : '☷'}
                </button>
              ))}
            </div>
            <textarea
              className="rich-textarea-attached"
              aria-label={
                i === 0
                  ? isOrg
                    ? 'About our organization'
                    : 'Professional summary'
                  : `Summary paragraph ${i + 1}`
              }
              value={r.text}
              maxLength={2000}
              rows={3}
              placeholder={
                isOrg
                  ? 'Describe your company, services, or mission…'
                  : 'Share your background, specialties, or bio…'
              }
              onChange={(e) => patch(i, { text: e.target.value })}
            />
          </div>
          <div className="studio-color-row">
            <ColorHexInput
              label={`Paragraph ${i + 1} color`}
              value={r.color ?? draft.appearance.body}
              onChange={(color) => patch(i, { color })}
            />
            <button
              type="button"
              className="studio-expand-btn"
              onClick={() =>
                patch(i, {
                  color: null,
                  bold: false,
                  italic: false,
                  underline: false,
                  size: 'normal',
                  align: 'left',
                })
              }
            >
              Reset formatting
            </button>
            {paragraphs.length > 1 && (
              <Order
                name={`paragraph ${i + 1}`}
                index={i}
                count={paragraphs.length}
                onMove={(d) => change(reorder(paragraphs, i, d))}
                onRemove={() => change(paragraphs.filter((_, n) => n !== i))}
              />
            )}
          </div>
        </div>
      ))}
      <div className="inline-actions">
        <button
          type="button"
          className="pill-btn-outline"
          disabled={paragraphs.length >= 20}
          onClick={() =>
            change([
              ...paragraphs.map((r) => ({
                ...r,
                id: r.id === 'plain' ? crypto.randomUUID() : r.id,
              })),
              {
                id: crypto.randomUUID(),
                text: '',
                bold: false,
                italic: false,
                underline: false,
                align: 'left',
                size: 'normal',
                color: null,
              },
            ])
          }
        >
          + Add paragraph
        </button>
        <button
          type="button"
          className="studio-expand-btn"
          onClick={() => change([])}
        >
          Clear summary
        </button>
      </div>
    </SubSection>
  );
}
