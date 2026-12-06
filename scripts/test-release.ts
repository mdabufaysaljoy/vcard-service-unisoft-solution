import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import {
  mkdtemp,
  mkdir,
  readFile,
  writeFile,
  copyFile,
  rm,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { createServer } from 'node:net';
import { get as httpsGet } from 'node:https';
import {
  chromium,
  type Browser,
  type APIRequestContext,
  type Page,
} from 'playwright';
import sharp from 'sharp';
import { cardSchema, policySchema, type Card } from '@vcard/contracts';
import { verifyPng } from '@vcard/qr-engine';
import { prepareRelease } from './release-config.js';

if (process.env.NODE_ENV === 'production')
  throw new Error('Release fixtures cannot use production mode/configuration.');
if (process.env.DOCKER_HOST && !process.env.DOCKER_HOST.startsWith('unix://'))
  throw new Error('Release fixtures require a local Unix Docker socket.');
const fixture = randomUUID().replaceAll('-', '').slice(0, 12),
  prefix = `vcard-release-test-${fixture}`;
const root = await mkdtemp(join(tmpdir(), prefix + '-'));
const output = resolve('test-results/release');
await mkdir(output, { recursive: true });
const report: { step: string; passed: boolean; details?: object }[] = [];
let browser: Browser | undefined,
  active: ChildProcess | undefined,
  interrupted = false;
const stop = () => {
  interrupted = true;
  active?.kill('SIGINT');
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
const environment: NodeJS.ProcessEnv = { ...process.env };
for (const name of Object.keys(environment))
  if (
    /^(?:RELEASE_|MONGO|PUBLIC_BASE_URL|INTERNAL_API_URL|HTTPS_PORT|HTTP_PORT|COMPOSE_)/.test(
      name,
    )
  )
    delete environment[name];
async function command(
  program: string,
  args: string[],
  input?: string | Buffer,
  cleanup = false,
) {
  if (interrupted && !cleanup) throw new Error('Fixture interrupted.');
  const child = spawn(program, args, {
    env: environment,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  active = child;
  let stdout = '',
    stderr = '',
    bytes = 0;
  const collect = (part: Buffer, kind: 'out' | 'err') => {
    bytes += part.length;
    if (bytes > 32 * 1024 * 1024) {
      child.kill('SIGINT');
      return;
    }
    if (kind === 'out') stdout += part.toString();
    else stderr += part.toString();
  };
  child.stdout.on('data', (b: Buffer) => collect(b, 'out'));
  child.stderr.on('data', (b: Buffer) => collect(b, 'err'));
  child.stdin.on('error', () => undefined);
  child.stdin.end(input);
  const timer = setTimeout(() => child.kill('SIGINT'), 900000);
  timer.unref();
  const code = await new Promise<number | null>((ok, fail) => {
    child.once('error', fail);
    child.once('close', ok);
  });
  clearTimeout(timer);
  active = undefined;
  if (code !== 0) {
    await writeFile(join(output, 'last-command-failure.log'), stderr + stdout);
    throw new Error(
      `${program} failed (${code}); sanitized fixture command output is in test-results/release/last-command-failure.log.`,
    );
  }
  return stdout;
}
async function port() {
  const s = createServer();
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const a = s.address();
  assert(a && typeof a === 'object');
  await new Promise<void>((r, j) => s.close((e) => (e ? j(e) : r())));
  return a.port;
}
async function step(name: string, work: () => Promise<object | void>) {
  const details = await work();
  report.push({ step: name, passed: true, ...(details ? { details } : {}) });
  console.log(`${name}: passed`);
  await writeFile(
    join(output, 'evidence.json'),
    JSON.stringify({ deployed: false, fixture: true, report }, null, 2),
  );
}
const composeFile = resolve('compose.production.yml'),
  sourceConfig = join(root, 'source'),
  targetConfig = join(root, 'target');
const sourceProject = prefix + '-source',
  targetProject = prefix + '-target';
const images = {
  api: `vcard-release-test-api:${fixture}`,
  web: `vcard-release-test-web:${fixture}`,
  tools: `vcard-release-test-tools:${fixture}`,
};
async function compose(
  config: string,
  project: string,
  args: string[],
  input?: string | Buffer,
  cleanup = false,
) {
  assert(project === sourceProject || project === targetProject);
  return command(
    'docker',
    [
      'compose',
      '--env-file',
      join(config, 'release.env'),
      '--project-name',
      project,
      '-f',
      composeFile,
      ...args,
    ],
    input,
    cleanup,
  );
}
async function tools(
  config: string,
  project: string,
  args: string[],
  input?: string | Buffer,
) {
  return compose(
    config,
    project,
    ['run', '--rm', '--no-deps', '-T', 'tools', ...args],
    input,
  );
}
async function poll(
  check: () => Promise<boolean>,
  label: string,
  timeout = 120000,
) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (interrupted) throw new Error('Fixture interrupted.');
    try {
      if (await check()) return;
    } catch {
      /* Retry transient fixture availability within the bounded wait. */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(label + ' did not recover within the bounded fixture wait.');
}
const httpsPort = await port(),
  httpPort = await port(),
  origin = `https://localhost:${httpsPort}`;
const email = `release-${fixture}@example.test`,
  password = randomBytes(32).toString('base64url'),
  cardPassword = randomBytes(24).toString('base64url'),
  customerEmail = `customer-${fixture}@example.test`,
  customerPassword = randomBytes(32).toString('base64url');
let customer: APIRequestContext, customerCard: string;
let owner: APIRequestContext,
  visitor: APIRequestContext,
  page: Page,
  publicPage: Page,
  card: Card,
  locked: Card,
  imageHash: string,
  png: Buffer,
  stable: string;
async function mutate(
  path: string,
  data: object,
  method: 'post' | 'patch' = 'post',
  client: APIRequestContext = owner,
) {
  const csrf = await (
    await client.get('/api/v1/auth/csrf', {
      headers: { 'X-Requested-With': 'vcard' },
    })
  ).json();
  const r = await client[method](`/api/v1${path}`, {
    headers: { Origin: origin, 'X-CSRF-Token': csrf.token },
    data,
  });
  assert(r.ok(), `Mutation ${path} failed with ${r.status()}.`);
  return r;
}
async function login() {
  await page.goto(origin + '/login');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL(origin + '/dashboard');
  await page
    .getByRole('heading', { name: 'Welcome, Release Owner', exact: true })
    .waitFor();
}
async function permitLocked() {
  const path = `/api/v1/public/cards/${locked.publicId}`;
  for (const [action, data] of [
    ['session', {}],
    ['unlock', { password: cardPassword }],
    ['activate', { path: `/q/${locked.publicId}` }],
  ] as const) {
    const r = await visitor.post(path + '/' + action, {
      headers: { Origin: origin },
      data,
    });
    assert.equal(r.status(), 200);
  }
}
async function publicChecks(expectGrant = false) {
  assert.equal(
    (await visitor.get(`/api/v1/public/cards/${card.publicId}`)).status(),
    200,
  );
  const body = await (
    await visitor.get(`/api/v1/public/cards/${card.publicId}`)
  ).json();
  assert.equal(body.content.profile.displayName, 'Release contact ঢাকা');
  assert(!JSON.stringify(body).includes('UNPUBLISHED_RELEASE_DRAFT'));
  assert.equal((await visitor.get('/v/release-contact')).status(), 200);
  const file = await visitor.get(`/q/${card.publicId}/contact.vcf`);
  assert.equal(file.status(), 200);
  assert((await file.text()).includes('Release contact ঢাকা'));
  const asset = card.draft.professional.media.avatar!;
  const bytes = await (
    await visitor.get(`/api/v1/public/cards/${card.publicId}/assets/${asset}`)
  ).body();
  assert.equal(createHash('sha256').update(bytes).digest('hex'), imageHash);
  const blocked = await visitor.get(`/api/v1/public/cards/${locked.publicId}`);
  assert.equal(blocked.status(), expectGrant ? 200 : 401);
}
try {
  const hostUid =
    process.platform === 'linux' && typeof process.getuid === 'function'
      ? process.getuid()
      : 1000;
  const hostGid =
    process.platform === 'linux' && typeof process.getgid === 'function'
      ? process.getgid()
      : 1000;
  assert(hostUid > 0, 'Release fixture host UID must be non-root.');
  await step('local-only Docker and configuration', async () => {
    const endpoint = (
      await command('docker', [
        'context',
        'inspect',
        '--format',
        '{{.Endpoints.docker.Host}}',
      ])
    ).trim();
    assert(
      endpoint.startsWith('unix://'),
      'Remote Docker contexts are not permitted.',
    );
    for (const [directory, project, database] of [
      [sourceConfig, sourceProject, 'vcard'],
      [targetConfig, targetProject, 'vcard_restored'],
    ] as const) {
      await prepareRelease({ directory, origin, project, httpPort, database });
      await writeFile(
        join(directory, 'release.env'),
        (await readFile(join(directory, 'release.env'), 'utf8')) +
          `RELEASE_API_IMAGE=${images.api}\nRELEASE_WEB_IMAGE=${images.web}\nRELEASE_TOOLS_IMAGE=${images.tools}\nRELEASE_UID=${hostUid}\nRELEASE_GID=${hostGid}\n`,
        { mode: 0o600 },
      );
    }
    await command('openssl', [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      join(sourceConfig, 'tls/privkey.pem'),
      '-out',
      join(sourceConfig, 'tls/fullchain.pem'),
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=DNS:localhost,IP:127.0.0.1',
    ]);
    for (const file of [
      'tls/fullchain.pem',
      'tls/privkey.pem',
      'secrets/backup_key',
    ])
      await copyFile(join(sourceConfig, file), join(targetConfig, file));
    await compose(sourceConfig, sourceProject, ['config', '--quiet']);
    return { loopbackOnly: true, origin, configurationSecretsNotPrinted: true };
  });
  await step('production images build', async () => {
    const build = await compose(sourceConfig, sourceProject, [
      'build',
      'api',
      'web',
      'tools',
    ]);
    await writeFile(join(output, 'build.log'), build);
  });
  await step('clean production stack startup', async () => {
    await compose(sourceConfig, sourceProject, [
      'up',
      '-d',
      '--wait',
      '--wait-timeout',
      '180',
    ]);
    browser = await chromium.launch();
    const own = await browser.newContext({
        baseURL: origin,
        ignoreHTTPSErrors: true,
      }),
      anonymous = await browser.newContext({
        baseURL: origin,
        ignoreHTTPSErrors: true,
        userAgent: 'Mozilla/5.0 Chrome/140.0.0.0 Safari/537.36',
      });
    page = await own.newPage();
    publicPage = await anonymous.newPage();
    owner = own.request;
    visitor = anonymous.request;
    assert.equal((await visitor.get(origin + '/api/v1/ready')).status(), 200);
    // Context requests use explicit origins; all subsequent relative paths use the same URL.
    owner = own.request;
    visitor = anonymous.request;
  });
  // APIRequestContext from a BrowserContext has no baseURL unless specified at construction.
  await step(
    'non-root processes, isolated ports and secret-free web',
    async () => {
      for (const [service, uid] of [
        ['api', String(hostUid)],
        ['web', '1000'],
        ['proxy', '101'],
        ['mongo', '999'],
      ] as const) {
        const id = (
          await compose(sourceConfig, sourceProject, ['ps', '-q', service])
        ).trim();
        assert(id);
        const status = await command('docker', [
          'exec',
          id,
          'cat',
          '/proc/1/status',
        ]);
        assert(
          new RegExp(`Uid:\\s+${uid}\\s`).test(status),
          `${service} must run non-root.`,
        );
        if (service !== 'proxy') {
          const ports = JSON.parse(
            await command('docker', [
              'inspect',
              '--format',
              '{{json .NetworkSettings.Ports}}',
              id,
            ]),
          );
          assert(
            Object.values(ports ?? {}).every((p) => p === null),
            'Internal service port published.',
          );
        }
        if (service === 'web') {
          const env = JSON.parse(
            await command('docker', [
              'inspect',
              '--format',
              '{{json .Config.Env}}',
              id,
            ]),
          ) as string[];
          assert(!env.some((v) => v.startsWith('MONGODB_URI')));
        }
      }
      const id = (
        await compose(sourceConfig, sourceProject, ['ps', '-q', 'proxy'])
      ).trim();
      const bindings = JSON.parse(
        await command('docker', [
          'inspect',
          '--format',
          '{{json .HostConfig.PortBindings}}',
          id,
        ]),
      ) as Record<string, { HostIp: string }[]>;
      assert(
        Object.values(bindings)
          .flat()
          .every((v) => v.HostIp === '127.0.0.1'),
      );
      await command('docker', [
        'run',
        '--rm',
        '--entrypoint',
        'sh',
        images.api,
        '-ec',
        'test ! -e /app/.env; test ! -e /app/scripts/test-management-api.ts',
      ]);
    },
  );
  await step(
    'TLS, headers, host rejection and anonymous protection',
    async () => {
      const certificate = await readFile(
        join(sourceConfig, 'tls/fullchain.pem'),
      );
      await new Promise<void>((ok, fail) => {
        httpsGet(
          origin + '/login',
          { ca: certificate, rejectUnauthorized: true },
          (r) => {
            r.resume();
            assert.equal(r.statusCode, 200);
            ok();
          },
        ).on('error', fail);
      });
      const loginResponse = await visitor.get(origin + '/login');
      assert(loginResponse.headers()['strict-transport-security']);
      const csp = loginResponse.headers()['content-security-policy'];
      assert(csp && !csp.includes('unsafe-eval'));
      const redirect = await visitor.get(
        `http://localhost:${httpPort}/q/example`,
        { maxRedirects: 0 },
      );
      assert.equal(redirect.status(), 308);
      assert.equal(redirect.headers().location, origin + '/q/example');
      assert(!redirect.headers()['strict-transport-security']);
      assert.equal((await visitor.get(origin + '/api/v1/cards')).status(), 401);
      const badHostStatus = await new Promise<number | undefined>(
        (ok, fail) => {
          httpsGet(
            origin + '/api/v1/cards',
            {
              ca: certificate,
              servername: 'localhost',
              headers: { Host: 'attacker.example' },
            },
            (r) => {
              r.resume();
              ok(r.statusCode);
            },
          ).on('error', fail);
        },
      );
      assert.equal(badHostStatus, 421);
    },
  );
  await step('owner bootstrap, browser login and publication', async () => {
    const args = [
      'scripts/owner.ts',
      'bootstrap',
      '--email',
      email,
      '--display-name',
      'Release Owner',
      '--workspace-name',
      'Release fixture',
      '--password-stdin',
    ];
    const first = await tools(
      sourceConfig,
      sourceProject,
      args,
      password + '\n',
    );
    assert(first.includes('Owner and private workspace created.'));
    assert(!first.includes(password));
    const repeat = await tools(
      sourceConfig,
      sourceProject,
      args,
      password + '\n',
    );
    assert(repeat.includes('Owner already exists'));
    await login();
    await page.goto(origin + '/dashboard/cards/new');
    await page.getByLabel('Internal card name').fill('Release fixture');
    await page
      .getByRole('button', { name: 'Create card', exact: true })
      .click();
    await page.waitForURL(/\/edit$/);
    const id = new URL(page.url()).pathname.split('/')[3]!;
    await page
      .getByLabel('Display name', { exact: true })
      .fill('Release contact ঢাকা');
    await poll(
      async () =>
        cardSchema.parse(
          await (await owner.get(origin + `/api/v1/cards/${id}`)).json(),
        ).draft.profile.displayName === 'Release contact ঢাকা',
      'draft save',
    );
    card = cardSchema.parse(
      await (await owner.get(origin + `/api/v1/cards/${id}`)).json(),
    );
    const csrf = await (
      await owner.get(origin + '/api/v1/auth/csrf', {
        headers: { 'X-Requested-With': 'vcard' },
      })
    ).json();
    const image = await sharp({
      create: { width: 80, height: 80, channels: 3, background: '#2858ca' },
    })
      .png()
      .toBuffer();
    const upload = await owner.post(origin + '/api/v1/assets?purpose=profile', {
      headers: {
        Origin: origin,
        'X-CSRF-Token': csrf.token,
        'Content-Type': 'image/png',
      },
      data: image,
    });
    assert.equal(upload.status(), 201);
    const asset = (await upload.json()).id as string;
    card.draft.professional.media.avatar = asset;
    card.draft.summary = 'Published release summary';
    card = cardSchema.parse(
      await (
        await mutate(
          `/cards/${id}/draft`,
          {
            expectedRevision: card.revision,
            label: card.label,
            draft: card.draft,
          },
          'patch',
        )
      ).json(),
    );
    card = cardSchema.parse(
      await (
        await mutate(
          `/cards/${id}/slug`,
          { expectedRevision: card.revision, slug: 'release-contact' },
          'patch',
        )
      ).json(),
    );
    card = cardSchema.parse(
      await (
        await mutate(`/cards/${id}/publish`, {
          expectedRevision: card.revision,
        })
      ).json(),
    );
    stable = card.stableUrl;
    const publicBytes = await (
      await visitor.get(
        origin + `/api/v1/public/cards/${card.publicId}/assets/${asset}`,
      )
    ).body();
    imageHash = createHash('sha256').update(publicBytes).digest('hex');
    png = await (
      await mutate(`/cards/${id}/qr/export`, {
        source: 'published',
        expectedRevision: card.revision,
        format: 'png',
        pixels: 512,
      })
    ).body();
    assert((await verifyPng(png, stable, false)).passed);
    locked = cardSchema.parse(
      await (
        await mutate('/cards', { label: 'Protected release fixture' })
      ).json(),
    );
    locked.draft = structuredClone(card.draft);
    locked.draft.profile.displayName = 'Private release canary';
    locked = cardSchema.parse(
      await (
        await mutate(
          `/cards/${locked.id}/draft`,
          {
            expectedRevision: locked.revision,
            label: locked.label,
            draft: locked.draft,
          },
          'patch',
        )
      ).json(),
    );
    locked = cardSchema.parse(
      await (
        await mutate(`/cards/${locked.id}/publish`, {
          expectedRevision: locked.revision,
        })
      ).json(),
    );
    const policy = policySchema.parse(
      await (
        await owner.get(origin + `/api/v1/cards/${locked.id}/policy`)
      ).json(),
    );
    await mutate(
      `/cards/${locked.id}/policy`,
      {
        expectedRevision: policy.revision,
        enabled: true,
        timezone: policy.timezone,
        startsLocal: null,
        endsLocal: null,
        scanLimit: null,
        confirmLimitChange: false,
        passwordAction: 'set',
        password: cardPassword,
        tracking: policy.tracking,
      },
      'patch',
    );
    card.draft.summary = 'UNPUBLISHED_RELEASE_DRAFT';
    card = cardSchema.parse(
      await (
        await mutate(
          `/cards/${card.id}/draft`,
          {
            expectedRevision: card.revision,
            label: card.label,
            draft: card.draft,
          },
          'patch',
        )
      ).json(),
    );
    await publicPage.goto(stable);
    await publicPage
      .getByRole('heading', { name: 'Release contact ঢাকা', exact: true })
      .waitFor();
    await publicChecks();
    await permitLocked();
    return {
      published: true,
      realImage: true,
      independentlyDecodedQr: true,
      draftLiveSeparation: true,
    };
  });
  await step('public customer signup and separate workspace', async () => {
    const context = await browser!.newContext({
      baseURL: origin,
      ignoreHTTPSErrors: true,
    });
    customer = context.request;
    const registered = await mutate(
      '/auth/register',
      {
        email: customerEmail,
        password: customerPassword,
        displayName: 'Release customer',
        workspaceName: 'Customer workspace',
      },
      'post',
      customer,
    );
    assert.equal(registered.status(), 201);
    const account = await registered.json();
    const operator = await (await owner.get('/api/v1/auth/me')).json();
    assert.notEqual(account.workspace.id, operator.workspace.id);
    const created = cardSchema.parse(
      await (
        await mutate(
          '/cards',
          { label: 'Customer-only draft' },
          'post',
          customer,
        )
      ).json(),
    );
    customerCard = created.id;
    assert.equal(
      (await owner.get('/api/v1/cards/' + customerCard)).status(),
      404,
    );
    assert.equal(
      (await customer.get('/api/v1/cards/' + card.id)).status(),
      404,
    );
    return { separateAccount: true, scopedResources: true };
  });
  await step('restart persistence', async () => {
    await compose(sourceConfig, sourceProject, ['restart', 'api', 'web']);
    await poll(
      async () => (await owner.get(origin + '/api/v1/ready')).status() === 200,
      'restart readiness',
    );
    await poll(
      async () => (await owner.get(origin + '/login')).status() === 200,
      'web restart',
    );
    assert.equal((await owner.get(origin + '/api/v1/auth/me')).status(), 200);
    assert.equal(
      cardSchema.parse(
        await (await owner.get(origin + `/api/v1/cards/${card.id}`)).json(),
      ).draft.summary,
      'UNPUBLISHED_RELEASE_DRAFT',
    );
    await publicChecks(true);
    assert((await verifyPng(png, stable, false)).passed);
  });
  await step('database loss and recovery', async () => {
    await compose(sourceConfig, sourceProject, ['stop', 'mongo']);
    await poll(
      async () =>
        (await visitor.get(origin + '/api/v1/ready')).status() === 503,
      'unready during database loss',
    );
    assert.equal((await visitor.get(origin + '/api/v1/health')).status(), 200);
    assert.equal(
      (
        await visitor.get(origin + `/api/v1/public/cards/${card.publicId}`)
      ).status(),
      503,
    );
    await compose(sourceConfig, sourceProject, ['start', 'mongo']);
    await poll(
      async () =>
        (await visitor.get(origin + '/api/v1/ready')).status() === 200,
      'database recovery',
    );
    assert.equal((await owner.get(origin + '/api/v1/auth/me')).status(), 200);
    await publicChecks(true);
  });
  await step('offline encrypted backup and source preservation', async () => {
    await compose(sourceConfig, sourceProject, ['stop', 'proxy', 'web', 'api']);
    const result = await tools(sourceConfig, sourceProject, [
      'scripts/backup.ts',
      'create',
      '--output',
      '/backups/release.vcard-backup',
      '--key-file',
      '/run/secrets/backup_key',
      '--offline-confirmation',
      'APPLICATION_STOPPED',
    ]);
    assert(JSON.parse(result).created);
    const verified = await tools(sourceConfig, sourceProject, [
      'scripts/backup.ts',
      'verify',
      '--file',
      '/backups/release.vcard-backup',
      '--key-file',
      '/run/secrets/backup_key',
    ]);
    assert(JSON.parse(verified).authenticated);
    const bytes = await compose(sourceConfig, sourceProject, [
      'run',
      '--rm',
      '--no-deps',
      '-T',
      '--entrypoint',
      'node',
      'tools',
      '-e',
      'process.stdout.write(require("fs").readFileSync("/backups/release.vcard-backup").toString("base64"))',
    ]);
    await writeFile(
      join(root, 'release.vcard-backup'),
      Buffer.from(bytes.trim(), 'base64'),
      { mode: 0o600 },
    );
    await compose(sourceConfig, sourceProject, ['stop', 'mongo']);
  });
  await step(
    'restore into a separate empty project/database/media volume',
    async () => {
      await compose(targetConfig, targetProject, ['up', '-d', 'mongo-init']);
      await compose(targetConfig, targetProject, ['wait', 'mongo-init']);
      await compose(
        targetConfig,
        targetProject,
        [
          'run',
          '--rm',
          '--no-deps',
          '-T',
          '--entrypoint',
          'node',
          'tools',
          '-e',
          'require("fs").writeFileSync("/backups/release.vcard-backup",require("fs").readFileSync(0),{flag:"wx",mode:0o600})',
        ],
        await readFile(join(root, 'release.vcard-backup')),
      );
      const result = await tools(targetConfig, targetProject, [
        'scripts/backup.ts',
        'restore',
        '--file',
        '/backups/release.vcard-backup',
        '--key-file',
        '/run/secrets/backup_key',
        '--target-uri-file',
        '/run/secrets/mongo_app_uri',
        '--target-media',
        '/var/lib/vcard/media',
        '--expected-origin',
        origin,
        '--offline-confirmation',
        'APPLICATION_STOPPED',
        '--confirmation',
        'RESTORE_NEW_EMPTY_DESTINATION',
      ]);
      assert(JSON.parse(result).restored);
      await compose(targetConfig, targetProject, [
        'up',
        '-d',
        '--wait',
        '--wait-timeout',
        '180',
      ]);
      return {
        separateProject: true,
        namespaceRename: true,
        destructiveDropUsed: false,
      };
    },
  );
  await step(
    'restored login, identity, publication, policy, media and original QR',
    async () => {
      assert.equal((await owner.get(origin + '/api/v1/auth/me')).status(), 401);
      await publicChecks();
      assert.equal(
        (
          await visitor.get(
            origin +
              `/api/v1/public/cards/${locked.publicId}/assets/${card.draft.professional.media.avatar}`,
          )
        ).status(),
        401,
      );
      await login();
      const saved = cardSchema.parse(
        await (await owner.get(origin + `/api/v1/cards/${card.id}`)).json(),
      );
      assert.equal(saved.publicId, card.publicId);
      assert.equal(saved.stableUrl, stable);
      assert.equal(saved.draft.summary, 'UNPUBLISHED_RELEASE_DRAFT');
      const after = await (
        await mutate(`/cards/${card.id}/qr/export`, {
          source: 'published',
          expectedRevision: saved.revision,
          format: 'png',
          pixels: 512,
        })
      ).body();
      assert((await verifyPng(after, stable, false)).passed);
      assert(after.equals(png));
      await publicPage.goto(stable);
      await publicPage
        .getByRole('heading', { name: 'Release contact ঢাকা', exact: true })
        .waitFor();
      const audit = await (
        await owner.get(origin + '/api/v1/audit-events')
      ).json();
      assert(
        audit.items.some(
          (e: { action: string }) => e.action === 'system.restore',
        ),
      );
      assert.equal((await customer.get('/api/v1/auth/me')).status(), 401);
      await mutate(
        '/auth/login',
        { email: customerEmail, password: customerPassword },
        'post',
        customer,
      );
      assert.equal(
        (await customer.get('/api/v1/cards/' + customerCard)).status(),
        200,
      );
      assert.equal(
        (await owner.get('/api/v1/cards/' + customerCard)).status(),
        404,
      );
      assert.equal(
        (await customer.get('/api/v1/cards/' + card.id)).status(),
        404,
      );
      const customerAudit = await (
        await customer.get('/api/v1/audit-events')
      ).json();
      assert(
        customerAudit.items.some(
          (e: { action: string }) => e.action === 'system.restore',
        ),
      );
      return {
        oldSessionsAndGrantsDenied: true,
        sameCredentialsWork: true,
        stableIdPreserved: true,
        qrBytesEqual: true,
        mediaChecksumEqual: true,
        registeredAccountRestoredAndIsolated: true,
      };
    },
  );
  await step('restore refuses a nonempty destination', async () => {
    await compose(targetConfig, targetProject, ['stop', 'proxy', 'web', 'api']);
    let refused = false;
    try {
      await tools(targetConfig, targetProject, [
        'scripts/backup.ts',
        'restore',
        '--file',
        '/backups/release.vcard-backup',
        '--key-file',
        '/run/secrets/backup_key',
        '--target-uri-file',
        '/run/secrets/mongo_app_uri',
        '--target-media',
        '/var/lib/vcard/media',
        '--expected-origin',
        origin,
        '--offline-confirmation',
        'APPLICATION_STOPPED',
        '--confirmation',
        'RESTORE_NEW_EMPTY_DESTINATION',
      ]);
    } catch {
      refused = true;
    }
    assert(refused);
    await compose(targetConfig, targetProject, [
      'up',
      '-d',
      '--wait',
      '--wait-timeout',
      '180',
    ]);
    await publicChecks();
  });
  console.log('Local production release drill passed. Nothing was deployed.');
} catch (error) {
  console.error(
    error instanceof Error ? error.message : 'Release fixture failed.',
  );
  for (const [config, project] of [
    [sourceConfig, sourceProject],
    [targetConfig, targetProject],
  ]) {
    try {
      await writeFile(
        join(output, project + '-services.log'),
        await compose(
          config!,
          project!,
          ['logs', '--no-color', '--tail', '60'],
          undefined,
          true,
        ),
      );
    } catch {
      /* No started fixture. */
    }
  }
  report.push({
    step: error instanceof Error ? error.message : 'Release fixture failed.',
    passed: false,
  });
  process.exitCode = 1;
} finally {
  await browser?.close();
  for (const [config, project] of [
    [targetConfig, targetProject],
    [sourceConfig, sourceProject],
  ]) {
    try {
      await compose(
        config!,
        project!,
        ['--profile', 'ops', 'down', '--volumes', '--remove-orphans'],
        undefined,
        true,
      );
    } catch {
      report.push({
        step: 'Owned fixture cleanup requires review: ' + project,
        passed: false,
      });
      process.exitCode = 1;
    }
  }
  for (const image of Object.values(images)) {
    try {
      await command('docker', ['image', 'rm', image], undefined, true);
    } catch {
      /* Build may not have produced this fixture tag. */
    }
  }
  process.off('SIGINT', stop);
  process.off('SIGTERM', stop);
  await rm(root, { recursive: true, force: true });
  await writeFile(
    join(output, 'evidence.json'),
    JSON.stringify(
      { deployed: false, fixture: true, report, passed: !process.exitCode },
      null,
      2,
    ),
  );
}
