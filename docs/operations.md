# Privacy, retention and offline backups

These are owner-operated procedures. No schedule, live database, deployment, DNS or external account is configured by the repository. Phase 10 provides the guarded restore CLI and disposable production drill (AT-22). See [release and recovery](release.md) for complete container commands and actual verification status in PROGRESS.md. No owner restore or deployment was performed.

## Data lifetime and privacy

| Data                          | Lifetime and owner controls                                                                                                                                                                                                                |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Owner sessions / CSRF         | Absolute and inactivity expiry enforced on each request; hashed tokens, expiry indexes, explicit logout/revoke/password recovery. Revoked records may remain until absolute TTL.                                                           |
| Access / consent grants       | At most 30 minutes, request-time expiry and policy epoch checks; policy/publication changes revoke grants. No raw passwords in grants.                                                                                                     |
| Visitor cookie / visit groups | Cookie at most 24 hours; groups 30 minutes. Daily first-seen estimates are not identified people. Browser deletion changes estimates.                                                                                                      |
| Raw analytics / aggregates    | Defaults 90 / 365 days. Stored expiry plus request-time filtering; explicit owner aggregate export and confirmed reset. New environment durations apply to newly written records, not historical expiries.                                 |
| Security audit                | 365 days; request-time filter hides expired rows even before Mongo's asynchronous TTL deletion. Only action, time and safe resource/owner scope IDs; no credential, contact body or raw address logging.                                   |
| CSV plans                     | Preview 15 minutes; committed retry results 24 hours. Request-time expiry and TTL. Plans may contain private contacts; keep the database private and backup encrypted.                                                                     |
| Cards / immutable versions    | Retained until a separately designed cleanup process; archive disables access and preserves identity/history. Removing content from a draft does not erase historical publications or backups. No permanent card/version purge is exposed. |
| Media                         | Referenced drafts, all immutable versions and saved QR logos protect assets. Unreferenced files enter recoverable trash; default seven days before explicit backup-acknowledged purge. Purging is retryable. Never manually sweep files.   |
| Backups                       | Operator-controlled separate retention. Suggested daily backups with 7 daily / 4 weekly / 3 monthly generations after storage/privacy review. Retention is a suggestion, not an installed job or automatic deletion.                       |

Before publishing personal information, review every visible block and the public preview. Unpublish/disable revokes future access but cannot recall downloaded VCFs, screenshots, provider events or offline backups. Exported CSV/VCF/ZIP files may contain contacts: store and share deliberately. `/privacy` describes the visitor-facing cookies and optional providers. Native metrics use no persistent raw IP/full UA/contact data. Optional trackers stay off until explicit owner configuration and visitor consent. Formal legal/privacy review for commercial use remains outside this personal release.

## Create an encrypted, consistent backup

Prerequisites: MongoDB Database Tools (`mongodump`), system `tar`, Node/npm and enough local scratch space for a database archive plus a full media copy plus encrypted output. Staging uses private temporary directories; it is not an encrypted scratch disk. Use an encrypted local volume and allow space for the entire backup. Protect the OS temporary directory and clean up owned staging after a crash; normal success/failure cleans it automatically.

1. Stop **all** API/web application writers, uploads, imports, cleanup and maintenance clients for this instance. Keep Mongo running. Block new requests and wait for in-flight writes to end. The command requires your explicit stopped-writer attestation; it cannot discover another administrator or service writing to Mongo. This offline consistency strategy covers database and media together. Do not use this procedure on an actively changing instance.
2. Store the original production environment, Mongo auth/TLS configuration and any recovery secrets separately in encrypted owner-controlled storage. The archive intentionally excludes `.env`, certificate private keys, source credentials and the backup key. Preserve the original primary origin: printed QR identity depends on it.
3. Create a separate private key file outside the repository/media/backups, using a password manager or this local random-key example. Keep a separate secure recovery copy; losing the key loses the archive.

```sh
umask 077
node -e 'process.stdout.write(require("node:crypto").randomBytes(48).toString("base64url"))' > /owner-controlled/path/instance.backup-key
chmod 600 /owner-controlled/path/instance.backup-key
```

4. From the repository root run the command below using a **new** output filename outside the media directory. Its root `.env` must name the intended database and correct `UPLOAD_DIR` and original `PUBLIC_BASE_URL`. Resolve a relative media path against the repository root. Never reuse test configuration for an owner backup or owner configuration for tests.

```sh
npm run backup:create -- --output /owner-controlled/backups/instance-YYYY-MM-DD.vcard-backup --key-file /owner-controlled/path/instance.backup-key --offline-confirmation APPLICATION_STOPPED
npm run backup:verify -- --file /owner-controlled/backups/instance-YYYY-MM-DD.vcard-backup --key-file /owner-controlled/path/instance.backup-key
```

`mongodump` credentials are supplied through a private temporary configuration file, not process arguments or logs. No shell executes submitted paths. The archive includes the named database (all collections, indexes and migration markers), generated optimized media variants and a versioned inventory with SHA-256 checksums, original primary origin and creation timestamp. Unknown names, symlinks or nonregular media fail safely for review; nothing is swept/deleted from the source. The database backup, media copy and tar archive are streamed into scrypt-derived AES-256-GCM encryption with random salt/IV and authenticated format metadata. Output is private, published atomically and cannot overwrite an existing archive.

Verification authenticates the complete encrypted archive before extraction into private staging. It validates bounded generated regular-file paths, manifest schema, exact inventory, media sizes and database/media SHA-256 checksums. Links, devices, duplicate/extra entries and traversal are rejected. Legacy bounded known macOS AppleDouble entries are discarded. Verification does not prove stopped writers or application behavior. Keep a known-good generation when investigating failures. New manifests include the source database name; older Phase 9 manifests remain verifiable.

5. Copy the encrypted archive off-server to owner-controlled storage; keep the key separately and restrict both. Verify the copied file using the same command. Restart application writers only after backup completes or fails safely; check readiness and your existing stable links. Do not schedule jobs without owner approval.

## Guarded recovery

Use the [complete restore runbook](release.md#restore-into-a-separate-empty-destination). Restore requires an authenticated backup, exact original primary origin, explicit private target URI file, new empty named database, empty real media directory and both stopped-writer/new-destination attestations. Legacy manifests additionally require `--source-database`. It never uses `--drop` or overwrites existing data. The incomplete marker blocks API readiness during partial restore. Failure leaves the new destination offline; use a fresh isolated destination after investigation rather than deleting the marker. Source archives remain unchanged.

Successful restore preserves immutable IDs, aliases, published and draft versions, retained analytics, access policies/counters and media; ephemeral sessions, CSRF, access/visit grants and import plans are revoked. Owner credential epochs advance and `system.restore` is audited. Log in again with the original owner password and verify media accounting, original QR, protected/public content and migrations before any cutover or cleanup. No owner database operation or automatic schedule is performed by these instructions.

Technical references: [MongoDB Database Tools configuration](https://www.mongodb.com/docs/database-tools/mongodump/) and [Node authenticated encryption](https://nodejs.org/api/crypto.html). The format is versioned; AES-GCM verification must complete before trusting plaintext. Keep application and backup-tool versions with your recovery records.

Public-account amendment: database/media backups cover all individual workspaces. Successful restore revokes all restored sessions/grants and emits `system.restore` in every active account history. The singleton legacy owner is not the only restored account. Local operator account recovery uses `account:reset-password` and affects only the targeted normalized email; no public reset endpoint or verification email is implemented. See release.md for current rollback compatibility and public-service limits.
