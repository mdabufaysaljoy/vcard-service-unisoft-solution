# Digital card platform

A self-hosted digital business card service with a public storefront at `/` and self-service accounts at `/register`. Anyone can create an email/password account and immediately use their own private workspace. Each account can create, design, publish and manage cards, QR exports, media, folders, reusable designs, imports and reports. Existing bootstrap-owner accounts and permanent QR URLs remain compatible. The original phases 0–10 are complete; the owner's approved 2026-12-06 scope amendment adds individual public accounts, without billing, teams or social login. No real deployment is authorized or performed.

## Local setup (macOS / Linux)

Use Node.js 24 LTS (`nvm use`), npm and Docker Compose. Dependencies/workspaces are pinned in package-lock.json. Card publication and alias claims use transactions, so Mongo must be a replica set (one local member is sufficient).

```sh
npm ci
cp .env.example .env
docker compose up -d --wait mongo
docker compose exec -T mongo mongosh --quiet /init-rs.js
npm run migrate
```

The initialization script is idempotent: it creates rs0 only if uninitialized, preserves existing data/configuration and waits up to 20 seconds for a primary. The example URI uses `replicaSet=rs0&directConnection=true` because Docker exposes one local endpoint on port 27018. Compose binds Mongo to loopback; its unauthenticated development configuration must never be public.

For an existing Phase 1 installation, **keep your .env and Mongo volume**. Stop the local Mongo container, restart it using the updated Compose command, run the initialization command above, and update only your local MONGODB_URI as shown in .env.example. Run `npm run migrate`, then restart the API. Do not delete the volume or re-bootstrap/reset an existing owner. No existing credentials are overwritten by the scaffold or migrations. Production changes require separate authorization.

