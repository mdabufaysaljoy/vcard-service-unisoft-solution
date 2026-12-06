'use client';
import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import type { SocialPlatform } from '@vcard/contracts';

export function StudioIcon({
  name,
}: {
  name:
    | 'palette'
    | 'info'
    | 'content'
    | 'frame'
    | 'qr'
    | 'corners'
    | 'logo'
    | 'preset'
    | 'sliders'
    | 'check'
    | 'trash'
    | 'phone'
    | 'email'
    | 'globe'
    | 'map';
}) {
  const props = {
    width: 20,
    height: 20,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  switch (name) {
    case 'palette':
      return (
        <svg {...props}>
          <path d="M12 3a9 9 0 1 0 0 18h1.5a2.5 2.5 0 0 0 0-5H12a2 2 0 0 1 0-4h4a5 5 0 0 0 5-5 4 4 0 0 0-4-4Z" />
          <circle cx="7.5" cy="10.5" r="1" fill="currentColor" />
          <circle cx="10.5" cy="7.5" r="1" fill="currentColor" />
          <circle cx="15" cy="7.5" r="1" fill="currentColor" />
        </svg>
      );
    case 'info':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5" />
          <circle cx="12" cy="8" r="0.8" fill="currentColor" />
        </svg>
      );
    case 'content':
      return (
        <svg {...props}>
          <rect x="4" y="4" width="16" height="16" rx="2.5" />
          <path d="M8 9h8M8 13h8M8 17h5" />
        </svg>
      );
    case 'frame':
      return (
        <svg {...props}>
          <rect x="4" y="4" width="16" height="16" rx="3" />
          <rect x="8" y="8" width="8" height="8" rx="1" />
        </svg>
      );
    case 'qr':
      return (
        <svg {...props}>
          <rect x="4" y="4" width="6" height="6" rx="1" />
          <rect x="14" y="4" width="6" height="6" rx="1" />
          <rect x="4" y="14" width="6" height="6" rx="1" />
          <path d="M14 14h2v2h-2zM18 18h2v2h-2zM14 18h2v2h-2zM18 14h2v2h-2z" />
        </svg>
      );
    case 'corners':
      return (
        <svg {...props}>
          <path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" />
          <rect x="9" y="9" width="6" height="6" rx="1" />
        </svg>
      );
    case 'logo':
      return (
        <svg {...props}>
          <rect x="4" y="4" width="16" height="16" rx="3" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      );
    case 'preset':
      return (
        <svg {...props}>
          <rect x="3" y="4" width="8" height="7" rx="1.5" />
          <rect x="13" y="4" width="8" height="7" rx="1.5" />
          <rect x="3" y="13" width="8" height="7" rx="1.5" />
          <rect x="13" y="13" width="8" height="7" rx="1.5" />
        </svg>
      );
    case 'sliders':
      return (
        <svg {...props}>
          <path d="M4 7h16M4 17h16M9 4v6M15 14v6" />
        </svg>
      );
    case 'check':
      return (
        <svg {...props} width={14} height={14}>
          <path d="M5 12.5 10 17l9-10" />
        </svg>
      );
    case 'trash':
      return (
        <svg {...props} width={16} height={16}>
          <path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12" />
        </svg>
      );
    case 'phone':
      return (
        <svg {...props} width={16} height={16}>
          <rect x="7" y="3" width="10" height="18" rx="2" />
          <path d="M11 17h2" />
        </svg>
      );
    case 'email':
      return (
        <svg {...props} width={16} height={16}>
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="m4 7 8 6 8-6" />
        </svg>
      );
    case 'globe':
      return (
        <svg {...props} width={16} height={16}>
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
        </svg>
      );
    case 'map':
      return (
        <svg {...props} width={16} height={16}>
          <path d="M12 21s6-5.5 6-11a6 6 0 1 0-12 0c0 5.5 6 11 6 11Z" />
          <circle cx="12" cy="10" r="2.2" />
        </svg>
      );
  }
}

