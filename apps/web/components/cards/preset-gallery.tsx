'use client';
/* eslint-disable @next/next/no-img-element -- Authenticated QR previews are self-contained SVGs. */
import { useEffect, useRef, useState } from 'react';
import { PublicCardView } from '@vcard/card-renderer';
import {
  emptyDraft,
  emptyQrDesign,
  projectPublicContent,
  qrPreviewResponseSchema,
  solidPaint,
  type CardDraft,
  type QrDesign,
} from '@vcard/contracts';
import { mutate } from '../../lib/client-api';

export const pagePresets: {
  name: string;
  description: string;
  appearance: CardDraft['appearance'];
}[] = [
  [
    'Default',
    'Clean vCard Plus centered style',
    'standard',
    '#883980',
    '#ffffff',
    '#1f1624',
    '#55465c',
    '#f7ecf6',
    'sans',
    'center',
  ],
  [
    'Template 1',
    'Vibrant wave cover & rounded card',
    'wave',
    '#883980',
    '#ffffff',
    '#1f1624',
    '#55465c',
    '#f7ecf6',
    'sans',
    'center',
  ],
  [
    'Template 2',
    'Edge-to-edge hero fade banner',
    'hero',
    '#6d28d9',
    '#ffffff',
    '#1e1b4b',
    '#4c4973',
    '#f3e8ff',
    'sans',
    'left',
  ],
  [
    'Template 3',
    'Curved arch hero & centered card',
    'arch',
    '#883980',
    '#ffffff',
    '#1f1624',
    '#55465c',
    '#f7ecf6',
    'sans',
    'center',
  ],
  [
    'Template 4',
    'Slanted split banner & crisp profile',
    'split',
    '#1d5bf6',
    '#ffffff',
    '#111827',
    '#475569',
    '#eff4ff',
    'sans',
    'left',
  ],
  [
    'Soft Fade',
    'Full cover image fading into content',
    'fade',
    '#883980',
    '#ffffff',
    '#1f1624',
    '#55465c',
    '#f7ecf6',
    'sans',
    'center',
  ],
  [
    'Editorial Fade',
    'Warm serif with smooth photo melt',
    'fade',
    '#166657',
    '#fcfcfb',
    '#182c3b',
    '#465e6d',
    '#e7f0ed',
    'serif',
    'left',
  ],
  [
    'Dark Fade',
    'Midnight cover fade with gold accents',
    'fade',
    '#d5b675',
    '#141e26',
    '#fff3d4',
    '#d6dee3',
    '#253440',
    'sans',
    'center',
  ],
  [
    'Executive',
    'Confident corporate identity',
    'executive',
    '#185ca0',
    '#ffffff',
    '#182c3b',
    '#3c5367',
    '#e7f0fa',
    'sans',
    'left',
  ],
  [
    'Agency',
    'A bold creative studio',
    'creative',
    '#7138ad',
    '#fcfaff',
    '#29163d',
    '#534164',
    '#f0e7fa',
    'sans',
    'left',
  ],
  [
    'Editorial',
    'Considered and minimal',
    'minimal',
    '#303d4c',
    '#faf9f6',
    '#202b37',
    '#4c5763',
    '#eeece6',
    'serif',
    'left',
  ],
  [
    'Midnight',
    'Premium dark and gold',
    'nocturne',
    '#d5b675',
    '#18252d',
    '#fff1cd',
    '#e0e6e8',
    '#30404a',
    'serif',
    'center',
  ],
  [
    'Consultant',
    'Warm personal introduction',
    'portrait',
    '#9e3c28',
    '#fffaf5',
    '#3b2521',
    '#6c463b',
    '#faece5',
    'serif',
    'center',
  ],
  [
    'Studio',
    'A modern portfolio',
    'portfolio',
    '#166657',
    '#ffffff',
    '#182c3b',
    '#465e6d',
    '#e7f0ed',
    'sans',
    'left',
  ],
  [
    'Foundation',
    'Clear organization profile',
    'standard',
    '#175e65',
    '#f6fbfc',
    '#15383e',
    '#405d63',
    '#e1eff1',
    'sans',
    'left',
  ],
  [
    'Technology',
    'Precise and contemporary',
    'executive',
    '#224bc1',
    '#f8faff',
    '#18274b',
    '#465471',
    '#e8edff',
    'mono',
    'left',
  ],
  [
    'Boutique',
    'An elegant brand presence',
    'portrait',
    '#89345e',
    '#fff9fc',
    '#3f2133',
    '#684c5d',
    '#f6e6ef',
    'serif',
    'center',
  ],
  [
    'Collective',
    'Welcoming and expressive',
    'creative',
    '#714c13',
    '#fffcf4',
    '#3c301c',
    '#66583e',
    '#f6edda',
    'sans',
    'center',
  ],
  [
    'Law & Finance',
    'Authoritative navy and slate',
    'executive',
    '#143356',
    '#fafbfd',
    '#102136',
    '#3d4f63',
    '#e4ecf5',
    'serif',
    'left',
  ],
  [
    'Healthcare',
    'Calm clinical clarity',
    'standard',
    '#0e6b6b',
    '#f7fcfc',
    '#10373b',
    '#3f5f63',
    '#e0f3f2',
    'sans',
    'left',
  ],
  [
    'Architecture',
    'Monochrome gallery precision',
    'minimal',
    '#1f2429',
    '#ffffff',
    '#111519',
    '#4a5159',
    '#eceff2',
    'sans',
    'left',
  ],
  [
    'Obsidian Pro',
    'Executive dark slate & cyan',
    'nocturne',
    '#6ed3cf',
    '#111822',
    '#f2f7fa',
    '#cfd9e3',
    '#1f2c3d',
    'sans',
    'left',
  ],
  [
    'Venture SaaS',
    'Sharp product & startup team',
    'portfolio',
    '#3b42d6',
    '#f9faff',
    '#141742',
    '#464b75',
    '#eaecff',
    'sans',
    'left',
  ],
  [
    'Hospitality',
    'Warm luxury & concierge',
    'portrait',
    '#7c4a1e',
    '#fdf9f3',
    '#2e1f12',
    '#5e4a38',
    '#f5eadc',
    'serif',
    'center',
  ],
].map(
  ([
    name,
    description,
    template,
    accent,
    background,
    heading,
    body,
    secondary,
    font,
    align,
  ]) => ({
    name: name!,
    description: description!,
    appearance: {
      ...emptyDraft().appearance,
      template,
      accent,
      background,
      heading,
      body,
      secondary,
      navigation: accent,
      font,
      align,
    } as CardDraft['appearance'],
  }),
);

