import { randomBytes, randomUUID } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFile, writeFile, unlink, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve, join } from 'node:path';
import { firefox } from 'playwright';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createMongoDatabase } from '../apps/api/src/database.js';
import { authModels, migrateAuth } from '../apps/api/src/auth/models.js';
import { bootstrapOwner } from '../apps/api/src/auth/admin.js';

if (process.env.NODE_ENV === 'production')
  throw new Error('E2E fixtures cannot run in production mode.');
const projects = ['chromium', 'firefox', 'webkit', 'unavailable'] as const;
const targets = projects.flatMap((project) =>
  (project === 'unavailable'
    ? ['unavailable']
    : [
        'baseline',
        'storefront',
        'cards',
        'content',
        'qr',
        'public',
        'analytics',
        'access',
        'management',
        'hardening',
        'owner',
      ]
  ).map((scenario) => ({ project, scenario })),
);
const selected = process.env.VCARD_E2E_SCENARIO;
const selectedProject = process.env.VCARD_E2E_PROJECT;
if (selectedProject && !projects.some((v) => v === selectedProject))
  throw new Error('Unknown fixture browser project.');
if (selected && !targets.some((v) => v.scenario === selected))
  throw new Error('Unknown E2E fixture scenario.');
const forwarded = process.argv.slice(2);
if (
  forwarded.some(
    (arg) => arg.startsWith('--project') || arg.startsWith('--output'),
  )
)
  throw new Error(
    'The fixture runner manages project and output isolation. Use --grep to filter scenarios.',
  );
const uploadDir = await mkdtemp(join(tmpdir(), 'vcard-e2e-media-'));
const mongo = await MongoMemoryReplSet.create({
  binary: { version: '8.0.17' },
  replSet: { count: 1 },
});
let active: ChildProcess | undefined;
let stopping = false;
function stop() {
  stopping = true;
  // Let Playwright close its separately spawned API/web servers before exit.
  active?.kill('SIGINT');
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
try {
  for (const { project, scenario } of targets.filter(
    (v) =>
      (!selected || v.scenario === selected) &&
      (!selectedProject || v.project === selectedProject),
  )) {
    if (stopping) break;
    const generatedUri = mongo.getUri(
      `vcard_e2e_${project}_${scenario}_${randomUUID().replaceAll('-', '')}`,
    );
    const uri =
      project === 'unavailable'
        ? 'mongodb://127.0.0.1:1/vcard_e2e_unavailable'
        : generatedUri;
    const email = `owner-${randomUUID()}@example.test`;
    const password = randomBytes(24).toString('base64url');
    if (project !== 'unavailable') {
      const database = createMongoDatabase(uri);
      try {
        await database.connection.asPromise();
        const models = authModels(database.connection);
        await migrateAuth(database.connection, models);
        await bootstrapOwner(
          models,
          {
            email,
            password,
            displayName: 'Test Owner',
            workspaceName: 'Test Workspace',
          },
          { APP_NAME: 'Digital cards', DEFAULT_TIMEZONE: 'Asia/Dhaka' },
        );
      } finally {
        await database.close();
      }
    }
    // macOS protects the installed Firefox application-data namespace. Select a
    // separate test namespace while retaining Playwright's temporary profile.
    let firefoxApp: string | undefined;
    if (project === 'firefox' && process.platform === 'darwin') {
      const resources = resolve(
        dirname(firefox.executablePath()),
        '../Resources',
      );
      firefoxApp = resolve(
        resources,
        'browser',
        `vcard-test-${randomUUID()}.ini`,
      );
      const ini = (
        await readFile(resolve(resources, 'application.ini'), 'utf8')
      ).replace('Name=Firefox', 'Name=Firefox\nProfile=VcardPlaywrightTest');
      await writeFile(firefoxApp, ini, { flag: 'wx', mode: 0o600 });
    }
    let code: number;
    try {
      active = spawn(
        process.execPath,
        [
          fileURLToPath(
            new URL('../node_modules/@playwright/test/cli.js', import.meta.url),
          ),
          'test',
          `tests/e2e/${scenario}.spec.ts`,
          '--pass-with-no-tests',
          `--project=${project}`,
          `--output=test-results/${project}/${scenario}`,
          ...forwarded,
        ],
        {
          stdio: 'inherit',
          env: {
            ...process.env,
            NODE_ENV: 'test',
            VCARD_E2E_CASE: scenario,
            VCARD_E2E_UPLOAD_DIR: uploadDir,
            VCARD_E2E_DB_URI: uri,
            VCARD_E2E_UNAVAILABLE: project === 'unavailable' ? '1' : '0',
            VCARD_E2E_EMAIL: email,
            VCARD_E2E_PASSWORD: password,
            ...(firefoxApp ? { XUL_APP_FILE: firefoxApp } : {}),
          },
        },
      );
      const child = active;
      code = await new Promise<number>((resolve, reject) => {
        child.once('error', reject);
        child.once('exit', (code) => resolve(code ?? 1));
      });
    } finally {
      if (firefoxApp) await unlink(firefoxApp);
    }
    active = undefined;
    if (code !== 0) process.exitCode = code;
  }
  if (stopping) process.exitCode = 130;
} finally {
  process.off('SIGINT', stop);
  process.off('SIGTERM', stop);
  await mongo.stop();
  await rm(uploadDir, { recursive: true, force: true });
}
