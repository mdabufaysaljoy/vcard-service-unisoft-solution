import Link from 'next/link';
import { parseWebEnvironment } from '@vcard/contracts';
import { BrandMark, WorkspaceIcon } from '../components/workspace-icon';
import { requirePrimaryHost } from '../lib/server-api';
export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Digital business cards, lasting connections',
  robots: { index: true, follow: true },
  description:
    'Visual digital business cards and verified QR codes for companies, agencies, organizations and individuals.',
};

const useCases = [
  { icon: '▦', title: 'Companies', sub: 'Team-wide brand cards' },
  { icon: '✦', title: 'Agencies', sub: 'Portfolio & social hubs' },
  { icon: '☕', title: 'Hospitality', sub: 'Menu & counter QR frames' },
  { icon: '◎', title: 'Organizations', sub: 'Maps & department links' },
  { icon: '◉', title: 'Individuals', sub: 'One link for every meeting' },
  { icon: '◈', title: 'Events', sub: 'Track live booth scans' },
] as const;

const steps = [
  {
    num: '01',
    icon: 'cards',
    title: 'Pick card type',
    sub: 'Company, agency or personal.',
  },
  {
    num: '02',
    icon: 'media',
    title: 'Design live',
    sub: 'Templates, photos, maps & links.',
  },
  {
    num: '03',
    icon: 'presets',
    title: 'Style your QR',
    sub: 'Frames, shapes, logos & PDF.',
  },
  {
    num: '04',
    icon: 'analytics',
    title: 'Share & track',
    sub: 'Permanent link with live stats.',
  },
] as const;

const benefits = [
  {
    metric: '∞',
    title: 'Never reprint',
    sub: 'Edit anytime. Same QR forever.',
  },
  {
    metric: '1-Tap',
    title: 'Instant .vcf',
    sub: 'Saves contact & photo directly.',
  },
  {
    metric: '0',
    title: 'Ad trackers',
    sub: 'Private drafts. Clean analytics.',
  },
  {
    metric: 'Live',
    title: 'Real metrics',
    sub: 'Views, QR scans & downloads.',
  },
] as const;

const compareRows = [
  ['After printing', 'Reprint every change', 'Update live, keep same QR'],
  ['Saving contact', 'Manual typing', '1-tap .vcf with photo'],
  ['Maps & socials', 'Static text only', 'Live Google Maps & 36+ icons'],
  ['Analytics', 'Zero visibility', 'Real-time views & scans'],
] as const;

