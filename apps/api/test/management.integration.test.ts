import { z } from 'zod';
import type { Response as SuperResponse } from 'superagent';
import { beforeAll, afterAll, beforeEach, it, expect, describe } from 'vitest';
import { performance } from 'node:perf_hooks';
import { mkdir } from 'node:fs/promises';
import { cardSchema } from '@vcard/contracts';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import request from 'supertest';
import sharp from 'sharp';
import { unzipSync } from 'fflate';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { pino } from 'pino';
import {
  parseEnvironment,
  cardQuerySchema,
  type Card,
  type Environment,
  type ImportInput,
} from '@vcard/contracts';
import { createMongoDatabase } from '../src/database.js';
import { createCardsModule } from '../src/cards/router.js';
import { createAuthModule } from '../src/auth/router.js';
import { authModels } from '../src/auth/models.js';
import { bootstrapOwner } from '../src/auth/admin.js';
import { createApp } from '../src/app.js';
import { migrateManagement } from '../src/management/models.js';
import { migrateDomains } from '../src/domains/service.js';
let mongo: MongoMemoryReplSet,
  dir: string,
  env: Environment,
  database: ReturnType<typeof createMongoDatabase>,
  cards: ReturnType<typeof createCardsModule>,
  app: ReturnType<typeof createApp>,
  agent: ReturnType<typeof request.agent>,
  card: Card;
let scope: { userId: string; workspaceId: string },
  clock: Date,
  wrongTxt: boolean,
  badHttps: boolean,
  addresses: string[],
  httpsCalls: string[];
const host = { Host: '127.0.0.1:4000' },
  email = 'management-fixture@example.test',
  password = 'disposable organization fixture password';