export function AppearancePreview({
  appearance,
}: {
  appearance: CardDraft['appearance'];
}) {
  const draft = emptyDraft();
  draft.appearance = appearance;
  draft.profile = {
    displayName: 'Your brand / name',
    title: 'Ideas. People. Connections.',
    organization: 'Company · Agency · Individual',
  };
  draft.summary = 'A professional introduction, beautifully presented.';
  draft.sections = [
    { id: 'profile', visible: true },
    { id: 'summary', visible: true },
    { id: 'contacts', visible: true },
  ];
  return (
    <div className="appearance-thumbnail" aria-hidden="true">
      <div inert>
        <PublicCardView
          content={projectPublicContent(draft)}
          headingLevel={2}
        />
      </div>
    </div>
  );
}

export const qrPresets: { name: string; design: QrDesign }[] = [
  ['Classic', 'square', 'square', 'square', '#182c3b', null, 'none', 'none'],
  [
    'vCard Plus',
    'rounded',
    'rounded',
    'dot',
    '#1d5bf6',
    '#6d28d9',
    'phone',
    'vcard',
  ],
  [
    'WhatsApp Direct',
    'dots',
    'leaf',
    'dot',
    '#0f7a3a',
    '#16a34a',
    'speech',
    'whatsapp',
  ],
  [
    'Scan Me Badge',
    'rounded',
    'cushion',
    'rounded',
    '#be123c',
    '#e11d48',
    'badge',
    'scanme',
  ],
  [
    'Envelope Invite',
    'classy',
    'rounded',
    'leaf',
    '#183d78',
    null,
    'envelope',
    'email',
  ],
  [
    'Link Hub',
    'dots',
    'circle',
    'dot',
    '#5b21b6',
    '#7c3aed',
    'outline',
    'link',
  ],
  [
    'Location Pin',
    'mixed',
    'rounded',
    'diamond',
    '#b91c1c',
    null,
    'banner',
    'location',
  ],
  [
    'Wi-Fi Guest',
    'rounded',
    'cushion',
    'dot',
    '#0f766e',
    '#0d9488',
    'card',
    'wifi',
  ],
  ['Ribbon Gift', 'classy', 'leaf', 'star', '#883980', null, 'ribbon', 'none'],
  [
    'Retail Bag',
    'horizontal',
    'square',
    'square',
    '#1e293b',
    null,
    'bag',
    'none',
  ],
  ['Cafe Cup', 'rounded', 'rounded', 'dot', '#78350f', null, 'cup', 'none'],
  [
    'Hospitality',
    'vertical',
    'cut',
    'diamond',
    '#1f2937',
    null,
    'cloche',
    'none',
  ],
  [
    'Soft corners',
    'rounded',
    'rounded',
    'rounded',
    '#166657',
    null,
    'none',
    'none',
  ],
  ['Orbit', 'dots', 'cushion', 'dot', '#163e5c', null, 'none', 'none'],
  [
    'Corporate',
    'square',
    'square',
    'square',
    '#183d78',
    null,
    'outline',
    'none',
  ],
  ['Studio', 'mixed', 'rounded', 'dot', '#62298c', null, 'ticket', 'none'],
  [
    'Signature',
    'diamond',
    'rounded',
    'diamond',
    '#733345',
    null,
    'banner',
    'none',
  ],
  ['Evergreen', 'dots', 'rounded', 'dot', '#124d40', null, 'badge', 'none'],
  [
    'Medical Plus',
    'rounded',
    'rounded',
    'plus',
    '#0e5e5e',
    null,
    'ticket',
    'plus',
  ],
  [
    'Executive Dark',
    'star',
    'cut',
    'star',
    '#143356',
    '#2563eb',
    'card',
    'diamond',
  ],
].map(([name, module, outer, eye, color, endColor, frame, logo]) => {
  const design = emptyQrDesign();
  const fg = endColor
    ? { kind: 'linear' as const, color: color!, endColor, angle: 135 }
    : solidPaint(color!);
  return {
    name: name!,
    design: {
      ...design,
      correction: logo !== 'none' ? 'H' : 'Q',
      module,
      foreground: fg,
      corners: {
        ...design.corners,
        outer,
        eye,
        outerPaint: solidPaint(color!),
        eyePaint: solidPaint(endColor ?? color!),
      },
      frame: {
        ...design.frame,
        kind: frame,
        color: color!,
        text: 'Scan to connect',
        textColor: '#ffffff',
      },
      logo: {
        ...design.logo,
        kind: logo,
      },
    } as QrDesign,
  };
});