export function AccordionCard({
  icon,
  title,
  subtitle,
  badge,
  defaultOpen = false,
  groupName,
  children,
}: {
  icon: Parameters<typeof StudioIcon>[0]['name'];
  title: string;
  subtitle: string;
  badge?: string | undefined;
  defaultOpen?: boolean;
  groupName?: string;
  children: ReactNode;
}) {
  return (
    <details
      className="studio-card"
      name={groupName}
      open={defaultOpen || undefined}
    >
      <summary className="studio-card-header">
        <span className="studio-icon-box" aria-hidden="true">
          <StudioIcon name={icon} />
        </span>
        <span className="studio-card-heading">
          <strong>{title}</strong>
          <span>{subtitle}</span>
        </span>
        {badge && <span className="summary-badge">{badge}</span>}
        <span className="studio-chevron" aria-hidden="true">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
      </summary>
      <div className="studio-card-body">{children}</div>
    </details>
  );
}

export function SubSection({
  title,
  defaultOpen = true,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="studio-subsection" open={defaultOpen || undefined}>
      <summary className="studio-subsection-header">
        <span className="sub-chevron" aria-hidden="true">
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
        <span>{title}</span>
      </summary>
      <div className="studio-subsection-body">{children}</div>
    </details>
  );
}

export function ToggleSwitch({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="studio-toggle">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="studio-toggle-track" aria-hidden="true">
        <span className="studio-toggle-thumb" />
      </span>
      <span className="studio-toggle-label">{label}</span>
    </label>
  );
}

