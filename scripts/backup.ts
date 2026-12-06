import { restoreBackup, namedDatabase } from './restore-lib.js';
import { parseArgs } from 'node:util';
import { spawn } from 'node:child_process';
import { lstat, readFile, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBackup, verifyBackup } from './backup-lib.js';
async function main() {
  const { values, positionals } = parseArgs({
    options: {
      'key-file': { type: 'string' },
      output: { type: 'string' },
      file: { type: 'string' },
      'offline-confirmation': { type: 'string' },
      'target-uri-file': { type: 'string' },
      'target-media': { type: 'string' },
      'expected-origin': { type: 'string' },
      'source-database': { type: 'string' },
      confirmation: { type: 'string' },
    },
    allowPositionals: true,
    strict: true,
  });
  if (
    positionals.length !== 1 ||
    !['create', 'verify', 'restore'].includes(positionals[0]!) ||
    !values['key-file']
  )
    throw new Error(
      'Use create --output <new-file> --key-file <private-file> --offline-confirmation APPLICATION_STOPPED, or verify --file <backup> --key-file <private-file>.',
    );
  const keyStat = await lstat(values['key-file']);
  if (
    !keyStat.isFile() ||
    keyStat.isSymbolicLink() ||
    keyStat.size > 1024 ||
    (keyStat.mode & 0o077) !== 0
  )
    throw new Error(
      'Backup key must be a private regular file (mode 600), not a symlink.',
    );
  const password = await readFile(values['key-file']);
  try {
    if (positionals[0] === 'restore') {
      if (
        !values.file ||
        !values['target-uri-file'] ||
        !values['target-media'] ||
        !values['expected-origin']
      )
        throw new Error('Missing explicit restore arguments.');
      console.log(
        JSON.stringify(
          await restoreBackup({
            file: values.file,
            password,
            targetUriFile: values['target-uri-file'],
            targetMedia: values['target-media'],
            expectedOrigin: values['expected-origin'],
            confirmation: values.confirmation ?? '',
            offlineConfirmation: values['offline-confirmation'] ?? '',
            ...(values['source-database']
              ? { sourceDatabase: values['source-database'] }
              : {}),
          }),
        ),
      );
      return;
    }
    if (positionals[0] === 'verify') {
      if (!values.file) throw new Error('Specify --file.');
      const result = await verifyBackup({ file: values.file, password });
      console.log(
        JSON.stringify({
          authenticated: result.authenticated,
          entries: result.entries,
        }),
      );
      return;
    }
    if (
      values['offline-confirmation'] !== 'APPLICATION_STOPPED' ||
      !values.output
    )
      throw new Error(
        'Stop all API/web writers and specify --offline-confirmation APPLICATION_STOPPED and --output.',
      );
    const uri = process.env.MONGODB_URI,
      media = process.env.UPLOAD_DIR,
      origin = process.env.PUBLIC_BASE_URL;
    if (
      !uri ||
      !media ||
      !origin ||
      !/^mongodb(?:\+srv)?:\/\/[^\s]+\/[A-Za-z0-9_-]+(?:\?|$)/.test(uri)
    )
      throw new Error(
        'Supply a named MONGODB_URI, UPLOAD_DIR and original PUBLIC_BASE_URL through the environment.',
      );
    const staging = await mkdtemp(join(tmpdir(), 'vcard-backup-dump-'));
    try {
      const config = join(staging, 'mongo-config.json'),
        dump = join(staging, 'database.archive.gz');
      // JSON is a YAML subset. Credentials stay in a mode-600 file, never argv/logs.
      await writeFile(config, JSON.stringify({ uri }), {
        flag: 'wx',
        mode: 0o600,
      });
      await new Promise<void>((resolve, reject) => {
        const child = spawn(
          'mongodump',
          ['--config', config, `--archive=${dump}`, '--gzip'],
          { stdio: 'ignore', timeout: 600000 },
        );
        child.once('error', () =>
          reject(
            new Error('mongodump unavailable. Install MongoDB Database Tools.'),
          ),
        );
        child.once('close', (code) =>
          code === 0
            ? resolve()
            : reject(
                new Error(
                  'Database backup failed. Verify the stopped application and backup account; no credentials are logged.',
                ),
              ),
        );
      });
      const result = await createBackup({
        dump,
        media,
        output: values.output,
        password,
        primaryOrigin: origin,
        databaseName: namedDatabase(uri),
      });
      console.log(
        JSON.stringify({
          created: true,
          files: result.files,
          format: result.format,
        }),
      );
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
  } finally {
    password.fill(0);
  }
}
main().catch(() => {
  console.error(
    'Backup operation failed. Check arguments, private key permissions, free space, stopped writers and Database Tools. Existing archives are never replaced. If restore was interrupted, keep its new destination offline and use a fresh destination.',
  );
  process.exitCode = 1;
});