// Keep gallery work below the API's two-render limit and reuse previews across accordion toggles.
let previewQueue: Promise<unknown> = Promise.resolve();
const qrPreviewCache = new Map<string, Promise<string>>();
function loadQrPreview(cardId: string, design: QrDesign) {
  const key = JSON.stringify([cardId, design]);
  const cached = qrPreviewCache.get(key);
  if (cached) return cached;
  const job = previewQueue.then(async () => {
    const response = await mutate(`/cards/${cardId}/qr/preview`, 'POST', {
      design,
      pixels: 256,
    });
    return qrPreviewResponseSchema.parse(await response.json()).svg;
  });
  previewQueue = job.catch(() => undefined);
  qrPreviewCache.set(key, job);
  if (qrPreviewCache.size > 100)
    qrPreviewCache.delete(qrPreviewCache.keys().next().value!);
  void job.catch(() => {
    if (qrPreviewCache.get(key) === job) qrPreviewCache.delete(key);
  });
  return job;
}

function QrPreviewImage({
  cardId,
  design,
}: {
  cardId: string;
  design: QrDesign;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [svg, setSvg] = useState('');
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      void loadQrPreview(cardId, design)
        .then((svg) => {
          if (!cancelled) setSvg(svg);
        })
        .catch(() => {
          if (!cancelled) setError(true);
        });
    });
    if (host.current) observer.observe(host.current);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [cardId, design, attempt]);
  return (
    <div className="qr-preset-thumbnail" ref={host}>
      {svg ? (
        <img
          src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`}
          alt="QR design preview"
          width={144}
          height={144}
        />
      ) : error ? (
        <span>
          Preview unavailable{' '}
          <button
            type="button"
            onClick={() => {
              setError(false);
              setAttempt((value) => value + 1);
            }}
          >
            Retry preview
          </button>
        </span>
      ) : (
        <span role="status">Loading preview…</span>
      )}
    </div>
  );
}

export function QrPresetPreview(props: { cardId: string; design: QrDesign }) {
  return <QrPreviewImage key={JSON.stringify(props)} {...props} />;
}
