# Owner-controlled release and recovery

Phase 10 prepares a release; it does not authorize deployment. Commands below are an operator runbook, not actions already performed on a real server. Local verification uses generated credentials, a disposable certificate and isolated Docker projects. See PROGRESS.md for actual results. Never point tests at owner data.

## Artifact and host requirements

Use the lockfile with Node 24 LTS, npm, Docker Engine/Compose v2, and an encrypted persistent Linux disk. Start with 4 GB RAM, two CPU cores and storage for Mongo, media, logs, retained images and at least three times the combined compressed database/media backup size. Measure the real workload before increasing limits. The Compose service limits total about 3 GB plus host overhead. One API process is intentional: rate limiting is process-local. Mongo is an authenticated single-node replica set for transactions, not a high-availability cluster. No Redis, paid QR provider, email provider or external analytics is required.

`Dockerfile` provides API, standalone Next web and offline administrative tools targets; base images are pinned by digest. API/web/proxy run as UID 1000/1000/101, Mongo drops to UID 999 after its initialization helper. Tools run as UID 1000. Web has no database secret. Mongo and API have a private internal database network; only the proxy publishes ports, on loopback by default. API/web/proxy have read-only roots and dropped capabilities. Mongo requires writable database/config volumes and its official root initialization helper. The short-lived TLS helper copies certificate files into a restricted volume; it has no network. Neither helper is an application listener.

Persistent named volumes are `mongo-data`, `mongo-config`, `media-data`, `backup-data` and `tls-data`, scoped by project name. Keep the exact project name and original primary HTTPS origin across releases. Never use `docker compose down --volumes`, `docker volume prune`, an unreviewed restore, or a new origin against an existing owner installation. Database/media data are not stored in containers. Unknown uploads are never swept automatically.

## Prepare configuration without starting services

From the repository root, after `npm ci`:

```sh
npm run release:prepare -- --directory /owner/private/vcard-release --origin https://cards.example.com --project personal-vcard --http-port 8080
```

Replace the example with the permanent owned origin before generating any printed QR. Preparation requires a new directory; it never replaces existing secrets. It generates mode-600 database credentials, replica key, application URI, backup key and `release.env`, plus a generated primary-host-only Nginx configuration. The directory is mode 700. No certificate is issued, DNS changed or container started. Keep configuration and a separate recovery copy encrypted outside this repository. Do not print secrets or commit generated files. `.env.production.example` describes configuration names only; it is not a credential source.

Supply a valid owner-provided full chain and private key at `tls/fullchain.pem` and `tls/privkey.pem` inside that directory; restrict the private key to mode 600. Validate matching keys, hostname, chain and expiry using your approved certificate tooling. ACME enrollment/renewal and DNS/firewall changes require separate owner authorization and are not automated here. Local smoke uses a self-signed test certificate; this is not evidence of public certificate validity.

On Linux, the Node service UID 1000 must be able to read `secrets/mongo_app_uri` and `secrets/backup_key`; make those files owned by UID 1000 while retaining mode 600 and private parent-directory access for the operator. Mongo's root helper securely copies its separate files to UID 999. Compose file secrets are local bind mounts, not an encrypted secrets manager. TLS keys are copied to UID 101 mode 400. Never broaden secret permissions to make startup work. Existing database users are initialized only on a fresh volume; changing generated secret files does not rotate an existing Mongo user's password.

Use explicit configuration on **every** operation:

```sh
docker compose --env-file /owner/private/vcard-release/release.env -f compose.production.yml config --quiet
docker compose --env-file /owner/private/vcard-release/release.env -f compose.production.yml build api web tools
```

Record source/lockfile hashes and image IDs. Set `RELEASE_API_IMAGE`, `RELEASE_WEB_IMAGE`, `RELEASE_TOOLS_IMAGE` to unique reviewed release tags in `release.env`; retain previous images. Local tags are defaults, not a registry publication. The internal API rewrite authority `http://api:4000` is fixed at build time; the primary origin is read at runtime. Never build with owner secrets: `.dockerignore` excludes environment/private files and test adapters.

