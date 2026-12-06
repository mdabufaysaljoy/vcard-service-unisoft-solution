/* eslint-disable @next/next/no-img-element -- Shared React renderer uses preoptimized policy-checked images; Next optimization could bypass private delivery. */
import type { CSSProperties, ReactNode } from 'react';
import {
  contactUrl,
  httpsUrl,
  socialUrl,
  locationText,
  directionsUrl,
  type PublicContent,
} from '@vcard/contracts';
export { contactUrl as contactHref } from '@vcard/contracts';

export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r = 0, g = 0, b = 0] = [1, 3, 5].map((o) => {
      const c = parseInt(hex.slice(o, o + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const x = lum(a),
    y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export function accentTextColor(hex: string): '#ffffff' | '#000000' {
  return contrastRatio(hex, '#000000') >= contrastRatio(hex, '#ffffff')
    ? '#000000'
    : '#ffffff';
}

function ContactGlyph({
  kind,
  type,
}: {
  kind: 'phone' | 'email' | 'website' | 'location' | 'company';
  type?: string | undefined;
}) {
  const svgProps = {
    width: 18,
    height: 18,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  if (kind === 'email') {
    return (
      <svg {...svgProps}>
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="m4 7 8 6 8-6" />
      </svg>
    );
  }
  if (kind === 'website') {
    return (
      <svg {...svgProps}>
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
      </svg>
    );
  }
  if (kind === 'location') {
    return (
      <svg {...svgProps}>
        <path d="M12 21s6-5.5 6-11a6 6 0 1 0-12 0c0 5.5 6 11 6 11Z" />
        <circle cx="12" cy="10" r="2.3" />
      </svg>
    );
  }
  if (kind === 'company') {
    return (
      <svg {...svgProps}>
        <rect x="3" y="7" width="18" height="13" rx="2" />
        <path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
      </svg>
    );
  }
  if (type === 'fax') {
    return (
      <svg {...svgProps}>
        <path d="M6 9V4h12v5M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
        <rect x="6" y="14" width="12" height="6" rx="1" />
      </svg>
    );
  }
  if (type === 'home') {
    return (
      <svg {...svgProps}>
        <path d="m3 11 9-8 9 8" />
        <path d="M5 10v10h14V10" />
      </svg>
    );
  }
  if (type === 'work') {
    return (
      <svg {...svgProps}>
        <path d="M22 16.9v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 3.1 5.2 2 2 0 0 1 5.1 3h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.4 2.1L9.1 10.9a16 16 0 0 0 4 4l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z" />
      </svg>
    );
  }
  return (
    <svg {...svgProps}>
      <rect x="7" y="2.5" width="10" height="19" rx="2" />
      <path d="M11 18h2" />
    </svg>
  );
}

const socialColors: Record<string, { bg: string; fg: string }> = {
  Facebook: { bg: '#1877f2', fg: '#ffffff' },
  WhatsApp: { bg: '#25d366', fg: '#ffffff' },
  Instagram: { bg: '#e1306c', fg: '#ffffff' },
  'Twitter/X': { bg: '#111827', fg: '#ffffff' },
  LinkedIn: { bg: '#0a66c2', fg: '#ffffff' },
  YouTube: { bg: '#ff0000', fg: '#ffffff' },
  TikTok: { bg: '#111827', fg: '#ffffff' },
  Telegram: { bg: '#26a5e4', fg: '#ffffff' },
  GitHub: { bg: '#24292f', fg: '#ffffff' },
  Messenger: { bg: '#0084ff', fg: '#ffffff' },
  Pinterest: { bg: '#e60023', fg: '#ffffff' },
  Reddit: { bg: '#ff4500', fg: '#ffffff' },
  Snapchat: { bg: '#facc15', fg: '#111827' },
  Spotify: { bg: '#1db954', fg: '#ffffff' },
  SoundCloud: { bg: '#ff5500', fg: '#ffffff' },
  Discord: { bg: '#5865f2', fg: '#ffffff' },
  Dribbble: { bg: '#ea4c89', fg: '#ffffff' },
  Vimeo: { bg: '#1ab7ea', fg: '#ffffff' },
  Website: { bg: '#1d5bf6', fg: '#ffffff' },
  'Google Reviews': { bg: '#4285f4', fg: '#ffffff' },
  Trustpilot: { bg: '#00b67a', fg: '#ffffff' },
  LINE: { bg: '#06c755', fg: '#ffffff' },
  WeChat: { bg: '#07c160', fg: '#ffffff' },
  Viber: { bg: '#7360f2', fg: '#ffffff' },
  Signal: { bg: '#3a76f0', fg: '#ffffff' },
  Skype: { bg: '#00aff0', fg: '#ffffff' },
  Tripadvisor: { bg: '#34e0a1', fg: '#111827' },
  Yelp: { bg: '#d32323', fg: '#ffffff' },
  'Apple Music': { bg: '#fa243c', fg: '#ffffff' },
};

function SocialGlyph({ platform }: { platform: string }) {
  const p = {
    width: 18,
    height: 18,
    viewBox: '0 0 24 24',
    fill: 'currentColor',
    'aria-hidden': true,
  };
  if (platform === 'Facebook') {
    return (
      <svg {...p}>
        <path d="M14 9h3V5h-3c-2.2 0-4 1.8-4 4v2H7v4h3v7h4v-7h3l1-4h-4V9c0-.6.4-1 1-1Z" />
      </svg>
    );
  }
  if (platform === 'WhatsApp') {
    return (
      <svg {...p}>
        <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5.1-1.3A10 10 0 1 0 12 2Zm5.2 14.1c-.2.6-1.3 1.2-1.9 1.3-.5.1-1.2.1-1.9-.1-.5-.2-1-.4-1.8-.7-3.1-1.3-5.1-4.5-5.3-4.7-.1-.2-1.3-1.7-1.3-3.2s.8-2.3 1.1-2.6c.3-.3.6-.4.8-.4h.6c.2 0 .5-.1.7.5l1 2.4c.1.2.1.4 0 .6l-.5.6c-.2.2-.3.4-.1.7.2.4.9 1.5 2 2.4 1.4 1.2 2.5 1.6 2.9 1.8.3.1.5.1.7-.1l.8-1c.2-.2.4-.3.7-.2l2.3 1.1c.2.1.4.2.4.4 0 .2 0 .9-.2 1.5Z" />
      </svg>
    );
  }
  if (platform === 'Instagram') {
    return (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.1"
        aria-hidden="true"
      >
        <rect x="3" y="3" width="18" height="18" rx="5" />
        <circle cx="12" cy="12" r="4" />
        <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  if (platform === 'Twitter/X') {
    return (
      <svg {...p}>
        <path d="M18.2 3H21l-6.4 7.3L22 21h-5.8l-4.6-6-5.2 6H3.6l6.8-7.8L2.5 3h6l4.1 5.4L18.2 3Zm-1 16.2h1.6L7.2 4.7H5.5l11.7 14.5Z" />
      </svg>
    );
  }
  if (platform === 'LinkedIn') {
    return (
      <svg {...p}>
        <path d="M6.5 8.5a2 2 0 1 1 0-4 2 2 0 0 1 0 4ZM4.8 10h3.4v10H4.8V10Zm5.4 0h3.3v1.4h.1c.5-.9 1.6-1.8 3.3-1.8 3.5 0 4.1 2.3 4.1 5.2V20h-3.4v-4.6c0-1.1 0-2.5-1.5-2.5s-1.8 1.2-1.8 2.4V20h-3.4V10Z" />
      </svg>
    );
  }
  if (platform === 'YouTube') {
    return (
      <svg {...p}>
        <path d="M21.6 7.2a2.7 2.7 0 0 0-1.9-1.9C18 4.8 12 4.8 12 4.8s-6 0-7.7.5a2.7 2.7 0 0 0-1.9 1.9C2 8.9 2 12 2 12s0 3.1.4 4.8a2.7 2.7 0 0 0 1.9 1.9c1.7.5 7.7.5 7.7.5s6 0 7.7-.5a2.7 2.7 0 0 0 1.9-1.9c.4-1.7.4-4.8.4-4.8s0-3.1-.4-4.8ZM10 15.2V8.8l5.3 3.2-5.3 3.2Z" />
      </svg>
    );
  }
  if (platform === 'TikTok') {
    return (
      <svg {...p}>
        <path d="M16.5 3a4.5 4.5 0 0 0 4.5 4.5v3a7.5 7.5 0 0 1-4.5-1.5v6.5a5.5 5.5 0 1 1-5.5-5.5h.5v3h-.5a2.5 2.5 0 1 0 2.5 2.5V3h3Z" />
      </svg>
    );
  }
  if (platform === 'Telegram') {
    return (
      <svg {...p}>
        <path d="M21 4.5 3.4 11.3c-1.2.5-1.2 1.2-.2 1.5l4.5 1.4 1.7 5.3c.2.6.4.6.8.2l2.5-2.4 4.9 3.6c.9.5 1.5.2 1.7-.8L22 5.9c.3-1.2-.4-1.8-1-1.4Z" />
      </svg>
    );
  }
  if (platform === 'GitHub') {
    return (
      <svg {...p}>
        <path d="M12 2a10 10 0 0 0-3.2 19.5c.5.1.7-.2.7-.5v-1.8c-2.8.6-3.4-1.2-3.4-1.2-.5-1.1-1.1-1.4-1.1-1.4-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.3 1.1 2.9.8.1-.6.4-1.1.6-1.3-2.2-.3-4.6-1.1-4.6-5a3.9 3.9 0 0 1 1-2.7 3.6 3.6 0 0 1 .1-2.7s.8-.3 2.8 1a9.5 9.5 0 0 1 5 0c2-1.3 2.8-1 2.8-1a3.6 3.6 0 0 1 .1 2.7 3.9 3.9 0 0 1 1 2.7c0 3.9-2.4 4.7-4.6 5 .4.3.7.9.7 1.9V21c0 .3.2.6.7.5A10 10 0 0 0 12 2Z" />
      </svg>
    );
  }
  if (platform === 'Website') {
    return <ContactGlyph kind="website" />;
  }
  return (
    <span style={{ fontSize: '0.72rem', fontWeight: 800 }}>
      {platform.slice(0, 2).toUpperCase()}
    </span>
  );
}

function mapEmbedUrl(
  location: PublicContent['professional']['location'],
): string | null {
  if (!location.showMap || location.mode === 'none') return null;
  if (
    location.mode === 'coordinates' &&
    location.latitude !== null &&
    location.longitude !== null
  ) {
    return `https://maps.google.com/maps?q=${encodeURIComponent(`${location.latitude},${location.longitude}`)}&z=15&output=embed`;
  }
  if (location.mode === 'full') {
    const query = locationText(location);
    if (query) {
      return `https://maps.google.com/maps?q=${encodeURIComponent(query)}&z=15&output=embed`;
    }
  }
  if (location.mode === 'map' && location.mapUrl) {
    try {
      const u = new URL(location.mapUrl.trim());
      if (
        u.protocol === 'https:' &&
        (u.hostname === 'www.google.com' || u.hostname === 'maps.google.com')
      ) {
        if (u.pathname.startsWith('/maps/embed')) {
          return u.href;
        }
        if (u.searchParams.get('output') === 'embed') {
          return u.href;
        }
      }
      const coords = u.href.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
      if (coords?.[1] && coords[2]) {
        return `https://maps.google.com/maps?q=${encodeURIComponent(`${coords[1]},${coords[2]}`)}&z=15&output=embed`;
      }
      const place = u.pathname.match(/\/maps\/place\/([^/]+)/);
      if (place?.[1]) {
        return `https://maps.google.com/maps?q=${encodeURIComponent(decodeURIComponent(place[1].replaceAll('+', ' ')))}&z=15&output=embed`;
      }
      const q =
        u.searchParams.get('q') ||
        u.searchParams.get('query') ||
        u.searchParams.get('destination') ||
        location.label.trim();
      if (q) {
        return `https://maps.google.com/maps?q=${encodeURIComponent(q)}&z=15&output=embed`;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export function PublicCardView({
  content,
  headingLevel = 1,
  assetBase = '/api/v1/assets',
  topControls,
  footerControls,
}: {
  content: PublicContent;
  headingLevel?: 1 | 2;
  assetBase?: string;
  topControls?: ReactNode;
  footerControls?: ReactNode;
}) {
  const Heading = headingLevel === 1 ? 'h1' : 'h2';
  const Subheading = headingLevel === 1 ? 'h2' : 'h3';
  const CompanyHeading = headingLevel === 1 ? 'h3' : 'h4';
  const p = content.professional,
    a = content.appearance;
  const font = {
    sans: 'Arial, Helvetica, sans-serif',
    serif: 'Georgia, Times New Roman, serif',
    mono: 'ui-monospace, Menlo, monospace',
  }[a.font];
  const style: CSSProperties & Record<string, string | number> = {
    '--vcard-accent': a.accent,
    '--vcard-on-accent': accentTextColor(a.accent),
    '--vcard-secondary': a.secondary,
    '--vcard-bg': a.background,
    '--vcard-heading': a.heading,
    '--vcard-body': a.body,
    '--vcard-nav': a.navigation,
    '--vcard-on-nav': accentTextColor(a.navigation),
    '--vcard-heading-size': `${a.headingSize}px`,
    fontFamily: font,
    fontSize: a.bodySize,
    textAlign: a.align,
  };
  const image = (id: string, alt: string, className: string, lazy = true) => (
    <img
      className={className}
      src={`${assetBase}/${id}${className === 'vcard-avatar' ? '?variant=thumb' : ''}`}
      alt={alt}
      width={className === 'vcard-avatar' ? 160 : 1200}
      height={className === 'vcard-avatar' ? 160 : 800}
      loading={lazy ? 'lazy' : 'eager'}
      fetchPriority={className === 'vcard-cover' ? 'high' : 'auto'}
      decoding="async"
    />
  );
  return (
    <article
      className={`vcard vcard-${a.template}`}
      style={style}
      aria-label="Business card"
    >
      {topControls}
      {!content.sections.includes('profile') && (
        <Heading className="vcard-sr-only">Business card</Heading>
      )}
      {content.sections.map((section) => {
        if (section === 'profile' && content.profile) {
          const isOrg = Boolean(
            content.profile.entityType &&
            content.profile.entityType !== 'individual',
          );
          const personName = [p.firstName, p.lastName]
            .filter(Boolean)
            .join(' ');
          const name =
            content.profile.displayName.trim() ||
            personName ||
            content.profile.organization.trim() ||
            'Business card';
          return (
            <header
              key={section}
              className={`vcard-profile${p.media.cover ? ' has-cover' : ''}`}
            >
              {p.media.cover && (
                <div className="vcard-cover-wrap">
                  {image(p.media.cover, '', 'vcard-cover', false)}
                </div>
              )}
              <div className="vcard-profile-inner">
                <div className="vcard-rule" />
                {p.media.avatar &&
                  image(p.media.avatar, name, 'vcard-avatar', false)}
                {isOrg && content.profile.entityType && (
                  <p className="vcard-entity-badge">
                    {content.profile.entityType[0]!.toUpperCase() +
                      content.profile.entityType.slice(1)}
                  </p>
                )}
                <Heading className="vcard-name">{name}</Heading>
                {content.profile.title.trim() && (
                  <p className="vcard-role">{content.profile.title}</p>
                )}
                {content.profile.displayName.trim() &&
                  content.profile.organization.trim() && (
                    <p className="vcard-organization">
                      {content.profile.organization}
                    </p>
                  )}
                {isOrg &&
                  content.profile.displayName.trim() &&
                  personName &&
                  personName !== content.profile.displayName.trim() && (
                    <p className="vcard-organization">Contact: {personName}</p>
                  )}
              </div>
            </header>
          );
        }
        if (
          section === 'summary' &&
          (content.summary || p.richSummary.some((r) => r.text))
        )
          return (
            <section key={section} className="vcard-summary" aria-label="About">
              {p.richSummary.length ? (
                p.richSummary
                  .filter((r) => r.text.trim())
                  .map((r) => (
                    <p
                      key={r.id}
                      style={{
                        textAlign: r.align,
                        fontWeight: r.bold ? 700 : 400,
                        fontStyle: r.italic ? 'italic' : 'normal',
                        textDecoration: r.underline ? 'underline' : 'none',
                        fontSize: {
                          small: '.875em',
                          normal: '1em',
                          large: '1.25em',
                        }[r.size],
                        ...(r.color ? { color: r.color } : {}),
                      }}
                    >
                      {r.text}
                    </p>
                  ))
              ) : (
                <p>{content.summary}</p>
              )}
            </section>
          );
        if (section === 'contacts' && content.contacts.length)
          return (
            <section
              key={section}
              className="vcard-contacts"
              aria-label="Contact details"
            >
              {content.contacts.map((c) => {
                const href = contactUrl(c.kind, c.value, c.countryCode);
                const body = (
                  <div className="vcard-contact-row">
                    <span className="vcard-contact-icon" aria-hidden="true">
                      <ContactGlyph kind={c.kind} type={c.type} />
                    </span>
                    <div className="vcard-contact-text">
                      <span className="vcard-contact-label">
                        {c.label ||
                          {
                            phone: 'Phone',
                            email: 'Email',
                            website: 'Website',
                          }[c.kind]}
                        {c.primary ? ' · Primary' : ''}
                      </span>
                      <span className="vcard-contact-value">
                        {c.countryCode &&
                        c.kind === 'phone' &&
                        !c.value.startsWith('+')
                          ? c.countryCode + ' '
                          : ''}
                        {c.value}
                      </span>
                    </div>
                  </div>
                );
                return href ? (
                  <a
                    key={c.id}
                    data-analytics-action={`contact:${c.id}`}
                    href={href}
                    {...(c.kind === 'website'
                      ? { target: '_blank', rel: 'noopener noreferrer' }
                      : {})}
                  >
                    {body}
                  </a>
                ) : (
                  <div key={c.id} className="vcard-invalid-contact">
                    {body}
                  </div>
                );
              })}
            </section>
          );
        if (section === 'companies' && p.companies.length)
          return (
            <section
              key={section}
              className="vcard-companies"
              aria-label="Companies"
            >
              <Subheading className="vcard-section-title">
                <span className="vcard-inline-icon" aria-hidden="true">
                  <ContactGlyph kind="company" />
                </span>
                {content.profile?.entityType &&
                content.profile.entityType !== 'individual'
                  ? 'Our organization'
                  : 'Experience'}
              </Subheading>
              {p.companies.map((c) => (
                <div className="vcard-company" key={c.id}>
                  <CompanyHeading>{c.name}</CompanyHeading>
                  {c.roles
                    .filter((r) => r.title.trim())
                    .map((r) => (
                      <p key={r.id}>
                        {r.title}
                        {c.primary && c.primaryRoleId === r.id ? (
                          <span className="vcard-sr-only"> · Primary role</span>
                        ) : null}
                      </p>
                    ))}
                  {c.description && (
                    <p className="vcard-prose">{c.description}</p>
                  )}
                  {httpsUrl(c.website) && (
                    <a
                      data-analytics-action={`company:${c.id}`}
                      href={httpsUrl(c.website)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Company website ↗
                    </a>
                  )}
                </div>
              ))}
            </section>
          );
        if (section === 'address' && p.location.mode !== 'none') {
          const href = directionsUrl(p.location);
          const embed = mapEmbedUrl(p.location);
          const heading = p.location.label.trim() || 'Location';
          const addressDisplay =
            p.location.addressLine?.trim() ||
            (p.location.mode === 'map' ? '' : locationText(p.location));
          return (
            <section
              key={section}
              className="vcard-location"
              aria-label="Location"
            >
              <Subheading className="vcard-section-title">
                <span className="vcard-inline-icon" aria-hidden="true">
                  <ContactGlyph kind="location" />
                </span>
                {heading}
              </Subheading>
              {addressDisplay && addressDisplay !== heading && (
                <address>{addressDisplay}</address>
              )}
              {embed && (
                <div className="vcard-map-wrap">
                  <iframe
                    className="vcard-map-frame"
                    src={embed}
                    title={`Map preview for ${addressDisplay || heading}`}
                    loading="lazy"
                    allowFullScreen
                    referrerPolicy="no-referrer-when-downgrade"
                  />
                </div>
              )}
              {href && (
                <a
                  className="vcard-link"
                  data-analytics-action="directions"
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {p.location.directionsLabel?.trim() || 'Get directions'} ↗
                </a>
              )}
            </section>
          );
        }
        if (section === 'gallery' && p.media.gallery.length)
          return (
            <section
              key={section}
              className={`vcard-gallery vcard-gallery-${p.media.layout}`}
              aria-label="Photo gallery"
            >
              {p.media.gallery.map((i) => (
                <figure key={i.id}>
                  {image(i.assetId, i.alt, 'vcard-gallery-image')}
                  {i.caption && <figcaption>{i.caption}</figcaption>}
                </figure>
              ))}
            </section>
          );
        if (section === 'social' && p.social.links.length)
          return (
            <section
              key={section}
              className="vcard-social"
              aria-label={p.social.heading || 'Social links'}
            >
              <Subheading>{p.social.heading || 'Connect'}</Subheading>
              <div className="vcard-social-links">
                {p.social.links.map((l) => {
                  const href = socialUrl(l.platform, l.value);
                  const brand = socialColors[l.platform] ?? {
                    bg: a.accent,
                    fg: accentTextColor(a.accent),
                  };
                  return href ? (
                    <a
                      key={l.id}
                      data-analytics-action={`social:${l.id}`}
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={l.label || l.platform}
                    >
                      <span
                        className="vcard-social-icon"
                        style={{
                          backgroundColor: brand.bg,
                          color: brand.fg,
                        }}
                        aria-hidden="true"
                      >
                        <SocialGlyph platform={l.platform} />
                      </span>
                      {p.social.showLabels && (
                        <span>{l.label || l.platform}</span>
                      )}
                    </a>
                  ) : null;
                })}
              </div>
            </section>
          );
        if (section === 'actions' && p.actions.length)
          return (
            <nav
              key={section}
              className="vcard-actions"
              aria-label="Quick actions"
            >
              {p.actions.map((action) =>
                /^(?:https:\/\/|tel:\+?[0-9]+$|mailto:)/.test(action.href) ? (
                  <a
                    key={action.id}
                    data-analytics-action={`action:${action.id}`}
                    href={action.href}
                    {...(action.href.startsWith('https:')
                      ? { target: '_blank', rel: 'noopener noreferrer' }
                      : {})}
                  >
                    {action.label}
                  </a>
                ) : null,
              )}
            </nav>
          );
        return null;
      })}
      {footerControls}
    </article>
  );
}