export default async function Home() {
  await requirePrimaryHost();
  const env = parseWebEnvironment(process.env);
  return (
    <div className="storefront">
      <a href="#store-main" className="store-skip">
        Skip to content
      </a>
      <header className="store-header">
        <Link
          href="/"
          className="store-brand"
          aria-label={`${env.APP_NAME} home`}
        >
          <BrandMark />
          <span>{env.APP_NAME}</span>
        </Link>
        <nav aria-label="Main navigation">
          <a href="#features">Features</a>
          <a href="#use-cases">Use cases</a>
          <a href="#how-it-works">How it works</a>
          <a href="#benefits">Benefits</a>
          <Link href="/login">Sign in</Link>
          <Link href="/register" className="button button-primary">
            Get started
          </Link>
        </nav>
      </header>
      <main id="store-main">
        <section className="store-hero" aria-labelledby="store-title">
          <div className="store-hero-copy">
            <p className="store-kicker">
              <span /> Visual vCard &amp; QR Studio
            </p>
            <h1 id="store-title">
              Make an introduction.
              <br />
              <span>Leave an impression.</span>
            </h1>
            <p className="store-lead">
              Digital cards and verified QR codes for companies, agencies,
              organizations and individuals.
            </p>
            <div className="store-actions">
              <Link href="/register" className="button button-primary">
                Create your account <span aria-hidden="true">↗</span>
              </Link>
              <a href="#how-it-works" className="button store-secondary">
                How it works
              </a>
            </div>
            <div className="store-benefits">
              <span>✓ 20+ Templates</span>
              <span>✓ Verified QR</span>
              <span>✓ .vcf + Photo</span>
              <span>✓ Live Maps</span>
            </div>
          </div>
          <div
            className="store-showcase"
            aria-label="Illustration of a digital business card, not a live user profile"
          >
            <div className="store-orbit store-orbit-one" />
            <div className="store-orbit store-orbit-two" />
            <div className="store-preview">
              <div className="store-preview-cover">
                <BrandMark />
                <span>VCARD PLUS</span>
              </div>
              <div className="store-preview-body">
                <div className="store-avatar">
                  <WorkspaceIcon name="cards" />
                </div>
                <p className="store-preview-label">
                  COMPANY · AGENCY · PERSONAL
                </p>
                <h2>
                  Your brand.
                  <br />
                  One scan away.
                </h2>
                <div className="store-preview-pills">
                  <span>Maps</span>
                  <span>Gallery</span>
                  <span>Socials</span>
                </div>
                <div className="store-preview-contact">
                  <WorkspaceIcon name="cards" />
                  <span>Save contact</span>
                  <span aria-hidden="true">↓</span>
                </div>
              </div>
            </div>
            <div className="store-float store-float-top">
              <WorkspaceIcon name="security" />
              <span>Private until published</span>
            </div>
            <div className="store-float store-float-bottom">
              <WorkspaceIcon name="presets" />
              <span>
                Edit anytime.<strong>Same QR forever.</strong>
              </span>
            </div>
          </div>
        </section>

        <section
          className="store-feature-section"
          id="features"
          aria-labelledby="features-title"
        >
          <div className="store-section-heading">
            <p className="eyebrow">Features</p>
            <h2 id="features-title">Everything visual. Zero clutter.</h2>
          </div>
          <div className="store-bento-grid">
            <article className="store-bento-card">
              <div className="bento-visual bento-templates" aria-hidden="true">
                <div className="mini-card mini-wave">
                  <span className="mini-banner" />
                  <span className="mini-dot" />
                  <span className="mini-bar" />
                </div>
                <div className="mini-card mini-fade">
                  <span className="mini-banner" />
                  <span className="mini-dot" />
                  <span className="mini-bar" />
                </div>
                <div className="mini-card mini-dark">
                  <span className="mini-banner" />
                  <span className="mini-dot" />
                  <span className="mini-bar" />
                </div>
              </div>
              <h3>20+ Visual Templates</h3>
              <p>
                Wave, Fade, Arch, Split &amp; dark styles with live preview.
              </p>
            </article>

            <article className="store-bento-card">
              <div className="bento-visual bento-qr" aria-hidden="true">
                <div className="mini-qr-frame">
                  <div className="mini-qr-grid">
                    <span className="mq-eye" />
                    <span className="mq-eye" />
                    <span className="mq-logo">QR</span>
                    <span className="mq-eye" />
                  </div>
                  <span className="mini-qr-cta">SCAN ME</span>
                </div>
                <span className="bento-pill-ok">✓ Decoded &amp; Verified</span>
              </div>
              <h3>Custom Verified QR</h3>
              <p>13 frames, 9 patterns, 12 logos — PNG, SVG &amp; print PDF.</p>
            </article>

            <article className="store-bento-card">
              <div className="bento-visual bento-vcf" aria-hidden="true">
                <div className="mini-vcf-card">
                  <span className="mini-vcf-avatar">◉</span>
                  <div>
                    <strong>Alex Studio</strong>
                    <small>+880 1712 345678</small>
                  </div>
                </div>
                <span className="mini-vcf-btn">Save contact (.vcf) ↓</span>
              </div>
              <h3>1-Tap .vcf with Photo</h3>
              <p>Toggle profile photo or brand logo directly in contacts.</p>
            </article>

            <article className="store-bento-card">
              <div className="bento-visual bento-map" aria-hidden="true">
                <div className="mini-map-canvas">
                  <span className="mini-map-road r1" />
                  <span className="mini-map-road r2" />
                  <span className="mini-map-pin">⌖</span>
                </div>
                <span className="mini-map-link">Get directions ↗</span>
              </div>
              <h3>Live Google Maps</h3>
              <p>Draggable map preview with custom address &amp; directions.</p>
            </article>

            <article className="store-bento-card">
              <div className="bento-visual bento-socials" aria-hidden="true">
                <span style={{ background: '#1877f2' }}>f</span>
                <span style={{ background: '#25d366' }}>WA</span>
                <span style={{ background: '#e1306c' }}>IG</span>
                <span style={{ background: '#0a66c2' }}>in</span>
                <span style={{ background: '#111827' }}>𝕏</span>
                <span style={{ background: '#ff0000' }}>▶</span>
              </div>
              <h3>36+ Brand Socials &amp; Media</h3>
              <p>Brand icons, 8 gallery layouts &amp; popup media library.</p>
            </article>

            <article className="store-bento-card">
              <div className="bento-visual bento-chart" aria-hidden="true">
                <div className="mini-bars">
                  <span style={{ height: '36%' }} />
                  <span style={{ height: '58%' }} />
                  <span style={{ height: '48%' }} />
                  <span style={{ height: '82%' }} />
                  <span style={{ height: '100%' }} />
                </div>
                <span className="bento-pill-ok">Live views &amp; scans</span>
              </div>
              <h3>Real-Time Analytics</h3>
              <p>Views, QR scans, .vcf downloads &amp; CSV reports.</p>
            </article>
          </div>
        </section>

        <section
          className="store-usecases"
          id="use-cases"
          aria-labelledby="usecases-title"
        >
          <div className="store-section-heading">
            <p className="eyebrow">Use cases</p>
            <h2 id="usecases-title">
              Built for teams, brands &amp; solo pros.
            </h2>
          </div>
          <div className="store-usecase-tiles">
            {useCases.map((u) => (
              <article className="store-usecase-tile" key={u.title}>
                <span className="store-tile-icon" aria-hidden="true">
                  {u.icon}
                </span>
                <h3>{u.title}</h3>
                <p>{u.sub}</p>
              </article>
            ))}
          </div>
        </section>

        <section
          className="store-how-band"
          id="how-it-works"
          aria-labelledby="how-title"
        >
          <div className="store-how">
            <div className="store-section-heading">
              <p className="eyebrow">How it works</p>
              <h2 id="how-title">Live in 4 quick steps.</h2>
            </div>
            <ol className="store-how-grid">
              {steps.map((s) => (
                <li className="store-step-card" key={s.num}>
                  <div className="store-step-top">
                    <span className="store-step-badge">{s.num}</span>
                    <span className="store-step-ico" aria-hidden="true">
                      <WorkspaceIcon name={s.icon} />
                    </span>
                  </div>
                  <h3>{s.title}</h3>
                  <p>{s.sub}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section
          className="store-benefits-section"
          id="benefits"
          aria-labelledby="benefits-title"
        >
          <div className="store-section-heading">
            <p className="eyebrow">Benefits</p>
            <h2 id="benefits-title">Why teams switch from paper.</h2>
          </div>
          <div className="store-benefit-tiles">
            {benefits.map((b) => (
              <article className="store-benefit-tile" key={b.title}>
                <strong>{b.metric}</strong>
                <h3>{b.title}</h3>
                <p>{b.sub}</p>
              </article>
            ))}
          </div>

          <div
            className="store-vs-grid"
            aria-label="Paper versus Digital comparison"
          >
            {compareRows.map(([label, paper, digital]) => (
              <div className="store-vs-row" key={label}>
                <strong className="store-vs-label">{label}</strong>
                <span className="store-vs-paper">✕ {paper}</span>
                <span className="store-vs-digital">✓ {digital}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="store-cta" aria-labelledby="cta-title">
          <div>
            <p className="eyebrow">Ready in minutes</p>
            <h2 id="cta-title">Create your first card free.</h2>
          </div>
          <Link href="/register" className="button">
            Start creating <span aria-hidden="true">↗</span>
          </Link>
        </section>
      </main>
      <footer className="store-footer">
        <Link href="/" className="store-brand">
          <BrandMark />
          <span>{env.APP_NAME}</span>
        </Link>
        <p>Thoughtful introductions. Lasting connections.</p>
        <nav aria-label="Footer navigation">
          <Link href="/privacy">Privacy</Link>
          <Link href="/login">Sign in</Link>
          <Link href="/register">Create account</Link>
        </nav>
      </footer>
    </div>
  );
}