## Owner-approved first startup

The generated binding is loopback only. To expose the service, review firewall, origin/certificate, host ports and ingress before explicitly changing `RELEASE_BIND_ADDRESS`. For a normal public HTTPS origin use host HTTPS 443; choose the desired host HTTP port deliberately (the preparation CLI accepts unprivileged HTTP ports; an approved operator may change `HTTP_PORT=80` in `release.env`). Nginx always listens on unprivileged 8080/8443 inside the container. Do not place a cache in front of private/policy routes, expose Mongo/API/web ports or publicly mount media.

```sh
docker compose --env-file /owner/private/vcard-release/release.env -f compose.production.yml up -d --wait --wait-timeout 180
```

Fresh Mongo creates a restricted readWrite application user and replica set once. Existing replica configuration is validated, never forcibly reset. `GET /api/v1/health` is liveness; `/api/v1/ready` checks database, indexes and media readiness. HTTP redirects to the fixed HTTPS origin; unknown TLS SNI fails the handshake and unexpected primary Host fails closed. Only TLS emits HSTS. Default proxy accepts the primary hostname only; optional owned vanity hosts require the separate explicit domain runbook in deployment.md.

Bootstrap interactively through the tools profile (TTY password prompt; no default credentials):

```sh
docker compose --env-file /owner/private/vcard-release/release.env -f compose.production.yml --profile ops run --rm tools scripts/owner.ts bootstrap --email owner@example.com --display-name 'Owner' --workspace-name 'Personal workspace'
```

Check `scripts/owner.ts` usage for exact required arguments; bootstrap is idempotent and does not replace an existing owner. Use `--password-stdin` only with a secure input channel, never a shell argument or history value. Log in over the original HTTPS origin, create/save/publish a card, verify its immutable q URL, alias, media, VCF and QR. Edit a draft and confirm the live publication stays unchanged. Test phone widths and protected access. `owner.ts reset-password` is local administrative recovery with secure password input; it revokes sessions. Do not use the HTTP API for setup.

## Consistent backup

Choose an outage window and stop **all** writers, including API/web/proxy and other tools, while Mongo remains running:

```sh
docker compose --env-file /owner/private/vcard-release/release.env -f compose.production.yml stop proxy web api
docker compose --env-file /owner/private/vcard-release/release.env -f compose.production.yml --profile ops run --rm tools scripts/backup.ts create --output /backups/new-generation.vcard-backup --key-file /run/secrets/backup_key --offline-confirmation APPLICATION_STOPPED
docker compose --env-file /owner/private/vcard-release/release.env -f compose.production.yml --profile ops run --rm tools scripts/backup.ts verify --file /backups/new-generation.vcard-backup --key-file /run/secrets/backup_key
```

Use a new filename for every generation. No existing archive is replaced. `/backups/.staging` is on persistent encrypted disk, not the small application tmpfs. Allow enough free space. Archive authentication completes before extraction; exact regular-file paths, schema, inventory, sizes and SHA-256 checksums are verified. Legacy bounded macOS AppleDouble metadata is discarded. No links, devices, arbitrary paths or extra payloads are accepted. Source files stay unchanged.

Export the encrypted archive into a new private operator file; shell noclobber prevents host-file replacement:

```sh
(
  set -C
  umask 077
  docker compose --env-file /owner/private/vcard-release/release.env -f compose.production.yml --profile ops run --rm --no-deps -T --entrypoint node tools -e 'require("fs").createReadStream("/backups/new-generation.vcard-backup").pipe(process.stdout)' > /owner/backups/new-generation.vcard-backup
)
npm run backup:verify -- --file /owner/backups/new-generation.vcard-backup --key-file /owner/private/vcard-release/secrets/backup_key
```