export function ColorHexInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const id = useId();
  const [input, setInput] = useState(value);
  const [prev, setPrev] = useState(value);
  if (value !== prev) {
    setPrev(value);
    setInput(value);
  }
  return (
    <div className="studio-color-field">
      <label htmlFor={id}>{label}</label>
      <div className="studio-color-input-wrap">
        <input
          id={id}
          value={input}
          maxLength={7}
          onChange={(e) => {
            setInput(e.target.value);
            if (/^#[0-9a-fA-F]{6}$/.test(e.target.value))
              onChange(e.target.value);
          }}
          aria-invalid={!/^#[0-9a-fA-F]{6}$/.test(input)}
        />
        <label
          className="studio-color-swatch-btn"
          aria-label={`${label} picker`}
        >
          <span
            className="studio-color-swatch-box"
            style={{ backgroundColor: value }}
          />
          <input
            type="color"
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
        </label>
      </div>
    </div>
  );
}

export function GalleryLayoutIcon({ layout }: { layout: string }) {
  const props = {
    width: 44,
    height: 36,
    viewBox: '0 0 44 36',
    fill: 'currentColor',
    'aria-hidden': true,
  };
  switch (layout) {
    case 'carousel':
      return (
        <svg {...props}>
          <rect x="2" y="6" width="8" height="24" rx="2" opacity="0.45" />
          <rect x="13" y="4" width="18" height="28" rx="2" />
          <rect x="34" y="6" width="8" height="24" rx="2" opacity="0.45" />
        </svg>
      );
    case 'vertical':
      return (
        <svg {...props}>
          <rect x="6" y="3" width="32" height="8" rx="1.5" />
          <rect x="6" y="14" width="32" height="8" rx="1.5" />
          <rect x="6" y="25" width="32" height="8" rx="1.5" />
        </svg>
      );
    case 'balanced':
      return (
        <svg {...props}>
          <rect x="4" y="4" width="16" height="13" rx="2" />
          <rect x="24" y="4" width="16" height="13" rx="2" />
          <rect x="4" y="20" width="16" height="13" rx="2" />
          <rect x="24" y="20" width="16" height="13" rx="2" />
        </svg>
      );
    case 'mosaic':
      return (
        <svg {...props}>
          <rect x="4" y="4" width="22" height="28" rx="2" />
          <rect x="29" y="4" width="11" height="12" rx="2" />
          <rect x="29" y="19" width="11" height="13" rx="2" />
        </svg>
      );
    case 'filmstrip':
      return (
        <svg {...props}>
          <rect x="3" y="7" width="11" height="22" rx="2" />
          <rect x="16.5" y="7" width="11" height="22" rx="2" />
          <rect x="30" y="7" width="11" height="22" rx="2" />
        </svg>
      );
    case 'spotlight':
      return (
        <svg {...props}>
          <rect x="4" y="3" width="36" height="17" rx="2" />
          <rect x="4" y="23" width="11" height="10" rx="1.5" />
          <rect x="16.5" y="23" width="11" height="10" rx="1.5" />
          <rect x="29" y="23" width="11" height="10" rx="1.5" />
        </svg>
      );
    case 'tiles':
      return (
        <svg {...props}>
          <rect x="4" y="4" width="11" height="13" rx="2" />
          <rect x="16.5" y="4" width="11" height="13" rx="2" />
          <rect x="29" y="4" width="11" height="13" rx="2" />
          <rect x="4" y="20" width="11" height="13" rx="2" />
          <rect x="16.5" y="20" width="11" height="13" rx="2" />
          <rect x="29" y="20" width="11" height="13" rx="2" />
        </svg>
      );
    default:
      return (
        <svg {...props}>
          <rect x="4" y="4" width="24" height="12" rx="2" />
          <rect x="31" y="6" width="9" height="8" rx="1.5" opacity="0.55" />
          <rect x="4" y="22" width="9" height="8" rx="1.5" opacity="0.55" />
          <rect x="16" y="20" width="24" height="12" rx="2" />
        </svg>
      );
  }
}

export const socialBrandColors: Partial<
  Record<SocialPlatform, { bg: string; fg: string; abbr: string }>
> = {
  Facebook: { bg: '#1877f2', fg: '#ffffff', abbr: 'f' },
  Instagram: { bg: '#e1306c', fg: '#ffffff', abbr: 'IG' },
  'Twitter/X': { bg: '#111827', fg: '#ffffff', abbr: '𝕏' },
  LinkedIn: { bg: '#0a66c2', fg: '#ffffff', abbr: 'in' },
  YouTube: { bg: '#ff0000', fg: '#ffffff', abbr: '▶' },
  TikTok: { bg: '#111827', fg: '#ffffff', abbr: '♪' },
  WhatsApp: { bg: '#25d366', fg: '#ffffff', abbr: 'WA' },
  Telegram: { bg: '#26a5e4', fg: '#ffffff', abbr: 'TG' },
  GitHub: { bg: '#24292f', fg: '#ffffff', abbr: 'GH' },
  Dribbble: { bg: '#ea4c89', fg: '#ffffff', abbr: 'Dr' },
  Pinterest: { bg: '#e60023', fg: '#ffffff', abbr: 'P' },
  Reddit: { bg: '#ff4500', fg: '#ffffff', abbr: 'r/' },
  Snapchat: { bg: '#facc15', fg: '#111827', abbr: 'SC' },
  Spotify: { bg: '#1db954', fg: '#ffffff', abbr: 'Sp' },
  SoundCloud: { bg: '#ff5500', fg: '#ffffff', abbr: 'SC' },
  Discord: { bg: '#5865f2', fg: '#ffffff', abbr: 'Dc' },
  Messenger: { bg: '#0084ff', fg: '#ffffff', abbr: 'M' },
  Vimeo: { bg: '#1ab7ea', fg: '#ffffff', abbr: 'v' },
  Website: { bg: '#2563eb', fg: '#ffffff', abbr: '🌐' },
  'Google Reviews': { bg: '#4285f4', fg: '#ffffff', abbr: 'G' },
  Trustpilot: { bg: '#00b67a', fg: '#ffffff', abbr: '★' },
  LINE: { bg: '#06c755', fg: '#ffffff', abbr: 'LN' },
  WeChat: { bg: '#07c160', fg: '#ffffff', abbr: 'WC' },
  Viber: { bg: '#7360f2', fg: '#ffffff', abbr: 'Vb' },
  Signal: { bg: '#3a76f0', fg: '#ffffff', abbr: 'Sg' },
  Skype: { bg: '#00aff0', fg: '#ffffff', abbr: 'S' },
  Tripadvisor: { bg: '#34e0a1', fg: '#111827', abbr: 'TA' },
  Yelp: { bg: '#d32323', fg: '#ffffff', abbr: 'Yp' },
  'Uber Eats': { bg: '#06c167', fg: '#111827', abbr: 'UE' },
  'Apple Music': { bg: '#fa243c', fg: '#ffffff', abbr: '♫' },
  VK: { bg: '#0077ff', fg: '#ffffff', abbr: 'VK' },
  Tumblr: { bg: '#35465c', fg: '#ffffff', abbr: 't' },
  Flickr: { bg: '#ff0084', fg: '#ffffff', abbr: 'Fl' },
  Xing: { bg: '#006567', fg: '#ffffff', abbr: 'X' },
  Postmates: { bg: '#111827', fg: '#ffffff', abbr: 'PM' },
  OpenTable: { bg: '#da3743', fg: '#ffffff', abbr: 'OT' },
};

export function QrFrameSvg({ kind }: { kind: string }) {
  if (kind === 'none') {
    return (
      <svg
        width="44"
        height="44"
        viewBox="0 0 44 44"
        fill="none"
        aria-hidden="true"
      >
        <circle cx="22" cy="22" r="14" stroke="currentColor" strokeWidth="2" />
        <path d="m12 12 20 20" stroke="currentColor" strokeWidth="2" />
      </svg>
    );
  }
  return (
    <svg
      width="48"
      height="54"
      viewBox="0 0 48 54"
      fill="none"
      aria-hidden="true"
    >
      {kind === 'outline' && (
        <>
          <rect
            x="4"
            y="4"
            width="40"
            height="46"
            rx="6"
            stroke="currentColor"
            strokeWidth="2.5"
          />
          <rect
            x="11"
            y="10"
            width="26"
            height="24"
            rx="2"
            fill="currentColor"
            opacity="0.2"
          />
          <rect
            x="12"
            y="39"
            width="24"
            height="5"
            rx="2.5"
            fill="currentColor"
          />
        </>
      )}
      {kind === 'ticket' && (
        <>
          <rect
            x="4"
            y="4"
            width="40"
            height="46"
            rx="8"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeDasharray="4 2"
          />
          <rect
            x="11"
            y="10"
            width="26"
            height="24"
            rx="2"
            fill="currentColor"
            opacity="0.2"
          />
          <rect
            x="10"
            y="38"
            width="28"
            height="7"
            rx="3"
            fill="currentColor"
          />
        </>
      )}
      {kind === 'banner' && (
        <>
          <rect
            x="5"
            y="4"
            width="38"
            height="34"
            rx="5"
            stroke="currentColor"
            strokeWidth="2.2"
          />
          <rect
            x="11"
            y="9"
            width="26"
            height="24"
            rx="2"
            fill="currentColor"
            opacity="0.2"
          />
          <path d="M4 38h40l-3 12H7L4 38Z" fill="currentColor" />
        </>
      )}
      {kind === 'badge' && (
        <>
          <rect
            x="6"
            y="4"
            width="36"
            height="36"
            rx="10"
            stroke="currentColor"
            strokeWidth="2.2"
          />
          <rect
            x="12"
            y="10"
            width="24"
            height="24"
            rx="2"
            fill="currentColor"
            opacity="0.2"
          />
          <rect
            x="8"
            y="41"
            width="32"
            height="9"
            rx="4.5"
            fill="currentColor"
          />
        </>
      )}
      {kind === 'envelope' && (
        <>
          <rect
            x="4"
            y="6"
            width="40"
            height="42"
            rx="4"
            stroke="currentColor"
            strokeWidth="2.2"
          />
          <path d="M5 7l19 11L43 7" stroke="currentColor" strokeWidth="2" />
          <rect
            x="12"
            y="18"
            width="24"
            height="18"
            rx="2"
            fill="currentColor"
            opacity="0.2"
          />
          <rect
            x="10"
            y="40"
            width="28"
            height="5"
            rx="2"
            fill="currentColor"
          />
        </>
      )}
      {kind === 'phone' && (
        <>
          <rect
            x="8"
            y="3"
            width="32"
            height="48"
            rx="6"
            stroke="currentColor"
            strokeWidth="2.4"
          />
          <rect x="19" y="6" width="10" height="2" rx="1" fill="currentColor" />
          <rect
            x="13"
            y="12"
            width="22"
            height="24"
            rx="2"
            fill="currentColor"
            opacity="0.2"
          />
          <rect
            x="13"
            y="40"
            width="22"
            height="6"
            rx="3"
            fill="currentColor"
          />
        </>
      )}
      {kind === 'ribbon' && (
        <>
          <path d="M16 4h16l-3 5H19l-3-5Z" fill="currentColor" />
          <rect
            x="5"
            y="9"
            width="38"
            height="41"
            rx="5"
            stroke="currentColor"
            strokeWidth="2.2"
          />
          <rect
            x="11"
            y="14"
            width="26"
            height="22"
            rx="2"
            fill="currentColor"
            opacity="0.2"
          />
          <rect
            x="10"
            y="40"
            width="28"
            height="6"
            rx="3"
            fill="currentColor"
          />
        </>
      )}
      {kind === 'speech' && (
        <>
          <rect
            x="4"
            y="4"
            width="40"
            height="36"
            rx="9"
            stroke="currentColor"
            strokeWidth="2.2"
          />
          <path d="M16 40l-4 9 11-9" fill="currentColor" />
          <rect
            x="11"
            y="10"
            width="26"
            height="24"
            rx="2"
            fill="currentColor"
            opacity="0.2"
          />
        </>
      )}
      {kind === 'card' && (
        <>
          <rect
            x="4"
            y="4"
            width="40"
            height="46"
            rx="3"
            stroke="currentColor"
            strokeWidth="2.5"
          />
          <rect
            x="8"
            y="8"
            width="32"
            height="28"
            rx="1.5"
            stroke="currentColor"
            strokeWidth="1.2"
          />
          <rect
            x="12"
            y="12"
            width="24"
            height="20"
            rx="1.5"
            fill="currentColor"
            opacity="0.2"
          />
          <rect
            x="10"
            y="40"
            width="28"
            height="6"
            rx="2"
            fill="currentColor"
          />
        </>
      )}
      {kind === 'bag' && (
        <>
          <path
            d="M16 11a8 8 0 0 1 16 0"
            stroke="currentColor"
            strokeWidth="2.2"
          />
          <rect
            x="5"
            y="11"
            width="38"
            height="39"
            rx="5"
            stroke="currentColor"
            strokeWidth="2.2"
          />
          <rect
            x="12"
            y="16"
            width="24"
            height="20"
            rx="2"
            fill="currentColor"
            opacity="0.2"
          />
          <rect
            x="11"
            y="40"
            width="26"
            height="6"
            rx="3"
            fill="currentColor"
          />
        </>
      )}
      {kind === 'cup' && (
        <>
          <rect
            x="6"
            y="7"
            width="30"
            height="42"
            rx="6"
            stroke="currentColor"
            strokeWidth="2.2"
          />
          <path
            d="M36 16a7 9 0 0 1 0 18"
            stroke="currentColor"
            strokeWidth="2.2"
          />
          <rect
            x="11"
            y="13"
            width="20"
            height="20"
            rx="2"
            fill="currentColor"
            opacity="0.2"
          />
          <rect
            x="10"
            y="38"
            width="22"
            height="6"
            rx="3"
            fill="currentColor"
          />
        </>
      )}
      {kind === 'cloche' && (
        <>
          <circle cx="24" cy="7" r="3" fill="currentColor" />
          <rect
            x="5"
            y="10"
            width="38"
            height="39"
            rx="10"
            stroke="currentColor"
            strokeWidth="2.2"
          />
          <rect
            x="12"
            y="16"
            width="24"
            height="19"
            rx="2"
            fill="currentColor"
            opacity="0.2"
          />
          <rect x="8" y="41" width="32" height="6" rx="3" fill="currentColor" />
        </>
      )}
    </svg>
  );
}

export function QrModuleSvg({ style }: { style: string }) {
  if (style === 'horizontal') {
    return (
      <svg
        width="36"
        height="36"
        viewBox="0 0 36 36"
        fill="currentColor"
        aria-hidden="true"
      >
        <rect x="3" y="4" width="18" height="6" rx="3" />
        <rect x="24" y="4" width="9" height="6" rx="3" />
        <rect x="3" y="15" width="10" height="6" rx="3" />
        <rect x="16" y="15" width="17" height="6" rx="3" />
        <rect x="3" y="26" width="22" height="6" rx="3" />
        <rect x="28" y="26" width="5" height="6" rx="2.5" />
      </svg>
    );
  }
  if (style === 'vertical') {
    return (
      <svg
        width="36"
        height="36"
        viewBox="0 0 36 36"
        fill="currentColor"
        aria-hidden="true"
      >
        <rect x="4" y="3" width="6" height="18" rx="3" />
        <rect x="4" y="24" width="6" height="9" rx="3" />
        <rect x="15" y="3" width="6" height="10" rx="3" />
        <rect x="15" y="16" width="6" height="17" rx="3" />
        <rect x="26" y="3" width="6" height="22" rx="3" />
        <rect x="26" y="28" width="6" height="5" rx="2.5" />
      </svg>
    );
  }
  if (style === 'diamond') {
    return (
      <svg
        width="36"
        height="36"
        viewBox="0 0 36 36"
        fill="currentColor"
        aria-hidden="true"
      >
        {[7, 18, 29].flatMap((y) =>
          [7, 18, 29].map((x) =>
            x === 18 && y === 18 ? null : (
              <path
                key={`${x}-${y}`}
                d={`M${x} ${y - 4.5}L${x + 4.5} ${y}L${x} ${y + 4.5}L${x - 4.5} ${y}Z`}
              />
            ),
          ),
        )}
      </svg>
    );
  }
  if (style === 'star') {
    return (
      <svg
        width="36"
        height="36"
        viewBox="0 0 36 36"
        fill="currentColor"
        aria-hidden="true"
      >
        {[7, 18, 29].flatMap((y) =>
          [7, 18, 29].map((x) =>
            x === 18 && y === 18 ? null : (
              <path
                key={`${x}-${y}`}
                d={`M${x} ${y - 4.5}L${x + 1.6} ${y - 1.6}L${x + 4.5} ${y}L${x + 1.6} ${y + 1.6}L${x} ${y + 4.5}L${x - 1.6} ${y + 1.6}L${x - 4.5} ${y}L${x - 1.6} ${y - 1.6}Z`}
              />
            ),
          ),
        )}
      </svg>
    );
  }
  const rx =
    style === 'dots'
      ? 4
      : style === 'rounded' || style === 'classy'
        ? 2.8
        : style === 'mixed'
          ? 1.5
          : 0;
  return (
    <svg
      width="36"
      height="36"
      viewBox="0 0 36 36"
      fill="currentColor"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="8" height="8" rx={rx} />
      <rect x="14" y="3" width="8" height="8" rx={style === 'mixed' ? 4 : rx} />
      <rect x="25" y="3" width="8" height="8" rx={rx} />
      <rect x="3" y="14" width="8" height="8" rx={style === 'mixed' ? 4 : rx} />
      <rect x="25" y="14" width="8" height="8" rx={rx} />
      <rect x="3" y="25" width="8" height="8" rx={rx} />
      <rect x="14" y="25" width="8" height="8" rx={rx} />
      <rect
        x="25"
        y="25"
        width="8"
        height="8"
        rx={style === 'mixed' ? 4 : rx}
      />
    </svg>
  );
}

export function QrCornerSvg({
  part,
  shape,
}: {
  part: 'outer' | 'eye';
  shape: string;
}) {
  if (part === 'outer') {
    if (shape === 'leaf') {
      return (
        <svg
          width="28"
          height="28"
          viewBox="0 0 28 28"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M12 4h12v12a8 8 0 0 1-8 8H12a8 8 0 0 1-8-8v-4a8 8 0 0 1 8-8Z"
            stroke="currentColor"
            strokeWidth="3.2"
          />
        </svg>
      );
    }
    if (shape === 'cut') {
      return (
        <svg
          width="28"
          height="28"
          viewBox="0 0 28 28"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M9 4h10l5 5v10l-5 5H9l-5-5V9Z"
            stroke="currentColor"
            strokeWidth="3.2"
          />
        </svg>
      );
    }
    const rx =
      shape === 'circle'
        ? 12
        : shape === 'cushion'
          ? 8
          : shape === 'rounded'
            ? 5
            : 1;
    return (
      <svg
        width="28"
        height="28"
        viewBox="0 0 28 28"
        fill="none"
        aria-hidden="true"
      >
        <rect
          x="4"
          y="4"
          width="20"
          height="20"
          rx={rx}
          stroke="currentColor"
          strokeWidth="3.2"
        />
      </svg>
    );
  }
  if (shape === 'diamond') {
    return (
      <svg
        width="28"
        height="28"
        viewBox="0 0 28 28"
        fill="currentColor"
        aria-hidden="true"
      >
        <path d="M14 4 24 14 14 24 4 14Z" />
      </svg>
    );
  }
  if (shape === 'star') {
    return (
      <svg
        width="28"
        height="28"
        viewBox="0 0 28 28"
        fill="currentColor"
        aria-hidden="true"
      >
        <path d="M14 4 17 11 24 14 17 17 14 24 11 17 4 14 11 11Z" />
      </svg>
    );
  }
  if (shape === 'plus') {
    return (
      <svg
        width="28"
        height="28"
        viewBox="0 0 28 28"
        fill="currentColor"
        aria-hidden="true"
      >
        <rect x="11" y="5" width="6" height="18" rx="1.5" />
        <rect x="5" y="11" width="18" height="6" rx="1.5" />
      </svg>
    );
  }
  if (shape === 'leaf') {
    return (
      <svg
        width="28"
        height="28"
        viewBox="0 0 28 28"
        fill="currentColor"
        aria-hidden="true"
      >
        <path d="M12 6h10v10a6 6 0 0 1-6 6h-4a6 6 0 0 1-6-6v-4a6 6 0 0 1 6-6Z" />
      </svg>
    );
  }
  const rx = shape === 'dot' ? 10 : shape === 'rounded' ? 4 : 1;
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 28 28"
      fill="currentColor"
      aria-hidden="true"
    >
      <rect x="6" y="6" width="16" height="16" rx={rx} />
    </svg>
  );
}