Start the service, then open [localhost:3000](http://localhost:3000) and choose **Create your account**. Registration signs you into a new private workspace; no owner bootstrap or default password is needed.

```sh
npm run dev
```

The original optional operator bootstrap remains available for a singleton legacy owner, substituting your own values:

```sh
npm run owner:bootstrap -- --email '<owner-email>' --display-name '<your-name>' --workspace-name '<workspace-name>'
npm run dev
```

The password is entered twice without echo (12–128 characters). No default password or public administrative setup endpoint exists. Public signup creates only its own workspace, never the singleton administrative identity. Bootstrap is idempotent for the normalized owner email and never changes an existing password, workspace identity or settings. Another email is refused once an owner exists.

Open [the local app](http://localhost:3000) using the hostname in PUBLIC_BASE_URL (`localhost` and `127.0.0.1` are distinct). The same-origin web proxy sends `/api/v1/*` to loopback API port 4000. Stop development with Ctrl-C; `docker compose stop mongo` preserves its volume.

`npm run dev` first checks that the configured MongoDB is a writable replica set. If it is stopped or standalone, startup exits with the local setup commands instead of opening a broken workspace. Start/initialize Mongo using the commands above, keep the replica-set connection options from `.env.example`, then run development again. The check never changes databases, creates an owner or resets data. A fresh database supports public signup; the original operator bootstrap remains optional.

Native Mongo is also supported: start `mongod --dbpath <separate-local-directory> --replSet rs0 --bind_ip 127.0.0.1 --port 27018`, then initialize one member at `127.0.0.1:27018` through mongosh. Do not reuse the Docker init member address (localhost:27017) for native Mongo. Existing replica sets/Atlas may be configured with their actual authenticated URI; no live integration has been tested or authorized.

## Card workflow and current boundaries

Open Cards → Create card → enter a private label → edit identity, repeated contacts/companies/roles, formatted summary, location, social links, actions, images and appearance. Debounced autosave and Save changes persist the draft. Empty identity/invalid contacts may remain in drafts, but publication requires a name or organization and valid provided contact values. On narrow screens use Edit/Live preview; the shared renderer also powers the saved owner-only preview and published page.

Review & publish creates an immutable public snapshot at `/q/<publicId>`. Editing afterward leaves that snapshot live until republished. The optional `/v/<alias>` shares the same access policy. Renaming/removing an alias preserves old claims and their target; it never changes the stable q URL. Keep the primary host under your control: retiring/changing it can break existing printed/NFC links.

Conflicting revisions return 409 and preserve local form values; reload requires an explicit discard confirmation. Failed saves expose retry. Navigating away with unsaved content/alias changes warns before discarding them. Editor entry links use a fresh document to preserve browser unload/back warning behavior.

Clone creates an independent, unpublished card with a new immutable ID and no alias/publication history. Unpublish/archive immediately deny public q/alias/API access. Restore is unpublished until explicitly republished. Permanent deletion is not exposed. Card lists offer an on-demand real QR preview and a design/download link. No fake metrics or future-phase navigation are shown. Welcome and contact-download preferences apply to the explicitly published snapshot; preview them privately before publishing.

## Content and local images

Choose Executive, Minimal, Creative, Portrait, Portfolio or Nocturne in Design studio; Standard remains compatible with Phase 2 cards. Templates share the same canonical content and renderer, so switching preserves data. Use palette presets, manual hex colors, safe system fonts, sizes, alignment and visible block ordering. Contrast warnings help identify hard-to-read combinations. Summaries use typed paragraphs with bold/italic/underline, alignment, size/color and undo/redo, with a derived plain-text equivalent. Social links are ordinary HTTPS links or supported handles; no provider integration or login is involved.

Copy the Phase 3 storage settings from .env.example into an existing .env without replacing your credentials or database configuration, then run `npm run migrate`. The default `UPLOAD_DIR=../../var/uploads` is relative to the API workspace (`apps/api`) when using root npm commands. An absolute path is recommended for a persistent self-hosted setup. The API creates this private directory if needed and must have read/write permission. Never configure Nginx or another server to expose it as a static directory. Back up this directory **together with MongoDB**; images cannot be recovered from database metadata alone.

Uploads accept JPEG/PNG/WebP, default maximum 15 MiB per image and 24 million decoded pixels (40 million maximum configurable), with a 2 MiB QR-logo cap. Images are decoded, auto-oriented, re-encoded to WebP up to 2048px, stripped of metadata and given a thumbnail. Animated images, SVG, documents, mismatched types and broken files are rejected. Defaults allow 20 gallery images per card and 1 GiB retained optimized image/thumbnail bytes per workspace. These are configurable technical safety limits, not commercial plans. The single-process upload limiter and image-processing concurrency are bounded.

Draft photos require the owner session. Public image URLs work only for images referenced by the current published card; unpublish/archive denies them immediately. New uploads and replaced draft photos stay private until explicit publish. Replacement/removal keeps the previous stored file so existing publications and clones retain their references. No permanent deletion, orphan cleanup, searchable library or general media reuse UI is exposed yet; those belong to Phase 8. Increase the configured storage safety limit if it fills; do not manually delete referenced files.

## QR design and print exports

The builder now has Content → QR design → Review & publish. Opening QR design saves pending content first; continuing to review saves the QR draft. Card-list previews render only when requested, avoiding unbounded per-card generation. QR changes autosave with the same card revision, conflict retention/reload confirmation, retry and unsaved-navigation warning. Compare the editable draft against the read-only immutable published design. Publishing captures both content and private QR settings; later changes remain drafts until republished.

Choose square/rounded/dots/mixed modules, safe finder outer/eye shapes, foreground/background and independent corner gradients, transparency/inversion, a clear quiet zone of at least four modules, and original outline/ticket/banner/badge frames or none. CTA text uses bundled licensed Latin/Bengali font paths. Built-in diamond/plus/person logos or an owned JPEG/PNG/WebP upload are supported, with a 2 MiB original-file cap and bounded size/padding. Logo selection defaults to H correction; L/M/Q/H remain selectable with warnings for riskier combinations. Starting designs reset appearance only; reusable saved preset CRUD remains Phase 8.

Every QR encodes the exact primary `/q/<publicId>` URL displayed in the studio. Content, alias, style and template edits do not replace it. Draft previews are labeled; printed links to unpublished/archived cards remain unavailable until explicitly published. Exports use the selected **saved** draft or published snapshot and reject a stale revision.

PNG, self-contained SVG and image-backed print PDF are rendered locally. Export widths are 256/512/1024/2048 pixels; frames with a caption add height while preserving aspect ratio and margin. PDF print width is 30/50/75/100 mm. The PDF embeds the same verified raster, including the frame, CTA and logo, rather than promising unlimited vector resolution. Choose enough pixel width for your physical print size. SVG modules/frames/CTA are vector paths; uploaded logos are embedded optimized PNG data with no remote references.

An independent jsQR worker decodes the actual export raster to the exact stable URL at the requested size. Unreadable exports are blocked with redesign guidance. Transparent output is checked on explicit white/black backing and reports actual results; other surfaces remain unverified. A design that reads only against dark backing is blocked from white-paper PDF export. Automated decoding cannot guarantee every camera or material. Before a print run, inspect a full-size proof, keep the quiet zone clear, and scan it with real Android/iPhone cameras at different distances and lighting. Actual phone/physical-print checks have not been performed here.

Run `npm run migrate` to record additive migration 004 after updating an existing installation; keep the owner, volume, uploads and primary host. QR settings default compatibly for old cards/publications. `QR_REQUESTS_PER_MINUTE` defaults to 60 and `QR_EXPORTS_PER_MINUTE` to 10 per workspace; rendering/verification concurrency is two per API process. These are technical safety bounds. No paid service, Redis, public QR-rendering API or visitor contact-download feature is introduced.

## Owner recovery and secret input

```sh
npm run owner:reset-password -- --email '<owner-email>'
```

Local administrative recovery invalidates every session without changing workspace/card identities. It needs database access, not an email provider. For noninteractive bootstrap/recovery, add `--password-stdin` and pipe exactly one password line from your secret manager or a protected file. Never include passwords in arguments/history. Commands never echo passwords. Do not run these commands on production without explicit authorization.

## Checks

```sh
npm run lint
npm run typecheck
npm test
npm run test:integration
PUBLIC_BASE_URL=https://localhost:3000 npm run build
npx playwright install chromium firefox webkit
npm run test:e2e
```

`PUBLIC_BASE_URL=https://localhost:3000 npm run check` runs the whole suite. PDF raster-verification tests require Poppler (`brew install poppler` on macOS or `sudo apt-get install poppler-utils` on Debian/Ubuntu); it is not required at application runtime. Tests allocate disposable Mongo processes/replica sets and generated credentials, never your .env database contents. First run may download Mongo. With a native executable installed:

```sh
MONGOMS_SYSTEM_BINARY="$(command -v mongod)" MONGOMS_SYSTEM_BINARY_VERSION_CHECK=false PUBLIC_BASE_URL=https://localhost:3000 npm run check
```

Builds compile contracts, QR engine, shared card renderer, then API/web. Keep the QR engine assets directory and compiled decoder worker with the package. Typecheck includes scripts/tests. `npm run format` formats source. Run checks sequentially; generated packages/Next files are shared.

Production mode refuses an HTTP public origin. The HTTPS build override validates production configuration without configuring TLS or deploying. For a local compiled smoke run after building, use separate terminals:

```sh
npx dotenv -e .env -- npm start -w @vcard/api
PUBLIC_BASE_URL=https://localhost:3000 npm start -w @vcard/web
```

Actual production login requires HTTPS for secure cookies. Production packaging and guarded backup/restore are documented in [release and recovery](docs/release.md). Actual owner deployment requires separate approval.

## Documentation

- [Architecture and decisions](docs/architecture.md)
- [Implemented API](docs/api.md)
- [Environment and operations](docs/deployment.md)
- [Testing](docs/testing.md)
- [Progress and phase evidence](PROGRESS.md)

## Public cards and contact downloads

Published cards work without an owner login at their permanent `/q/<publicId>` URL and all retained `/v/<alias>` URLs. The primary URL stays unchanged across content, design and alias edits. Share uses the native device share sheet when available; otherwise it copies that permanent URL, with a selectable URL fallback when clipboard access is unavailable. Review/publish also offers owner copy/share controls; QR studio provides verified downloads and a print action. PDF export is the option for an exact physical print width.

The configurable Save Contact links (top, footer and floating, independently enabled) download a real UTF-8 vCard 3.0 file. `/q/<publicId>/contact.vcf` and `/v/<alias>/contact.vcf` enforce the same current-published/status policy as the card and its referenced assets. Downloads never expose a newer private draft. Unpublish/archive immediately deny these paths; restoring remains unpublished until explicitly published. Import requires the visitor's confirmation; a browser cannot silently save a contact.

Export includes the permitted structured name, repeated typed phones/emails/websites, full address, plain summary, and selected primary company/role. The title/organization/both preference applies to company fields and additional company/role notes. Custom contact labels use optional `X-ABLabel` groups; other importers can use the standard type fields. Empty/unsupported fields are omitted. The optional published profile photo is converted locally to JPEG at most 256px/64 KiB, stripped of metadata; no remote image is fetched. Interoperability follows [vCard 3.0 RFC 2426](https://www.rfc-editor.org/rfc/rfc2426) and [MIME directory RFC 2425](https://www.rfc-editor.org/rfc/rfc2425). Actual iOS/Android import remains pending hardware QA.

Enabled welcome images appear in an accessible, skippable modal for the configured 2.5–10 seconds. Session policy uses per-card sessionStorage; if storage is denied, it falls back to once per document visit. Visit policy shows on each page visit, never on contact/share clicks. Reduced-motion visitors skip the splash; only successfully loaded images open it; failed images stay nonblocking and a 1.5-second loading deadline skips slow images. Without JavaScript unrestricted cards and contact downloads still work and no splash blocks them. Test welcome settings with **Open saved private preview → Preview welcome screen** before publishing. Public metadata defaults to noindex with the stable URL as canonical; unavailable cards do not reveal private identity. Native analytics is described below. Protected and visit-limited cards use the Phase 7 authorization gate below.

## Native analytics and the UniSoft theme

Phase 6 adds first-party analytics at `/dashboard/analytics` and `/dashboard/cards/<id>/analytics`, with rolling 30-day figures on card tiles. Reports offer local-date/IANA-timezone filters, daily/weekly/monthly trends, prior-period comparisons, accessible chart tables, source/device/browser/OS/action breakdowns and actual CSV downloads. Empty reports show zero data; country/region is explicitly unavailable without a location provider. No third-party account or tracker is required.

A **page view** is an accepted visible JavaScript browser activation grouped per card for 30 minutes. Refreshes and retained aliases within that visit do not add a view. A **QR landing** is an accepted visit beginning at `/q/`; it does not prove a physical camera scan. `/v/` starts direct visits. Contact requests are counted only after generating a permitted VCF; clicks are validated against current public action IDs and represent intent, not completed calls/emails/imports. Metadata, JSON/media GETs, private previews, requests carrying owner-session cookies, known bots and detectable prefetches are excluded. JavaScript-disabled page views are not measured; permitted viewing/downloads still work.

A first-party HttpOnly visitor cookie lasts 24 hours; the API stores only daily salted visitor hashes in raw events and short-lived hashed visit/first-seen records, not raw cookie tokens, IP addresses, full user-agent strings, contact data or sensitive query parameters. **Daily unique estimates** sum first-seen browser/card/UTC-day counts; the same person on different cards/days or after clearing cookies can count again. Blocking cookies can prevent action association or reduce grouping accuracy. Public `/privacy` explains these semantics.

`ANALYTICS_RAW_DAYS=90` and `ANALYTICS_AGGREGATE_DAYS=365` configure retention. Raw-event pagination is owner-only; aggregate reports remain after raw events expire. TTL indexes and request-time expiry checks both apply. The confirmed **Reset analytics** action removes only scoped analytics and logs the reset; cards, content, permanent URLs and access quotas are untouched.

The frontend now uses the actual local UniSoft Solutions / Retailer Suites visual references: deep navy navigation, blue/violet gradients, cyan accents, soft rounded white panels and responsive forms/tables. New cards use matching blue defaults. Existing saved card palettes, QR designs, public IDs and published versions are retained. Core layouts are tested at 320/375/390/430/768/1280/1440 in Chromium/Firefox/WebKit; actual mobile hardware remains separate QA.

## Access controls and optional integrations

Open **Access & tracking** from a card tile or saved preview. Configure an optional password, an inclusive start/exclusive end in the selected IANA timezone, a total accepted QR visit allowance, or disable/resume public access. Save explicitly; changes revoke previous visitor grants and are audited. Limit changes require confirmation and preserve usage. **Reset QR allowance** requires typed confirmation and resets quota only, retaining analytics. Native **Reset analytics** does not reset allowance. Clone starts with default policy and tracking off.

A visit is an accepted QR page opening, not a verified camera scan. The server atomically reserves finite allowance after password/schedule checks. A 30-minute card-scoped grant prevents refresh/alias double counting and lets the final accepted visitor render/download; new QR and alias visitors are blocked once exhausted. Alias visits before exhaustion do not consume QR allowance. GET/prefetch/owner preview and failed unlocks do not consume quota. Unlimited visits do not increment the quota counter. Protected/limited cards require JavaScript and access cookies; unrestricted content remains server-rendered. Every public API/alias/contact/image route enforces the same policy, and private owner preview remains available. Already downloaded files cannot be recalled.

GA4, Meta Pixel and GTM settings default off. Only validated IDs and fixed integrations are accepted. Visitor consent is required before any provider script/request; withdrawal stops future tracking. Scripts run in an opaque sandbox that cannot read contact DOM/cookies, with only generic page/action data supplied. This deliberately limits cookie attribution and some provider features. Keep `TRACKING_GTM_ALLOWED=false`; enabling a reviewed trusted GTM container requires explicit deployment configuration plus owner confirmation. No live provider account is configured by local tests. See [architecture](docs/architecture.md), [API](docs/api.md), [deployment](docs/deployment.md) and [test coverage](docs/testing.md).

## Organization, reusable assets and vanity hosts

Use **Folders**, **Presets**, **Media**, **CSV import** and **Domains** in the workspace navigation. Folder deletion unassigns/moves cards without deleting them. Filter cards by folder and expand bulk selection for up to 25 revision-checked move/archive/CSV actions, or up to ten actual QR PNG/SVG/PDF files in a ZIP. ZIP `results.json` records per-card failures; entries use generated public IDs, never user filenames or paths. The 32 MiB cap, sequential rendering and existing QR decode/usage limits are technical safety bounds, not subscription limits. Refresh the card list after mutations to load new revisions.

Save appearance or QR presets in their editors; pending edits are saved first. Apply copies style into the draft, preserving contacts, live publication and stable QR identity. Preset deletion leaves applied copies intact. The preset gallery offers appearance previews and explicitly labeled example QR patterns, which are not a published card. QR custom logos remain scoped references protected against cleanup.

The media library searches labels/purpose/IDs, supports label changes and upload, and marks saved references. Reuse ready images directly in editor upload controls. Only unreferenced assets can enter recoverable trash; **all immutable publication versions**, saved drafts and QR presets protect references. The unreferenced toggle filters the current page; browse further pages to inspect more assets. Restore remains possible until permanent cleanup. After `MEDIA_TRASH_DAYS` (7 by default), permanent cleanup needs explicit confirmation and backup acknowledgement; it removes only that metadata record's generated variants and releases storage accounting once. Interrupted cleanup stays unavailable and can be retried. No automatic disk sweep or historical-version purge is provided.

CSV import offers a sample, file/paste input, explicit column mapping, dry-run row errors, case-insensitive label duplicate skip/allow, optional existing folders and built-in/saved card appearance presets. Bounds: 200 records, 20 columns, 4096 characters/cell, 256 KiB UTF-8 input. Valid rows create unpublished drafts with new IDs; invalid rows do not write cards. A scoped preview plan lasts 15 minutes; commit is atomic/repeat-safe and its results remain available for 24 hours. Lost responses can be retried using the same plan ID; a new preview is a new intentional import. No existing card is overwritten or published.

Vanity domains remain optional. Add a public hostname to receive its TXT challenge and routing instructions. Configure your ingress IP allowlist, DNS and valid HTTPS certificate separately, then explicitly verify and activate. The verifier requires matching DNS TXT, **every** resolved A/AAAA address in the approved public ingress list (at most four), and certificate-valid HTTPS proof pinned to those checked addresses; redirects/private destinations are rejected. Successful proof can be activated within one hour and expires after seven days. Active hosts redirect only owned published q/v/VCF routes to the fixed primary host, where password/schedule/quota/media/analytics continue to work without cross-domain cookies or duplicate activations. Unknown/unverified/expired/detached hosts and vanity management/API requests are denied. Suspending/detaching a host stops its links; primary printed QR links are preserved. Live verification is **pending** until the owner supplies and authorizes a real domain/ingress/certificate. No live DNS change, certificate enrollment or production deployment is performed. See [deployment](docs/deployment.md) and [API](docs/api.md).

## Hardening and operations

See [quality and requirement traceability](docs/quality.md), [privacy/retention and encrypted offline backups](docs/operations.md) and [safe support/debugging](docs/support.md). Backup commands are owner-operated; no schedule or production operation runs automatically. The disposable production restore drill passes; real server publication still requires your approval.

## Phase 10 release status

Current local gate passed: **13** Docker release steps, lint/types, **95 unit**, **122 integration** and **34 browser scenarios**; the complete regression command and expanded production recovery command both exited 0. See PROGRESS.md for current evidence and retained historical diagnostics. Original phases 0–10 and the approved public-account amendment are complete. Use [release and recovery](docs/release.md) for setup and remaining real DNS/TLS/device/provider/VPS checks. Ready for owner-controlled deployment; **not deployed**, and Internet publication requires separate approval.

## Public account operations

`/register` creates an account and immediately signs in. Email is normalized and unique but is not verified; no external email service or email-based reset is claimed. Existing and new accounts use the same protected dashboard. Each owns one workspace; other accounts cannot read its drafts, media, reports or settings. Published cards remain governed by their public access policy. All signed-in workspace sessions are excluded from native analytics; signed-in visitors can unlock another workspace's card normally.

The local operator can recover a specific account with `npm run account:reset-password -- --email '<account-email>'`; enter the new password securely when prompted. It revokes only that account's sessions and audits the recovery. `owner:reset-password` retains its original bootstrap-owner-only semantics. Do not ask customers to send passwords in chat/email. Backup/restore covers every account together and revokes historical authorization for all restored accounts.

The extension-related hydration exception is limited to root HTML attributes, including the screenshot's `crxlauncher` decoration. Descendant mismatch diagnostics remain enabled and CSP is unchanged. No broad console/error suppression or injected extension code is used. Production publication still requires separately approved hosting/DNS/TLS; public signup is an application feature, not proof of an Internet deployment.