Check the command exit status and verify the copied archive, then transfer it off-server using an owner-approved secure channel. Keep the backup key separately, with an offline recovery copy of configuration, original origin, release images/source and lockfile. Do not print decrypted content or keys. Restart with `up -d --wait`; check stable URLs. No recurring backup or automatic deletion schedule is installed. See operations.md for retention and privacy.

## Restore into a separate empty destination

Never restore over an existing owner database/media or while writers are running. Preserve the source unchanged. Prepare a **new project/configuration/volumes** with the exact original HTTPS origin and a new named application database. Keep the old project stopped during cutover because the origin/ports are the same. Supply the original backup key to the target's private `secrets/backup_key`; retain the target's newly generated database credentials. Transfer the encrypted archive into its backup volume through a controlled tools container. Start only Mongo and mongo-init first:

Import the encrypted file into the new target backup volume without replacing an existing file, then initialize the target and restore:

```sh
docker compose --env-file /owner/private/vcard-recovery/release.env -f compose.production.yml --profile ops run --rm --no-deps -T --entrypoint node tools -e 'require("stream/promises").pipeline(process.stdin,require("fs").createWriteStream("/backups/recovery.vcard-backup",{flags:"wx",mode:0o600})).catch(()=>{process.exitCode=1})' < /owner/backups/new-generation.vcard-backup
docker compose --env-file /owner/private/vcard-recovery/release.env -f compose.production.yml up -d mongo-init
docker compose --env-file /owner/private/vcard-recovery/release.env -f compose.production.yml wait mongo-init
docker compose --env-file /owner/private/vcard-recovery/release.env -f compose.production.yml --profile ops run --rm tools scripts/backup.ts restore --file /backups/recovery.vcard-backup --key-file /run/secrets/backup_key --target-uri-file /run/secrets/mongo_app_uri --target-media /var/lib/vcard/media --expected-origin https://cards.example.com --offline-confirmation APPLICATION_STOPPED --confirmation RESTORE_NEW_EMPTY_DESTINATION
```

The explicit URI must name a database, be a private regular file and refer to the intended new target. The target database must contain **no collections**; media must be an existing real empty directory. Initial database user metadata does not count as application collections. The source database name is stored in new manifests; old Phase 9 backups require the additional explicit `--source-database <original-name>`. Namespaces are mapped to the new name without `--drop`. An origin mismatch, wrong key, corrupted/malformed archive or nonempty destination fails before restore mutation. The command trusts the operator's stopped-writer attestation; it cannot stop other administrators.

A `.vcard-restore-incomplete` marker blocks API media readiness throughout restoration. Failure leaves the new destination offline and possibly partial; investigate privately and use a fresh isolated destination. Do not delete the marker and serve partial data. No automatic rollback, overwrite, purge or repair is attempted. On success media and database have been restored, old owner sessions/CSRF/access grants/visitor visit groups/import plans are revoked, owner credential epochs advance and a safe `system.restore` audit event is added. Historical analytics, published/draft versions, policy counters, IDs, aliases, media references and migration markers remain. The original owner password still works; log in again. Restore does not rewind current live quota safely unless writers were stopped.

Run the matching image's idempotent additive migration command before starting writers:

```sh
docker compose --env-file /owner/private/vcard-recovery/release.env -f compose.production.yml --profile ops run --rm tools scripts/owner.ts migrate
docker compose --env-file /owner/private/vcard-recovery/release.env -f compose.production.yml up -d --wait
```

Verify login, drafts versus publications, original public IDs/aliases, original QR scan, media hashes and accounting, VCF, password access, revoked old cookies, readiness and the restore audit. Do not run cleanup until these checks pass. A test archive verification alone is not a recovery certification. The automated local drill exercises this actual container path with a renamed database and real media.

## Upgrade and rollback