export function QrCorrectionSvg({ level }: { level: string }) {
  const density =
    level === 'H' ? 1 : level === 'Q' ? 0.85 : level === 'M' ? 0.65 : 0.45;
  return (
    <svg
      width="46"
      height="46"
      viewBox="0 0 46 46"
      fill="currentColor"
      aria-hidden="true"
    >
      <rect
        x="3"
        y="3"
        width="12"
        height="12"
        rx="1.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
      />
      <rect x="6.5" y="6.5" width="5" height="5" />
      <rect
        x="31"
        y="3"
        width="12"
        height="12"
        rx="1.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
      />
      <rect x="34.5" y="6.5" width="5" height="5" />
      <rect
        x="3"
        y="31"
        width="12"
        height="12"
        rx="1.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
      />
      <rect x="6.5" y="34.5" width="5" height="5" />
      <rect x="19" y="19" width="5" height="5" opacity={density} />
      <rect x="27" y="19" width="5" height="5" opacity={density} />
      <rect x="19" y="27" width="5" height="5" opacity={density} />
      <rect x="27" y="27" width="5" height="5" opacity={density} />
      <rect x="35" y="27" width="5" height="5" opacity={density} />
      <rect x="27" y="35" width="5" height="5" opacity={density} />
      <rect x="35" y="35" width="5" height="5" opacity={density} />
    </svg>
  );
}