async function change(
  path: string,
  body: object,
  method: 'post' | 'patch' | 'delete' = 'post',
  binary = false,
) {
  const csrf = await agent
    .get('/api/v1/auth/csrf')
    .set(host)
    .set('X-Requested-With', 'vcard');
  const operation = agent[method](`/api/v1${path}`)
    .set(host)
    .set('Origin', env.PUBLIC_BASE_URL)
    .set('X-CSRF-Token', csrf.body.token)
    .send(body);
  if (binary)
    operation
      .buffer(true)
      .parse(
        (
          response: SuperResponse,
          done: (error: Error | null, body: unknown) => void,
        ) => {
          const chunks: Buffer[] = [];
          response.on('data', (part: Buffer) => chunks.push(part));
          response.on('end', () => done(null, Buffer.concat(chunks)));
          response.on('error', (error: Error) => done(error, Buffer.alloc(0)));
        },
      );
  return operation;
}
const manager = () => cards.management.service;
const page = { page: 1, pageSize: 20, q: '' };
async function image() {
  const bytes = await sharp({
    create: { width: 80, height: 80, channels: 3, background: '#3288cd' },
  })
    .png()
    .toBuffer();
  return cards.media.upload(scope, bytes, 'image/png', 'gallery');
}
async function preview(csv: string, extra: Partial<ImportInput> = {}) {
  return manager().previewImport(scope, {
    csv,
    mapping: { label: 'label', displayName: 'displayName', email: 'email' },
    duplicates: 'skip',
    ...extra,
  });
}
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'vcard-management-media-'));
  mongo = await MongoMemoryReplSet.create({
    binary: { version: '8.0.17' },
    replSet: { count: 1 },
  });
  env = parseEnvironment({
    NODE_ENV: 'test',
    MONGODB_URI: mongo.getUri('vcard_management_disposable'),
    PUBLIC_BASE_URL: 'http://localhost:3000',
    INTERNAL_API_URL: 'http://127.0.0.1:4000',
    UPLOAD_DIR: dir,
    DOMAIN_ROUTING_ADDRESSES: '8.8.8.8',
  });
  database = createMongoDatabase(env.MONGODB_URI);
  await database.connection.asPromise();
  const models = authModels(database.connection);
  await models.User.createIndexes();
  await models.Audit.createIndexes();
  await bootstrapOwner(
    models,
    { email, password, displayName: 'Fixture', workspaceName: 'Fixture' },
    env,
  );
  const user = (await models.User.findOne({ instanceKey: 'owner' }).lean())!;
  scope = { userId: user._id, workspaceId: user.workspace.id };
});
afterAll(async () => {
  await database?.close();
  await mongo?.stop();
  await rm(dir, { recursive: true, force: true });
});
beforeEach(async () => {
  clock = new Date();
  wrongTxt = false;
  badHttps = false;
  addresses = ['8.8.8.8'];
  httpsCalls = [];
  cards = createCardsModule(database.connection, env, {
    now: () => clock,
    domainProbe: {
      txt: async (h) => [
        wrongTxt
          ? 'wrong'
          : (await cards.management.domains.records.findOne({ host: h }))!
              .challenge,
      ],
      addresses: async () => addresses,
      https: async (h, ip) => {
        httpsCalls.push(ip);
        return badHttps
          ? 'wrong'
          : (await cards.management.domains.records.findOne({ host: h }))!
              .challenge;
      },
    },
  });
  await expect.poll(cards.isReady, { timeout: 10000 }).toBe(true);
  for (const name of [
    'cards',
    'card_versions',
    'card_aliases',
    'folders',
    'style_presets',
    'import_plans',
    'domains',
    'assets',
    'media_usage',
  ])
    await database.connection.collection(name).deleteMany({});
  const auth = createAuthModule(
    database.connection,
    env,
    undefined,
    cards.privateRouter,
  );
  await expect.poll(auth.isReady, { timeout: 10000 }).toBe(true);
  app = createApp(database, pino({ level: 'silent' }), auth, cards);
  agent = request.agent(app);
  expect((await change('/auth/login', { email, password })).status).toBe(200);
  card = await cards.service.create(scope, 'Base card');
  card.draft.profile.displayName = 'Original identity';
  card = await cards.service.save(
    scope,
    card.id,
    card.revision,
    card.label,
    card.draft,
  );
});
describe('Phase 8 durable scoped organization', () => {
  it('creates, renames, filters, moves and removes folders without losing cards/publications', async () => {
    const f = await manager().createFolder(scope, 'Team'),
      other = await manager().createFolder(scope, 'Other');
    expect((await change('/folders', { name: 'TEAM' })).status).toBe(409);
    await manager().move(scope, card.id, card.revision, f.id);
    card = await cards.service.get(scope, card.id);
    card = await cards.service.lifecycle(
      scope,
      card.id,
      card.revision,
      'publish',
    );
    const url = card.stableUrl;
    expect(
      (
        await cards.service.list(
          scope,
          cardQuerySchema.parse({ folderId: f.id }),
        )
      ).items,
    ).toHaveLength(1);
    const renamed = await manager().editFolder(
      scope,
      f.id,
      'Renamed',
      f.revision,
    );
    await manager().deleteFolder(scope, f.id, renamed.revision, other.id);
    const current = await cards.service.get(scope, card.id);
    expect(current).toMatchObject({
      folderId: other.id,
      status: 'published',
      stableUrl: url,
    });
    expect(
      (await cards.service.byPublicId(card.publicId)).content.profile
        ?.displayName,
    ).toBe('Original identity');
    await manager().deleteFolder(scope, other.id, other.revision, null);
    expect((await cards.service.get(scope, card.id)).folderId).toBeNull();
  });
  it('applies independent card/QR style copies without contacts/policy/QR identity; deleting source preserves design', async () => {
    const original = card.draft;
    card.draft.appearance.accent = '#bb2255';
    card = await cards.service.save(
      scope,
      card.id,
      card.revision,
      card.label,
      card.draft,
    );
    const p = await manager().capture(
        scope,
        'Brand card',
        'card',
        card.id,
        card.revision,
      ),
      q = await manager().capture(
        scope,
        'Brand QR',
        'qr',
        card.id,
        card.revision,
      );
    expect(JSON.stringify(p)).not.toMatch(
      /Original identity|password|scanCount|publicId/,
    );
    const clone = await cards.service.create(scope, 'Target');
    const applied = await manager().apply(
      scope,
      p.id,
      p.revision,
      clone.id,
      clone.revision,
    );
    expect(applied.draft.profile.displayName).toBe('');
    expect(applied.draft.appearance.accent).toBe('#bb2255');
    const appliedQr = await manager().apply(
      scope,
      q.id,
      q.revision,
      clone.id,
      applied.revision,
    );
    expect(appliedQr.stableUrl).toBe(clone.stableUrl);
    await manager().deletePreset(scope, p.id, p.revision);
    expect(
      (await cards.service.get(scope, clone.id)).draft.appearance.accent,
    ).toBe('#bb2255');
    const copied = await manager().editPreset(
      scope,
      q.id,
      'QR copy',
      q.revision,
      true,
    );
    expect(copied.id).not.toBe(q.id);
    expect(original.profile.displayName).toBe('Original identity');
  });
  it('rejects stale revisions, cross-workspace IDs, anonymous and missing-CSRF writes', async () => {
    const f = await manager().createFolder(scope, 'Private');
    await expect(
      manager().editFolder(scope, f.id, 'Oops', 99),
    ).rejects.toMatchObject({ status: 409 });
    const stranger = { userId: scope.userId, workspaceId: randomUUID() };
    await expect(
      manager().deleteFolder(stranger, f.id, 1, null),
    ).rejects.toMatchObject({ status: 404 });
    expect((await request(app).get('/api/v1/folders').set(host)).status).toBe(
      401,
    );
    expect(
      (
        await agent
          .post('/api/v1/folders')
          .set(host)
          .set('Origin', env.PUBLIC_BASE_URL)
          .send({ name: 'CSRF' })
      ).status,
    ).toBe(403);
    await expect(
      manager().capture(stranger, 'Theft', 'card', card.id, card.revision),
    ).rejects.toMatchObject({ status: 404 });
  });
  it('protects actual draft, historical published and saved QR preset references from trash', async () => {
    const a = await image();
    card.draft.professional.media.avatar = a.id;
    card.draft.qr.logo = {
      ...card.draft.qr.logo,
      kind: 'custom',
      assetId: a.id,
    };
    card = await cards.service.save(
      scope,
      card.id,
      card.revision,
      card.label,
      card.draft,
    );
    await expect(
      cards.management.library.edit(scope, a.id, 1, 'trash'),
    ).rejects.toMatchObject({ code: 'ASSET_REFERENCED' });
    card = await cards.service.lifecycle(
      scope,
      card.id,
      card.revision,
      'publish',
    );
    card.draft.professional.media.avatar = null;
    card.draft.qr.logo = { ...card.draft.qr.logo, kind: 'none', assetId: null };
    card = await cards.service.save(
      scope,
      card.id,
      card.revision,
      card.label,
      card.draft,
    );
    card = await cards.service.lifecycle(
      scope,
      card.id,
      card.revision,
      'publish',
    );
    await expect(
      cards.management.library.edit(scope, a.id, 1, 'trash'),
    ).rejects.toMatchObject({ code: 'ASSET_REFERENCED' });
    const b = await image();
    card.draft.qr.logo = {
      ...card.draft.qr.logo,
      kind: 'custom',
      assetId: b.id,
    };
    card = await cards.service.save(
      scope,
      card.id,
      card.revision,
      card.label,
      card.draft,
    );
    const p = await manager().capture(
      scope,
      'Logo',
      'qr',
      card.id,
      card.revision,
    );
    card.draft.qr.logo = { ...card.draft.qr.logo, kind: 'none', assetId: null };
    card = await cards.service.save(
      scope,
      card.id,
      card.revision,
      card.label,
      card.draft,
    );
    await expect(
      cards.management.library.edit(scope, b.id, 1, 'trash'),
    ).rejects.toMatchObject({ code: 'ASSET_REFERENCED' });
    await manager().deletePreset(scope, p.id, p.revision);
    expect(
      await cards.management.library.edit(scope, b.id, 1, 'trash'),
    ).toMatchObject({ state: 'trashed' });
  });
  it('searches/renames, trashes/restores, enforces retention/backup and removes only explicit orphan variants', async () => {
    const a = await image();
    const renamed = await cards.management.library.edit(
      scope,
      a.id,
      1,
      'rename',
      'Searchable logo',
    );
    expect(renamed).toMatchObject({ revision: 2 });
    expect(
      (
        await cards.management.library.list(scope, {
          ...page,
          state: 'ready',
          q: 'Searchable',
        })
      ).items,
    ).toHaveLength(1);
    await cards.management.library.edit(scope, a.id, 2, 'trash');
    expect((await agent.get(`/api/v1/assets/${a.id}`).set(host)).status).toBe(
      404,
    );
    await expect(
      cards.management.library.edit(scope, a.id, 3, 'purge'),
    ).rejects.toMatchObject({ code: 'RETENTION_REQUIRED' });
    expect(
      (
        await change(`/assets/${a.id}/purge`, {
          expectedRevision: 3,
          confirmation: 'PERMANENTLY DELETE IMAGE',
        })
      ).status,
    ).toBe(400);
    await cards.management.library.edit(scope, a.id, 3, 'restore');
    expect((await agent.get(`/api/v1/assets/${a.id}`).set(host)).status).toBe(
      200,
    );
    await cards.management.library.edit(scope, a.id, 4, 'trash');
    clock = new Date(clock.getTime() + 8 * 86400000);
    expect(
      await cards.management.library.edit(scope, a.id, 5, 'purge'),
    ).toEqual({ deleted: true });
    expect(
      await cards.media.models.Asset.countDocuments({
        workspaceId: scope.workspaceId,
      }),
    ).toBe(0);
    expect(
      (await cards.media.models.Usage.findById(scope.workspaceId).lean())
        ?.bytes,
    ).toBe(0);
  });
  it('serializes a reference save against trash without a dangling saved reference', async () => {
    const a = await image();
    card.draft.professional.media.avatar = a.id;
    const result = await Promise.allSettled([
      cards.service.save(scope, card.id, card.revision, card.label, card.draft),
      cards.management.library.edit(scope, a.id, 1, 'trash'),
    ]);
    expect(result.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const current = await cards.service.get(scope, card.id),
      asset = await cards.media.models.Asset.findById(a.id).lean();
    if (current.draft.professional.media.avatar === a.id)
      expect(asset?.state).toBe('ready');
    else expect(asset?.state).toBe('trashed');
  });
  it('previews row mapping/errors/duplicates without writes, commits valid drafts and retries exactly once', async () => {
    const before = await cards.service.models.Card.countDocuments();
    const plan = await preview(
      'label,displayName,email\r\nCSV A,ঢাকা,person@example.test\r\nCSV A,Duplicate,other@example.test\r\nBad,,bad-email\r\nQuoted,"Name, with comma",valid@example.test',
    );
    expect(plan.rows.map((r) => r.status)).toEqual([
      'ready',
      'duplicate',
      'invalid',
      'ready',
    ]);
    expect(await cards.service.models.Card.countDocuments()).toBe(before);
    const [first, second] = await Promise.all([
      manager().commitImport(scope, plan.id),
      manager().commitImport(scope, plan.id),
    ]);
    expect(first).toEqual(second);
    expect(first.rows.map((r) => r.status)).toEqual([
      'created',
      'skipped',
      'error',
      'created',
    ]);
    expect(await cards.service.models.Card.countDocuments()).toBe(before + 2);
    for (const r of first.rows.filter((r) => r.cardId)) {
      const created = await cards.service.get(scope, r.cardId!);
      expect(created).toMatchObject({
        status: 'draft',
        slug: null,
        publishedAt: null,
      });
      expect(created.publicId).not.toBe(card.publicId);
      expect(
        (
          await request(app)
            .get(`/api/v1/public/cards/${created.publicId}`)
            .set(host)
        ).status,
      ).toBe(404);
    }
  });
  it('maps folders/templates, permits explicit duplicates and rejects missing mapping/oversize/expired/private plans', async () => {
    const folder = await manager().createFolder(scope, 'Imported');
    const plan = await preview(
      'label,displayName,email,folder,preset\nBase card,New name,new@example.test,Imported,minimal',
      {
        duplicates: 'allow',
        mapping: {
          label: 'label',
          displayName: 'displayName',
          email: 'email',
          folder: 'folder',
          preset: 'preset',
        },
      },
    );
    const result = await manager().commitImport(scope, plan.id),
      created = await cards.service.get(scope, result.rows[0]!.cardId!);
    expect(created.folderId).toBe(folder.id);
    expect(created.draft.appearance.template).toBe('minimal');
    const pending = await preview(
      'label,displayName,email\nLater,Later,later@example.test',
    );
    await expect(
      manager().getImport(
        { userId: scope.userId, workspaceId: randomUUID() },
        pending.id,
      ),
    ).rejects.toMatchObject({ status: 404 });
    clock = new Date(clock.getTime() + 900000);
    await expect(
      manager().commitImport(scope, pending.id),
    ).rejects.toMatchObject({ status: 404 });
    expect(
      (
        await change('/imports/validate', {
          csv: 'a\nb',
          mapping: {},
          duplicates: 'skip',
        })
      ).status,
    ).toBe(400);
  });
  it('returns per-item bulk conflicts/missing IDs and spreadsheet-safe CSV without credentials', async () => {
    card = await cards.service.save(
      scope,
      card.id,
      card.revision,
      '=SUM(1,2)',
      card.draft,
    );
    const out = await manager().bulk(scope, {
      action: 'export',
      items: [
        { id: card.id, expectedRevision: card.revision },
        { id: randomUUID(), expectedRevision: 1 },
      ],
      folderId: null,
      confirmation: 'EXPORT CARDS',
    });
    expect(out.items.map((r) => r.status)).toEqual(['success', 'error']);
    expect(out.csv).toContain("'=SUM(1,2)");
    expect(out.csv).not.toMatch(/passwordHash|scrypt|session|workspaceId/);
    const moved = await manager().bulk(scope, {
      action: 'move',
      items: [{ id: card.id, expectedRevision: 1 }],
      folderId: null,
      confirmation: 'MOVE CARDS',
    });
    expect(moved.items[0]?.status).toBe('error');
    const archived = await manager().bulk(scope, {
      action: 'archive',
      items: [{ id: card.id, expectedRevision: card.revision }],
      folderId: null,
      confirmation: 'ARCHIVE CARDS',
    });
    expect(archived.items[0]?.status).toBe('success');
    expect((await cards.service.get(scope, card.id)).status).toBe('archived');
  });
  it('downloads a real safe QR ZIP with per-item results and independent archive validation', async () => {
    const response = await change(
      '/cards/qr-export',
      {
        items: [
          { id: card.id, expectedRevision: card.revision },
          { id: randomUUID(), expectedRevision: 1 },
        ],
        source: 'draft',
        format: 'png',
        pixels: 512,
        printMm: 50,
        confirmation: 'EXPORT QR ZIP',
      },
      'post',
      true,
    );
    expect(response.status).toBe(200);
    expect(response.type).toBe('application/zip');
    const bytes = Buffer.from(response.body as Uint8Array);
    const entries = unzipSync(bytes);
    expect(Object.keys(entries).sort()).toEqual(
      [`card-${card.publicId}-qr.png`, 'results.json'].sort(),
    );
    expect(
      JSON.parse(Buffer.from(entries['results.json']!).toString()).items.map(
        (r: { status: string }) => r.status,
      ),
    ).toEqual(['success', 'error']);
    const meta = await sharp(
      entries[`card-${card.publicId}-qr.png`]!,
    ).metadata();
    expect(meta.width).toBeGreaterThanOrEqual(512);
    const path = join(dir, 'checked-export.zip');
    await writeFile(path, bytes);
    expect((await promisify(execFile)('unzip', ['-t', path])).stdout).toContain(
      'No errors detected',
    );
  });
  it('keeps pending/invalid hosts inactive and blocks DNS mismatch, private/rebinding addresses and TLS proof errors', async () => {
    let d = await cards.management.domains.create(scope, 'cards.example.com');
    await expect(
      cards.management.domains.route(d.host, `/q/${card.publicId}`),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      cards.management.domains.change(scope, d.id, d.revision, 'activate'),
    ).rejects.toMatchObject({ code: 'DOMAIN_UNVERIFIED' });
    wrongTxt = true;
    d = await cards.management.domains.change(
      scope,
      d.id,
      d.revision,
      'verify',
    );
    expect(d.state).toBe('error');
    wrongTxt = false;
    addresses = ['127.0.0.1'];
    d = await cards.management.domains.change(
      scope,
      d.id,
      d.revision,
      'verify',
    );
    expect(d.state).toBe('error');
    expect(httpsCalls).toHaveLength(0);
    addresses = ['8.8.8.8', '1.1.1.1'];
    d = await cards.management.domains.change(
      scope,
      d.id,
      d.revision,
      'verify',
    );
    expect(d.state).toBe('error');
    addresses = ['8.8.8.8'];
    badHttps = true;
    d = await cards.management.domains.change(
      scope,
      d.id,
      d.revision,
      'verify',
    );
    expect(d.state).toBe('error');
  });
  it('requires verified HTTPS before activation, routes only owned public paths and detaches without changing primary QR', async () => {
    card = await cards.service.lifecycle(
      scope,
      card.id,
      card.revision,
      'publish',
    );
    let d = await cards.management.domains.create(scope, 'cards.example.com');
    expect(
      await cards.management.domains.route(d.host, '/.well-known/vcard-domain'),
    ).toEqual({ kind: 'proof', proof: d.challenge });
    d = await cards.management.domains.change(
      scope,
      d.id,
      d.revision,
      'verify',
    );
    expect(d.state).toBe('verified');
    expect(httpsCalls).toEqual(['8.8.8.8']);
    d = await cards.management.domains.change(
      scope,
      d.id,
      d.revision,
      'activate',
    );
    expect(
      await cards.management.domains.route(d.host, `/q/${card.publicId}`),
    ).toEqual({ kind: 'redirect', location: card.stableUrl });
    const foreignScope = { userId: randomUUID(), workspaceId: randomUUID() };
    let foreign = await cards.service.create(foreignScope, 'Foreign');
    foreign.draft.profile.displayName = 'Other workspace';
    foreign = await cards.service.save(
      foreignScope,
      foreign.id,
      foreign.revision,
      foreign.label,
      foreign.draft,
    );
    foreign = await cards.service.lifecycle(
      foreignScope,
      foreign.id,
      foreign.revision,
      'publish',
    );
    await expect(
      cards.management.domains.route(d.host, `/q/${foreign.publicId}`),
    ).rejects.toMatchObject({ status: 404 });
    for (const path of [
      '/dashboard',
      '/login',
      '/api/v1/auth/me',
      `/q/${'A'.repeat(22)}`,
    ])
      await expect(
        cards.management.domains.route(d.host, path),
      ).rejects.toMatchObject({ status: 404 });
    d = await cards.management.domains.change(
      scope,
      d.id,
      d.revision,
      'detach',
    );
    expect(d.state).toBe('detached');
    await expect(
      cards.management.domains.route(d.host, `/q/${card.publicId}`),
    ).rejects.toMatchObject({ status: 404 });
    expect((await cards.service.byPublicId(card.publicId)).publicId).toBe(
      card.publicId,
    );
  });
  it('expires domain proofs, rejects cross-workspace claims and supports explicit suspend/reverify', async () => {
    let d = await cards.management.domains.create(scope, 'cards.example.com');
    await expect(
      cards.management.domains.create(
        { userId: scope.userId, workspaceId: randomUUID() },
        d.host,
      ),
    ).rejects.toMatchObject({ code: 11000 });
    d = await cards.management.domains.change(
      scope,
      d.id,
      d.revision,
      'verify',
    );
    clock = new Date(clock.getTime() + 3600001);
    await expect(
      cards.management.domains.change(scope, d.id, d.revision, 'activate'),
    ).rejects.toMatchObject({ code: 'DOMAIN_UNVERIFIED' });
    d = await cards.management.domains.change(
      scope,
      d.id,
      d.revision,
      'verify',
    );
    d = await cards.management.domains.change(
      scope,
      d.id,
      d.revision,
      'activate',
    );
    clock = new Date(clock.getTime() + 8 * 86400000);
    expect(
      (await cards.management.domains.list(scope, page)).items[0]?.state,
    ).toBe('suspended');
    await expect(
      cards.management.domains.route(d.host, `/q/${card.publicId}`),
    ).rejects.toMatchObject({ status: 404 });
  });
  it('audits safe resource IDs and paginates with disjoint stable cursors after new events', async () => {
    await manager().createFolder(scope, 'Audit A');
    await manager().createFolder(scope, 'Audit B');
    const first = await agent.get('/api/v1/audit-events?pageSize=1').set(host);
    expect(first.body.nextCursor).toBeTruthy();
    await manager().createFolder(scope, 'Audit C');
    const second = await agent
      .get(`/api/v1/audit-events?pageSize=1&cursor=${first.body.nextCursor}`)
      .set(host);
    expect(second.body.items[0].id).not.toBe(first.body.items[0].id);
    expect(first.body.items[0].resourceId).toBeTruthy();
    expect(JSON.stringify(first.body)).not.toMatch(
      /password|challenge|scrypt|token/,
    );
    expect(
      (await agent.get('/api/v1/audit-events?cursor=bad').set(host)).status,
    ).toBe(400);
  });
  it('replays additive migrations without rewriting existing cards or asset/preset data', async () => {
    await manager().createFolder(scope, 'Persisted');
    const before = await cards.service.models.Card.findById(card.id).lean();
    await migrateManagement(database.connection);
    await migrateManagement(database.connection);
    await migrateDomains(database.connection);
    expect(await cards.service.models.Card.findById(card.id).lean()).toEqual(
      before,
    );
    expect((await manager().listFolders(scope, page)).items[0]?.name).toBe(
      'Persisted',
    );
  });
});

it('reads legacy preset defaults and rejects future schema versions without rewriting data', async () => {
  const m = manager();
  const preset = await m.capture(
    scope,
    'Version compatibility',
    'card',
    card.id,
    card.revision,
  );
  const collection = database.connection.collection<{
    _id: string;
    schemaVersion?: number;
  }>('style_presets');
  await collection.updateOne(
    { _id: preset.id },
    {
      $unset: {
        schemaVersion: '',
        'data.appearance.themeVersion': '',
        'data.appearance.font': '',
      },
    },
  );
  const legacy = await m.listPresets(scope, page);
  expect(legacy.items[0]!.schemaVersion).toBe(1);
  if (legacy.items[0]!.kind === 'card')
    expect(legacy.items[0]!.data.appearance.font).toBe('sans');
  await collection.updateOne(
    { _id: preset.id },
    { $set: { schemaVersion: 99 } },
  );
  const response = await change(`/templates/${preset.id}/apply`, {
    cardId: card.id,
    expectedRevision: card.revision,
    presetRevision: preset.revision,
  });
  expect(response.status).toBe(409);
  expect(response.body.error.code).toBe('PRESET_UNSUPPORTED');
  expect((await cards.service.get(scope, card.id)).revision).toBe(
    card.revision,
  );
  expect((await collection.findOne({ _id: preset.id }))!.schemaVersion).toBe(
    99,
  );
});

it('keeps representative indexed admin reads within the documented local latency target', async () => {
  await cards.service.models.Card.insertMany(
    Array.from({ length: 500 }, (_, i) =>
      cards.service.newRecord(scope, `Measured card ${i}`),
    ),
  );
  const explain = z
    .object({ executionStats: z.object({ totalDocsExamined: z.number() }) })
    .parse(
      await database.connection
        .collection('cards')
        .find({ workspaceId: scope.workspaceId })
        .sort({ updatedAt: -1, _id: -1 })
        .limit(20)
        .explain('executionStats'),
    );
  expect(explain.executionStats.totalDocsExamined).toBeLessThanOrEqual(20);
  const list: number[] = [],
    read: number[] = [];
  for (let i = 0; i < 21; i++) {
    for (const [path, times] of [
      ['/cards', list],
      [`/cards/${card.id}`, read],
    ] as const) {
      const start = performance.now();
      const response = await agent.get(`/api/v1${path}`).set(host);
      expect(response.status).toBe(200);
      if (path !== '/cards') cardSchema.parse(response.body);
      if (i > 0)
        times.push(Math.round((performance.now() - start) * 100) / 100);
    }
  }
  const p95 = (a: number[]) =>
    [...a].sort((a, b) => a - b)[Math.ceil(a.length * 0.95) - 1]!;
  await mkdir('test-results', { recursive: true });
  await writeFile(
    'test-results/admin-performance.json',
    JSON.stringify(
      {
        profile:
          'local disposable replica set, 501 cards, one sequential authenticated HTTP client, 1 warmup +20 samples per route',
        node: process.version,
        platform: process.platform,
        list,
        read,
        listP95: p95(list),
        readP95: p95(read),
        examined: explain.executionStats.totalDocsExamined,
      },
      null,
      2,
    ),
  );
  expect(p95(list)).toBeLessThanOrEqual(500);
  expect(p95(read)).toBeLessThanOrEqual(500);
});

it('rejects query operators, forged host/origin headers and malformed bulk bodies without exposing private data', async () => {
  for (const path of [
    '/cards?q[$ne]=x',
    '/folders?pageSize=100000',
    '/templates?kind[$ne]=card',
    '/assets?state[$ne]=trashed',
    '/domains?page=0',
  ]) {
    const r = await agent.get('/api/v1' + path).set(host);
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).not.toMatch(
      /passwordHash|storageKey|stack|mongodb:\/\//,
    );
  }
  const forged = await agent.get('/api/v1/cards').set({
    Host: 'attacker.example',
    'X-Forwarded-Host': new URL(env.PUBLIC_BASE_URL).host,
  });
  expect(forged.status).toBe(403);
  const csrf = await agent
    .get('/api/v1/auth/csrf')
    .set(host)
    .set('X-Requested-With', 'vcard');
  const attack = await agent
    .post('/api/v1/cards/bulk')
    .set(host)
    .set({
      Origin: 'https://attacker.example',
      'X-Forwarded-Host': new URL(env.PUBLIC_BASE_URL).host,
      'X-CSRF-Token': csrf.body.token,
    })
    .send({
      action: 'archive',
      items: [{ id: card.id, expectedRevision: card.revision }],
      confirmation: 'ARCHIVE CARDS',
    });
  expect(attack.status).toBe(403);
  expect((await cards.service.get(scope, card.id)).status).toBe('draft');
});