1. Preserve original origin/project/secrets/volumes and record current image IDs and migration markers. Review release notes/schema compatibility. Build unique candidate tags; run the full regression and isolated release drill against disposable data.
2. Stop all writers and create/verify/copy a consistent encrypted backup. Keep previous release images and matching configuration. Record an outage/cutover decision; never run two API versions writing to the same database.
3. Select candidate immutable image tags. Run `tools scripts/owner.ts migrate` once against the intended database. Existing migrations are additive/versioned/idempotent; do not substitute destructive ad hoc migrations. Start and check health, login, publishing, existing protected/public/VCF/media/QR flows and restart persistence.
4. If checks fail, stop writers. An image-only rollback is allowed **only after confirming old code can read all current schemas and values**, including audit action `system.restore`. Do not assume compatibility. Otherwise restore the pre-upgrade backup into a new project/empty database/media using its matching images and original origin; verify before owner-approved cutover. Preserve the failed candidate and original data for review. Writes after the backup may be lost on snapshot rollback; decide deliberately before cutover.

For certificate renewal, install an approved matching renewed pair in the private source directory, run `tls-init` as a one-shot again (it copies to the restricted TLS volume), validate `proxy nginx -t`, and restart proxy to load it. Monitor expiry and external trust. Do not add wildcard acceptance or disable certificate checks. No automated renewal or live domain check was performed here.

## Final owner checklist and external blockers

- Confirm stable owned primary origin, DNS A/AAAA, firewall and valid publicly trusted TLS/renewal with real server access. None supplied/authorized here.
- Provision encrypted disk, off-server backup/recovery key custody, monitoring/alerts, capacity and planned restore windows. Local Docker success does not measure VPS/field performance or high availability.
- Execute the approved startup and verify real owner credentials, stable printed/NFC URLs, mobile layouts and QR/VCF on physical iOS/Android/Contacts/printers. Hardware and real contacts applications remain unavailable locally.
- Optional vanity domains need ownership/routing/certificate evidence; providers need actual approved accounts and consent review. They remain off/unconfigured. No paid enrollment or live telemetry is required for core use.
- Run hosted CI/Linux AMD64 as appropriate for the target; local Docker platform evidence is recorded separately. Formal assistive-technology/legal/security certification is not claimed.
- Approve deployment/cutover separately. No server connection, real DNS/certificate issuance, owner restore, registry push or publication is authorized by this implementation.

## Public-service scope update (2026-12-06)

The approved amendment enables a public storefront and individual signup by default. A fresh database no longer requires bootstrap to let visitors create accounts. Bootstrap remains optional for a legacy operator account and never overwrites an existing email. Each signup creates only its own workspace; there is no public tenant administration, billing or OAuth. Before any separately approved Internet deployment, review the account/privacy notice, capacity, abuse response and recovery contact channel for the actual service. Email is unverified and automatic email reset is not provided. Use the local tools `scripts/owner.ts reset-account-password --email <account>` with the secure prompt to recover exactly one account; do not collect passwords through support messages.

Signup uses bounded in-memory attempt/hash limits. Proxy forwarding remains untrusted/cleared, so requests behind the single ingress conservatively share its IP bucket (20 registration attempts/hour and the existing login bounds). This small-instance protection is not distributed or a promise of large public capacity. A larger launch needs a separately reviewed trusted ingress/rate-limit design; do not turn on arbitrary forwarded-IP trust. Keep the original single API process until that change is approved and tested.

The production drill now registers a separate customer, checks cross-workspace denial, backs up/restores its private card alongside the legacy owner and verifies both credentials, revoked old sessions, isolation and restore audit. Archives include every account and workspace, not just `instanceKey: owner`. Earlier images must understand `auth.register`, `account.recovery` and `system.restore` before an image-only rollback; otherwise use matching images and a verified consistent pre-upgrade snapshot in an empty separate target. Existing primary URLs and card identity remain unchanged. No owner database or Internet service was deployed by these tests.
