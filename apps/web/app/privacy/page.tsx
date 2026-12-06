import Link from 'next/link';
import { parseWebEnvironment } from '@vcard/contracts';
import { requirePrimaryHost } from '../../lib/server-api';
export const dynamic = 'force-dynamic';
export default async function Privacy() {
  await requirePrimaryHost();
  const env = parseWebEnvironment(process.env);
  return (
    <main className="public-card-page">
      <article className="panel privacy-notice">
        <p className="eyebrow">Privacy by design</p>
        <h1>Privacy and your digital cards</h1>
        <h2>Your account and workspace</h2>
        <p>
          When you register, we store your name, email, a salted password hash
          and your private workspace. Your email is a login identifier; email
          ownership is not verified. Other accounts cannot access your drafts,
          media library, reports or settings. Publishing makes the selected card
          content available under its access settings. Do not publish
          information you do not want to share.
        </p>
        <p>
          Account sessions use HttpOnly cookies and expire automatically.
          Password changes and administrative account recovery revoke older
          sessions. There is no email-based password reset in this release;
          contact the service operator for recovery. Account and card data
          remain until an operator-supported retention or deletion process is
          arranged; archiving a card disables public access and preserves its
          history. Encrypted backups may retain historical data under the
          operator’s retention policy.
        </p>
        <h2>Anonymous usage counts</h2>
        <p>
          This instance uses first-party analytics to understand accepted card
          visits, requested contact downloads, and contact-link clicks. No
          optional tracking is loaded unless the owner enabled it and you
          explicitly consent.
        </p>
        <p>
          A first-party HttpOnly visitor cookie lasts up to 24 hours. A visit
          groups refreshes and aliases for 30 minutes. Daily salted hashes
          estimate first-seen browsers per card per UTC day; they do not
          identify people. We store coarse device/browser/OS categories, never
          raw IP addresses, full user-agent strings, contact values, or
          sensitive URL parameters.
        </p>
        <p>
          Raw events expire after {env.ANALYTICS_RAW_DAYS} days; anonymous count
          aggregates after {env.ANALYTICS_AGGREGATE_DAYS} days. The owner can
          export aggregate reports and reset these counts. Country/region
          tracking is unavailable because no location provider is configured.
        </p>
        <p>
          Detected bots, prefetches and private previews are excluded. Public
          visits are measured even when the visitor is signed in.
          JavaScript-disabled page views are not measured. Clicks indicate
          intent; downloads indicate requests, not confirmed contact imports,
          calls, or physical QR camera scans.
        </p>
        <p>
          Unrestricted cards work without JavaScript. Protected and
          visit-limited cards require JavaScript and a short-lived HttpOnly
          access cookie to authorize the card and download its contact file.
          Cookie blocking can reduce the accuracy of refresh grouping.
        </p>
        <p>
          Access grants last at most 30 minutes and are revoked when the owner
          changes policy, password or publication status. A quota counts
          accepted QR page openings, not physical scans. Authorized aliases do
          not consume that allowance. Previously downloaded files cannot be
          recalled.
        </p>
        <p>
          Optional Google Analytics 4, Meta Pixel and trusted Google Tag Manager
          integrations run only after permission, inside a sandboxed frame that
          cannot read the contact page or its cookies. Providers receive your
          network information, a generic title, the stable card URL and
          optionally coarse action types; no contact values are sent by this
          application. Cookie-based attribution and some provider features are
          deliberately unavailable in this isolated frame. You may decline or
          withdraw permission from the card; withdrawal stops future requests
          but cannot recall already sent events. Consent expires with the card
          session or a policy change. Native anonymous counts work
          independently.
        </p>
        <p>
          The owner keeps security history for up to 365 days and may keep
          encrypted backups under a separate retention policy. Unpublishing a
          card stops future access; it cannot erase copies already downloaded or
          retained in backups.
        </p>
        <Link prefetch={false} className="text-link" href="/">
          Instance home
        </Link>
      </article>
    </main>
  );
}