export function QrLogoSvg({ kind }: { kind: string }) {
  const colored: Record<string, { bg: string; text: string }> = {
    whatsapp: { bg: '#25d366', text: 'WA' },
    link: { bg: '#6d28d9', text: '🔗' },
    location: { bg: '#ef4444', text: '⌖' },
    wifi: { bg: '#0d9488', text: 'Wi' },
    vcard: { bg: '#1d5bf6', text: 'ID' },
    email: { bg: '#d97706', text: '✉' },
    scanme: { bg: '#e11d48', text: 'QR' },
  };
  const badge = colored[kind];
  if (badge) {
    return (
      <span
        className="social-badge-circle"
        style={{
          backgroundColor: badge.bg,
          color: '#ffffff',
          width: 30,
          height: 30,
          borderRadius: 999,
        }}
        aria-hidden="true"
      >
        {badge.text}
      </span>
    );
  }
  if (kind === 'none') {
    return (
      <svg
        width="26"
        height="26"
        viewBox="0 0 26 26"
        fill="none"
        aria-hidden="true"
      >
        <circle cx="13" cy="13" r="10" stroke="currentColor" strokeWidth="2" />
        <path d="m6 6 14 14" stroke="currentColor" strokeWidth="2" />
      </svg>
    );
  }
  if (kind === 'diamond') {
    return (
      <svg
        width="26"
        height="26"
        viewBox="0 0 26 26"
        fill="currentColor"
        aria-hidden="true"
      >
        <path d="M13 3 23 13 13 23 3 13Z" />
      </svg>
    );
  }
  if (kind === 'plus') {
    return (
      <svg
        width="26"
        height="26"
        viewBox="0 0 26 26"
        fill="currentColor"
        aria-hidden="true"
      >
        <rect x="10.5" y="4" width="5" height="18" rx="1.5" />
        <rect x="4" y="10.5" width="18" height="5" rx="1.5" />
      </svg>
    );
  }
  if (kind === 'person') {
    return (
      <svg
        width="26"
        height="26"
        viewBox="0 0 26 26"
        fill="currentColor"
        aria-hidden="true"
      >
        <circle cx="13" cy="8.5" r="4" />
        <path d="M5 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5" />
      </svg>
    );
  }
  return (
    <svg
      width="26"
      height="26"
      viewBox="0 0 26 26"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <path
        d="M13 17V6m0 0-4 4m4-4 4 4M5 19h16"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
