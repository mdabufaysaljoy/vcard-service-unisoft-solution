import { loadOptionalTracking } from '../../lib/public-card';
import { TrackingConsent } from './tracking-consent';
import { PublicAnalytics } from './public-analytics';
import { PublicCardView } from '@vcard/card-renderer';
import type { PublicCard } from '@vcard/contracts';
import { ShareControls } from './share-controls';
import { WelcomeScreen } from './welcome-screen';

export async function PublicExperience({
  card,
  stableUrl,
  preview = false,
}: {
  card: PublicCard;
  stableUrl: string;
  preview?: boolean;
}) {
  const tracking = preview ? null : await loadOptionalTracking(card.publicId);
  const { download, welcome } = card.content.professional;
  const assetBase = preview
    ? '/api/v1/assets'
    : `/api/v1/public/cards/${card.publicId}/assets`;
  const Container = preview ? 'div' : 'main';
  const link = preview ? (
    <button className="button button-primary contact-download" disabled>
      {download.label.trim() || 'Save contact'}
    </button>
  ) : (
    <a
      className="button button-primary contact-download"
      href={`/q/${card.publicId}/contact.vcf`}
      download
    >
      {download.label.trim() || 'Save contact'}
    </a>
  );
  return (
    <>
      {!preview && <PublicAnalytics publicId={card.publicId} />}
      {!preview && (
        <TrackingConsent publicId={card.publicId} initial={tracking} />
      )}
      {!preview && (
        <a className="skip-link" href="#card-content">
          Skip to card
        </a>
      )}
      <WelcomeScreen
        config={welcome}
        assetBase={assetBase}
        publicId={card.publicId}
        preview={preview}
      />
      <Container
        id="card-content"
        className={`public-card-page${download.floating ? ' has-floating-contact' : ''}`}
      >
        <PublicCardView
          content={card.content}
          headingLevel={preview ? 2 : 1}
          assetBase={assetBase}
          topControls={
            download.top && (
              <nav
                className="public-contact-controls"
                aria-label="Save contact at top"
              >
                {link}
              </nav>
            )
          }
          footerControls={
            <footer className="public-contact-controls">
              {download.footer && link}
              {download.floating && (
                <nav
                  className="floating-contact"
                  aria-label="Floating save contact"
                >
                  {link}
                </nav>
              )}
              {!preview && (
                <ShareControls
                  url={stableUrl}
                  title={card.content.profile?.displayName || 'Business card'}
                />
              )}
              <p className="field-help">
                {preview
                  ? 'Private preview: publish to enable visitor downloads.'
                  : 'Saving a contact requires your confirmation in your contacts app.'}
                {!preview && (
                  <>
                    {' '}
                    Anonymous usage counts ·{' '}
                    <a href="/privacy">Privacy details</a>
                  </>
                )}
              </p>
            </footer>
          }
        />
      </Container>
    </>
  );
}
