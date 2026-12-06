import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import sharp from 'sharp';
import { mkdtempSync } from 'node:fs';
import { rm, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrateMedia } from '../src/media/models.js';
import { pino } from 'pino';
import { MongoMemoryReplSet, MongoMemoryServer } from 'mongodb-memory-server';
import {
  cardSchema,
  cardListSchema,
  publicCardSchema,
  emptyDraft,
  emptyQrDesign,
  qrStateSchema,
  type QrDesign,
  parseEnvironment,
  type Card,
  type CardDraft,
} from '@vcard/contracts';
import { createApp } from '../src/app.js';
import { createMongoDatabase } from '../src/database.js';
import { authModels } from '../src/auth/models.js';
import { createAuthModule } from '../src/auth/router.js';
import { bootstrapOwner } from '../src/auth/admin.js';
import { createCardsModule } from '../src/cards/router.js';
import { migrateCards, migrateQr } from '../src/cards/models.js';
const uploadDir = mkdtempSync(join(tmpdir(), 'vcard-phase3-media-'));
const env = parseEnvironment({
  UPLOAD_DIR: uploadDir,
  NODE_ENV: 'test',
  MONGODB_URI: 'mongodb://127.0.0.1:1/unused',
  PUBLIC_BASE_URL: 'http://localhost:3000',
  INTERNAL_API_URL: 'http://127.0.0.1:4000',
});
const password = 'cards fixture password generated only for tests';
const email = 'cards-owner@example.test';
const host = { Host: '127.0.0.1:4000' };
let mongo: MongoMemoryReplSet;
let database: ReturnType<typeof createMongoDatabase>;
let cards: ReturnType<typeof createCardsModule>;
let app: ReturnType<typeof createApp>;
let agent: ReturnType<typeof request.agent>;
let ownerId: string;
let workspaceId: string;
type Agent = ReturnType<typeof request.agent>;
async function change(
  path: string,
  body: object,
  method: 'post' | 'patch' = 'post',
  client: Agent = agent,
) {
  const challenge = await client
    .get('/api/v1/auth/csrf')
    .set(host)
    .set('X-Requested-With', 'vcard');
  expect(challenge.status).toBe(200);
  return client[method](`/api/v1${path}`)
    .set(host)
    .set('Origin', env.PUBLIC_BASE_URL)
    .set('X-CSRF-Token', challenge.body.token)
    .send(body);
}
async function login(client: Agent, identity = email) {
  return change('/auth/login', { email: identity, password }, 'post', client);
}
async function create(label = 'Private label'): Promise<Card> {
  const response = await change('/cards', { label });
  expect(response.status).toBe(201);
  return cardSchema.parse(response.body);
}
async function save(
  card: Card,
  name: string,
  overrides: Partial<CardDraft> = {},
): Promise<Card> {
  const draft = {
    ...card.draft,
    profile: { ...card.draft.profile, displayName: name },
    ...overrides,
  };
  const response = await change(
    `/cards/${card.id}/draft`,
    { expectedRevision: card.revision, label: card.label, draft },
    'patch',
  );
  expect(response.status).toBe(200);
  return cardSchema.parse(response.body);
}
async function action(card: Card, name: string): Promise<Card> {
  const response = await change(`/cards/${card.id}/${name}`, {
    expectedRevision: card.revision,
  });
  expect(response.status).toBe(name === 'clone' ? 201 : 200);
  return cardSchema.parse(response.body);
}
async function alias(card: Card, slug: string | null): Promise<Card> {
  const response = await change(
    `/cards/${card.id}/slug`,
    { expectedRevision: card.revision, slug },
    'patch',
  );
  expect(response.status).toBe(200);
  return cardSchema.parse(response.body);
}
async function publicGet(publicId: string) {
  return request(app).get(`/api/v1/public/cards/${publicId}`).set(host);
}
beforeAll(async () => {
  mongo = await MongoMemoryReplSet.create({
    binary: { version: '8.0.17' },
    replSet: { count: 1 },
  });
  database = createMongoDatabase(mongo.getUri('vcard_cards_disposable'));
  await database.connection.asPromise();
  const models = authModels(database.connection);
  await models.User.createIndexes();
  await models.Audit.createIndexes();
  await bootstrapOwner(
    models,
    {
      email,
      password,
      displayName: 'Card Test Owner',
      workspaceName: 'Card Test Workspace',
    },
    env,
  );
  const owner = (await models.User.findOne({ instanceKey: 'owner' }).lean())!;
  ownerId = owner._id;
  workspaceId = owner.workspace.id;
});
afterAll(async () => {
  await database?.close();
  await mongo?.stop();
  await rm(uploadDir, { recursive: true, force: true });
});
beforeEach(async () => {
  cards = createCardsModule(database.connection, env);
  await expect.poll(cards.isReady, { timeout: 10000 }).toBe(true);
  await Promise.all([
    cards.service.models.Card.deleteMany({}),
    cards.service.models.Version.deleteMany({}),
    cards.service.models.Alias.deleteMany({}),
  ]);
  const auth = createAuthModule(
    database.connection,
    env,
    undefined,
    cards.privateRouter,
  );
  await expect.poll(auth.isReady, { timeout: 10000 }).toBe(true);
  app = createApp(database, pino({ level: 'silent' }), auth, cards);
  agent = request.agent(app);
  expect((await login(agent)).status).toBe(200);
});
describe('Phase 2 card lifecycle', () => {
  it('creates independent immutable identities and retains partial drafts after service recreation', async () => {
    const first = await create('First');
    const second = await create('Second');
    expect(first.id).not.toBe(second.id);
    expect(first.publicId).not.toBe(second.publicId);
    expect(first.status).toBe('draft');
    const updated = await save(first, 'Persistent name');
    expect(updated.publicId).toBe(first.publicId);
    expect(updated.stableUrl).toBe(first.stableUrl);
    const reloaded = await cards.service.get(
      { userId: ownerId, workspaceId },
      first.id,
    );
    expect(reloaded.draft.profile.displayName).toBe('Persistent name');
    expect(
      (await cards.service.get({ userId: ownerId, workspaceId }, second.id))
        .draft.profile.displayName,
    ).toBe('');
    expect((await publicGet(first.publicId)).status).toBe(404);
  });
  it('denies anonymous editor, draft and preview endpoints, including private IDs', async () => {
    const card = await create();
    for (const path of [
      `/cards/${card.id}`,
      `/cards/${card.id}/preview`,
      '/cards',
    ])
      expect((await request(app).get(`/api/v1${path}`).set(host)).status).toBe(
        401,
      );
    expect((await publicGet(card.id)).status).toBe(404);
    expect(
      (
        await request(app)
          .get(`/api/v1/public/cards/${card.publicId}/draft`)
          .set(host)
      ).status,
    ).toBe(404);
  });
  it('permits partial saves and reports specific publication fields without creating a version', async () => {
    const card = await create();
    const rejected = await change(`/cards/${card.id}/publish`, {
      expectedRevision: card.revision,
    });
    expect(rejected.status).toBe(400);
    expect(rejected.body.error.fieldErrors['profile.displayName']).toBeTruthy();
    expect(await cards.service.models.Version.countDocuments()).toBe(0);
    const draft = {
      ...emptyDraft(),
      profile: { displayName: 'Identity', title: '', organization: '' },
      contacts: [
        {
          id: randomUUID(),
          kind: 'website',
          value: 'javascript:alert(1)',
          label: '',
          visible: true,
        },
      ],
    };
    const saved = await change(
      `/cards/${card.id}/draft`,
      { expectedRevision: card.revision, label: card.label, draft },
      'patch',
    );
    expect(saved.status).toBe(200);
    const invalid = await change(`/cards/${card.id}/publish`, {
      expectedRevision: saved.body.revision,
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.fieldErrors['contacts.0.value']).toBeTruthy();
    expect((await publicGet(card.publicId)).status).toBe(404);
  });
  it('rejects stale edits without changing the newer draft', async () => {
    const card = await create();
    const saved = await save(card, 'Newer draft');
    const stale = await change(
      `/cards/${card.id}/draft`,
      { expectedRevision: card.revision, label: 'Stale', draft: emptyDraft() },
      'patch',
    );
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('REVISION_CONFLICT');
    const retained = await cards.service.get(
      { userId: ownerId, workspaceId },
      card.id,
    );
    expect(retained.revision).toBe(saved.revision);
    expect(retained.draft.profile.displayName).toBe('Newer draft');
  });
  it('allows exactly one of concurrent edits with the same revision', async () => {
    const card = await create();
    const scope = { userId: ownerId, workspaceId };
    const results = await Promise.allSettled([
      cards.service.save(scope, card.id, 1, 'First winner', emptyDraft()),
      cards.service.save(scope, card.id, 1, 'Second winner', emptyDraft()),
    ]);
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect((await cards.service.get(scope, card.id)).revision).toBe(2);
  });
  it('publishes immutable snapshots while drafts, labels and previews remain private', async () => {
    let card = await save(
      await create('Internal hidden label'),
      'Live identity',
    );
    card = await action(card, 'publish');
    const publicId = card.publicId;
    const original = await publicGet(publicId);
    expect(original.status).toBe(200);
    expect(publicCardSchema.safeParse(original.body).success).toBe(true);
    card = await save(card, 'New private draft', {
      summary: 'Private future summary',
    });
    const stillLive = await publicGet(publicId);
    expect(stillLive.body.content.profile.displayName).toBe('Live identity');
    expect(JSON.stringify(stillLive.body)).not.toContain('New private draft');
    expect(JSON.stringify(stillLive.body)).not.toContain(
      'Internal hidden label',
    );
    expect(JSON.stringify(stillLive.body)).not.toContain(
      'Private future summary',
    );
    const preview = await agent
      .get(`/api/v1/cards/${card.id}/preview`)
      .set(host);
    expect(preview.body.content.profile.displayName).toBe('New private draft');
    card = await action(card, 'publish');
    expect((await publicGet(publicId)).body.content.profile.displayName).toBe(
      'New private draft',
    );
    expect(
      await cards.service.models.Version.countDocuments({ cardId: card.id }),
    ).toBe(2);
    const versions = await cards.service.models.Version.find({
      cardId: card.id,
    })
      .sort({ version: 1 })
      .lean();
    expect(versions[0]!.content.profile!.displayName).toBe('Live identity');
    expect(card.publicId).toBe(publicId);
  });
  it('rolls back an invalid or stale publish with no orphan version', async () => {
    let card = await save(await create(), 'Published');
    const stale = card;
    card = await save(card, 'Latest');
    const response = await change(`/cards/${card.id}/publish`, {
      expectedRevision: stale.revision,
    });
    expect(response.status).toBe(409);
    expect(await cards.service.models.Version.countDocuments()).toBe(0);
    expect((await publicGet(card.publicId)).status).toBe(404);
  });
  it('atomically publishes once when two requests share the same revision', async () => {
    const card = await save(await create(), 'Concurrent publication');
    const scope = { userId: ownerId, workspaceId };
    const results = await Promise.allSettled([
      cards.service.lifecycle(scope, card.id, card.revision, 'publish'),
      cards.service.lifecycle(scope, card.id, card.revision, 'publish'),
    ]);
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      await cards.service.models.Version.countDocuments({ cardId: card.id }),
    ).toBe(1);
    expect((await publicGet(card.publicId)).status).toBe(200);
  });
  it('normalizes aliases, preserves history and blocks current and historic reassignment', async () => {
    let first = await action(
      await save(await create('One'), 'Alias card'),
      'publish',
    );
    const second = await create('Two');
    first = await alias(first, 'First-Alias');
    first = await alias(first, 'second-alias');
    for (const slug of ['first-alias', 'second-alias'])
      expect(
        (await request(app).get(`/api/v1/public/aliases/${slug}`).set(host))
          .body.publicId,
      ).toBe(first.publicId);
    for (const slug of ['first-alias', 'second-alias']) {
      const conflict = await change(
        `/cards/${second.id}/slug`,
        { expectedRevision: second.revision, slug },
        'patch',
      );
      expect(conflict.status).toBe(409);
      expect(conflict.body.error.code).toBe('SLUG_TAKEN');
    }
    const historicSearch = await agent
      .get('/api/v1/cards')
      .query({ q: `${env.PUBLIC_BASE_URL}/v/first-alias` })
      .set(host);
    expect(historicSearch.status).toBe(200);
    expect(
      historicSearch.body.items.map((item: { id: string }) => item.id),
    ).toEqual([first.id]);
    first = await alias(first, null);
    expect(first.slug).toBeNull();
    expect(
      (await request(app).get('/api/v1/public/aliases/first-alias').set(host))
        .status,
    ).toBe(200);
    expect(first.stableUrl).toContain(first.publicId);
  });
  it('reserves an alias to only one card under concurrent claims', async () => {
    const one = await create('One');
    const two = await create('Two');
    const scope = { userId: ownerId, workspaceId };
    const results = await Promise.allSettled([
      cards.service.setSlug(scope, one.id, one.revision, 'same-alias'),
      cards.service.setSlug(scope, two.id, two.revision, 'same-alias'),
    ]);
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      await cards.service.models.Alias.countDocuments({ slug: 'same-alias' }),
    ).toBe(1);
    expect(
      await cards.service.models.Card.countDocuments({ slug: 'same-alias' }),
    ).toBe(1);
  });
  it('clones content with a new identity and no published version or alias claims', async () => {
    let source = await action(
      await save(await create(), 'Source identity'),
      'publish',
    );
    source = await alias(source, 'source-alias');
    const clone = await action(source, 'clone');
    expect(clone.publicId).not.toBe(source.publicId);
    expect(clone.id).not.toBe(source.id);
    expect(clone.draft).toEqual(source.draft);
    expect(clone.status).toBe('draft');
    expect(clone.slug).toBeNull();
    expect(clone.publishedAt).toBeNull();
    expect(
      await cards.service.models.Version.countDocuments({ cardId: clone.id }),
    ).toBe(0);
    expect(
      await cards.service.models.Alias.countDocuments({ cardId: clone.id }),
    ).toBe(0);
    expect((await publicGet(clone.publicId)).status).toBe(404);
    await save(clone, 'Independent clone');
    expect(
      (await cards.service.get({ userId: ownerId, workspaceId }, source.id))
        .draft.profile.displayName,
    ).toBe('Source identity');
  });
  it('enforces unpublish and archive on every public URL and restores as nonpublic', async () => {
    let card = await action(await save(await create(), 'Available'), 'publish');
    card = await alias(card, 'archive-alias');
    card = await action(card, 'unpublish');
    expect((await publicGet(card.publicId)).status).toBe(404);
    expect(
      (await request(app).get('/api/v1/public/aliases/archive-alias').set(host))
        .status,
    ).toBe(404);
    card = await action(card, 'publish');
    card = await action(card, 'archive');
    expect((await publicGet(card.publicId)).status).toBe(404);
    expect(
      (await request(app).get('/api/v1/public/aliases/archive-alias').set(host))
        .status,
    ).toBe(404);
    const blocked = await change(
      `/cards/${card.id}/draft`,
      {
        expectedRevision: card.revision,
        label: card.label,
        draft: emptyDraft(),
      },
      'patch',
    );
    expect(blocked.status).toBe(409);
    card = await action(card, 'restore');
    expect(card.status).toBe('unpublished');
    expect((await publicGet(card.publicId)).status).toBe(404);
    expect(card.draft.profile.displayName).toBe('Available');
    card = await action(card, 'publish');
    expect((await publicGet(card.publicId)).status).toBe(200);
  });
  it('scopes cards, versions, previews, lists and writes to the authenticated workspace', async () => {
    const models = authModels(database.connection);
    const original = (await models.User.findById(ownerId).lean())!;
    const otherId = randomUUID();
    const otherWorkspace = randomUUID();
    const otherRecord = {
      ...original,
      _id: otherId,
      normalizedEmail: `other-${otherId}@example.test`,
      workspace: {
        ...original.workspace,
        id: otherWorkspace,
        ownerUserId: otherId,
      },
    };
    delete otherRecord.instanceKey;
    await models.User.create(otherRecord);
    const other = request.agent(app);
    expect((await login(other, `other-${otherId}@example.test`)).status).toBe(
      200,
    );
    const own = await create();
    const otherCard = await cards.service.create(
      { userId: otherId, workspaceId: otherWorkspace },
      'Other private label',
    );
    for (const suffix of ['', '/preview'])
      expect(
        (await agent.get(`/api/v1/cards/${otherCard.id}${suffix}`).set(host))
          .status,
      ).toBe(404);
    expect(
      (await change(`/cards/${otherCard.id}/publish`, { expectedRevision: 1 }))
        .status,
    ).toBe(404);
    expect(
      (
        await change(
          `/cards/${otherCard.id}/draft`,
          { label: 'Attack', expectedRevision: 1, draft: emptyDraft() },
          'patch',
        )
      ).status,
    ).toBe(404);
    const list = cardListSchema.parse(
      (await agent.get('/api/v1/cards').set(host)).body,
    );
    expect(list.items.map((item) => item.id)).toEqual([own.id]);
    expect(JSON.stringify(list)).not.toContain('Other private label');
  });
  it('supports bounded literal search, status/template filters and stable pagination', async () => {
    const first = await save(await create('Alpha [literal]'), 'Person One');
    await create('Beta');
    for (const q of [
      'Alpha',
      'Person One',
      first.publicId,
      first.stableUrl,
      '[literal]',
    ]) {
      const response = await agent.get('/api/v1/cards').query({ q }).set(host);
      expect(response.status).toBe(200);
      expect(response.body.total).toBe(1);
    }
    const page = cardListSchema.parse(
      (
        await agent
          .get(
            '/api/v1/cards?sort=name&pageSize=1&page=2&template=standard&status=draft',
          )
          .set(host)
      ).body,
    );
    expect(page.items[0]!.label).toBe('Beta');
    expect(page.total).toBe(2);
    expect(
      (await agent.get('/api/v1/cards?pageSize=101').set(host)).status,
    ).toBe(400);
    expect((await agent.get('/api/v1/cards?q[$ne]=a').set(host)).status).toBe(
      400,
    );
  });
  it('rejects ownership injection, reserved slugs and malformed state without data loss', async () => {
    const card = await create();
    expect(
      (await change('/cards', { label: 'Injected', workspaceId: randomUUID() }))
        .status,
    ).toBe(400);
    expect(
      (
        await change(
          `/cards/${card.id}/slug`,
          { expectedRevision: 1, slug: 'login' },
          'patch',
        )
      ).status,
    ).toBe(400);
    expect(
      (await change(`/cards/${card.id}/restore`, { expectedRevision: 1 }))
        .status,
    ).toBe(409);
    expect(
      (
        await change(
          `/cards/${card.id}/draft`,
          {
            expectedRevision: 1,
            label: card.label,
            draft: { ...emptyDraft(), publicId: 'replace' },
          },
          'patch',
        )
      ).status,
    ).toBe(400);
    expect(
      (await cards.service.get({ userId: ownerId, workspaceId }, card.id))
        .revision,
    ).toBe(1);
  });
  it('never exposes hidden draft fields, private identifiers or editor versions publicly', async () => {
    let card = await create('Private label canary');
    const draft = emptyDraft();
    draft.profile.displayName = 'Public name';
    draft.contacts = [
      {
        id: randomUUID(),
        kind: 'email',
        label: 'Private contact',
        value: 'private@example.test',
        visible: false,
      },
    ];
    draft.summary = 'Hidden summary';
    draft.sections = draft.sections.map((section) => ({
      ...section,
      visible: section.id !== 'summary',
    }));
    card = await save(card, 'Public name', draft);
    card = await action(card, 'publish');
    const response = await publicGet(card.publicId);
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    const text = JSON.stringify(response.body);
    for (const secret of [
      card.id,
      workspaceId,
      ownerId,
      'Private label canary',
      'private@example.test',
      'Hidden summary',
      'revision',
      'passwordHash',
      'sessionVersion',
      'publishedVersionId',
    ])
      expect(text).not.toContain(secret);
  });
  it('applies the card migration twice without changing cards, versions or aliases', async () => {
    let card = await action(await save(await create(), 'Preserved'), 'publish');
    card = await alias(card, 'preserved-alias');
    await migrateCards(database.connection);
    await migrateCards(database.connection);
    expect(
      (await cards.service.get({ userId: ownerId, workspaceId }, card.id))
        .publicId,
    ).toBe(card.publicId);
    expect(
      await cards.service.models.Version.countDocuments({ cardId: card.id }),
    ).toBe(1);
    expect(
      (
        await request(app)
          .get('/api/v1/public/aliases/preserved-alias')
          .set(host)
      ).status,
    ).toBe(200);
  });
  it('reports not-ready for standalone Mongo rather than pretending transactions work', async () => {
    const standalone = await MongoMemoryServer.create({
      binary: { version: '8.0.17' },
    });
    const db = createMongoDatabase(
      standalone.getUri('vcard_standalone_disposable'),
    );
    try {
      await db.connection.asPromise();
      const cardModule = createCardsModule(db.connection, env);
      const auth = createAuthModule(
        db.connection,
        env,
        undefined,
        cardModule.privateRouter,
      );
      await expect.poll(auth.isReady, { timeout: 10000 }).toBe(true);
      const server = createApp(db, pino({ level: 'silent' }), auth, cardModule);
      expect((await request(server).get('/api/v1/ready')).status).toBe(503);
      expect((await request(server).get('/api/v1/health')).status).toBe(200);
    } finally {
      await db.close();
      await standalone.stop();
    }
  });
  it('reports primary loss as not-ready and recovers without an API restart', async () => {
    expect(await cards.isReady()).toBe(true);
    // Only the disposable replica set is stepped down; no user DB is consulted.
    await database.connection
      .db!.admin()
      .command({ replSetStepDown: 10, force: true })
      .catch(() => undefined);
    expect(await cards.isReady()).toBe(false);
    expect((await request(app).get('/api/v1/ready')).status).toBe(503);
    expect((await request(app).get('/api/v1/health')).status).toBe(200);
    await expect.poll(cards.isReady, { timeout: 20000 }).toBe(true);
  });
});

describe('Phase 3 media and professional content', () => {
  async function image() {
    return sharp({
      create: { width: 640, height: 360, channels: 3, background: '#227766' },
    })
      .jpeg()
      .withMetadata({
        exif: { IFD0: { Copyright: 'PRIVATE_METADATA_CANARY' } },
      })
      .toBuffer();
  }
  async function upload(
    bytes: Buffer,
    mime = 'image/jpeg',
    purpose = 'profile',
    client = agent,
  ) {
    const challenge = await client
      .get('/api/v1/auth/csrf')
      .set(host)
      .set('X-Requested-With', 'vcard');
    return client
      .post(`/api/v1/assets?purpose=${purpose}`)
      .set(host)
      .set('Origin', env.PUBLIC_BASE_URL)
      .set('X-CSRF-Token', challenge.body.token)
      .set('Content-Type', mime)
      .send(bytes);
  }
  it('optimizes/strips metadata, persists through service recreation and never returns storage keys', async () => {
    const result = await upload(await image());
    expect(result.status).toBe(201);
    expect(result.body.mime).toBe('image/webp');
    expect(result.body.width).toBe(640);
    expect(result.body.key).toBeUndefined();
    expect(result.body.workspaceId).toBeUndefined();
    const record = await cards.media.models.Asset.findById(
      result.body.id,
    ).lean();
    expect(record?.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(record?.key).not.toContain(result.body.id);
    const bytes = await agent.get(`/api/v1/assets/${result.body.id}`).set(host);
    expect(bytes.status).toBe(200);
    expect(bytes.headers['content-type']).toMatch(/^image\/webp/);
    expect(bytes.headers['cache-control']).toContain('no-store');
    const metadata = await sharp(bytes.body).metadata();
    expect(metadata.exif).toBeUndefined();
    expect(metadata.format).toBe('webp');
    const { createMediaService } = await import('../src/media/service.js');
    const recreated = createMediaService(database.connection, env);
    expect(
      (await recreated.read({ workspaceId }, result.body.id, undefined)).equals(
        bytes.body,
      ),
    ).toBe(true);
    const thumb = await agent
      .get(`/api/v1/assets/${result.body.id}?variant=thumb`)
      .set(host);
    expect((await sharp(thumb.body).metadata()).width).toBe(400);
    expect(
      (await readFile(join(uploadDir, record!.key))).equals(bytes.body),
    ).toBe(true);
  });
  it('rejects MIME/signature mismatch, scripts, SVG, truncated files, excessive pixels and oversized QR logos', async () => {
    for (const [bytes, mime] of [
      [Buffer.from('<svg onload="alert(1)"></svg>'), 'image/svg+xml'],
      [Buffer.from('<script>x</script>'), 'image/jpeg'],
      [(await image()).subarray(0, 30), 'image/jpeg'],
      [await image(), 'image/png'],
    ] as const)
      expect((await upload(bytes, mime)).status).toBe(400);
    const huge = await sharp({
      create: { width: 6000, height: 5000, channels: 3, background: '#ffffff' },
    })
      .png()
      .toBuffer();
    expect((await upload(huge, 'image/png')).status).toBe(400);
    expect(
      (await upload(Buffer.alloc(2097153), 'image/png', 'qr-logo')).status,
    ).toBe(413);
    expect(
      (await upload(Buffer.alloc(env.MEDIA_MAX_BYTES + 1), 'image/png')).status,
    ).toBe(413);
  });
  it('requires authentication and CSRF; unreferenced/draft images and traversal cannot be fetched publicly', async () => {
    const uploaded = await upload(await image());
    expect(uploaded.status).toBe(201);
    expect(
      (await request(app).get(`/api/v1/assets/${uploaded.body.id}`).set(host))
        .status,
    ).toBe(401);
    expect(
      (
        await agent
          .post('/api/v1/assets?purpose=gallery')
          .set(host)
          .set('Origin', env.PUBLIC_BASE_URL)
          .set('Content-Type', 'image/jpeg')
          .send(await image())
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/v1/assets?purpose=gallery')
          .set(host)
          .set('Content-Type', 'image/jpeg')
          .send(await image())
      ).status,
    ).toBe(403);
    let card = await create();
    card = await save(card, 'Draft photo', {
      professional: {
        ...card.draft.professional,
        media: { ...card.draft.professional.media, avatar: uploaded.body.id },
      },
    });
    for (const path of [
      `/api/v1/public/cards/${card.publicId}/assets/${uploaded.body.id}`,
      `/uploads/${uploaded.body.id}`,
      `/api/v1/assets/%2e%2e%2fsecret`,
    ])
      expect((await request(app).get(path).set(host)).status).toBe(
        path.includes('/api/v1/assets/') ? 401 : 404,
      );
  });
  it('serves only the current published referenced asset; replacement preserves the old publication until republish', async () => {
    const first = await upload(await image()),
      second = await upload(await image());
    let card = await create();
    const photo = (id: string) => ({
      ...card.draft.professional,
      media: { ...card.draft.professional.media, avatar: id },
    });
    card = await save(card, 'Published photo', {
      professional: photo(first.body.id),
    });
    card = await action(card, 'publish');
    const asset = (id: string) =>
      request(app)
        .get(`/api/v1/public/cards/${card.publicId}/assets/${id}`)
        .set(host);
    expect((await asset(first.body.id)).status).toBe(200);
    expect((await asset(second.body.id)).status).toBe(404);
    card = await save(card, 'Draft replacement', {
      professional: photo(second.body.id),
    });
    expect((await asset(first.body.id)).status).toBe(200);
    expect((await asset(second.body.id)).status).toBe(404);
    card = await action(card, 'publish');
    expect((await asset(first.body.id)).status).toBe(404);
    expect((await asset(second.body.id)).status).toBe(200);
    expect(
      (await agent.get(`/api/v1/assets/${first.body.id}`).set(host)).status,
    ).toBe(200);
    card = await action(card, 'unpublish');
    expect((await asset(second.body.id)).status).toBe(404);
  });
  it('rejects unrelated/missing asset references on save and publish and keeps workspace isolation', async () => {
    const uploaded = await upload(await image());
    await database.connection
      .collection<{ _id: string; workspaceId: string }>('assets')
      .updateOne(
        { _id: uploaded.body.id },
        { $set: { workspaceId: randomUUID() } },
      );
    const card = await create(),
      draft = structuredClone(card.draft);
    draft.profile.displayName = 'Name';
    draft.professional.media.avatar = uploaded.body.id;
    const result = await change(
      `/cards/${card.id}/draft`,
      { label: card.label, expectedRevision: card.revision, draft },
      'patch',
    );
    expect(result.status).toBe(400);
    expect(result.body.error.code).toBe('INVALID_ASSET');
    expect(
      (await agent.get(`/api/v1/assets/${uploaded.body.id}`).set(host)).status,
    ).toBe(404);
    await database.connection
      .collection<{ _id: string; draft: CardDraft }>('cards')
      .updateOne({ _id: card.id }, { $set: { draft } });
    expect(
      (
        await change(`/cards/${card.id}/publish`, {
          expectedRevision: card.revision,
        })
      ).status,
    ).toBe(400);
    expect(
      await cards.service.models.Version.countDocuments({ cardId: card.id }),
    ).toBe(0);
  });
  it('preserves old stored cards/public versions with additive repeatable migration defaults', async () => {
    let card = await create();
    card = await save(card, 'Legacy identity');
    card = await action(card, 'publish');
    await database.connection
      .collection<{ _id: string; draft: CardDraft }>('cards')
      .updateOne(
        { _id: card.id },
        {
          $unset: {
            'draft.professional': '',
            'draft.appearance.themeVersion': '',
            'draft.appearance.secondary': '',
            'draft.appearance.background': '',
            'draft.appearance.heading': '',
            'draft.appearance.body': '',
            'draft.appearance.navigation': '',
            'draft.appearance.font': '',
            'draft.appearance.bodySize': '',
            'draft.appearance.headingSize': '',
          },
        },
      );
    await cards.service.models.Version.collection.updateMany(
      { cardId: card.id },
      { $unset: { 'content.professional': '' } },
    );
    await migrateMedia(database.connection);
    await migrateMedia(database.connection);
    const restored = await cards.service.get(
      { userId: ownerId, workspaceId },
      card.id,
    );
    expect(restored.publicId).toBe(card.publicId);
    expect(restored.draft.professional.version).toBe(1);
    expect(restored.draft.profile.displayName).toBe('Legacy identity');
    expect((await publicGet(card.publicId)).status).toBe(200);
    expect(
      await database.connection
        .collection<{ _id: string }>('schema_migrations')
        .countDocuments({ _id: '003-professional-media' }),
    ).toBe(1);
  });
  it('atomically limits storage reservations and removes files when persistence fails', async () => {
    const { createMediaService } = await import('../src/media/service.js');
    const isolated = join(uploadDir, randomUUID());
    const service = createMediaService(database.connection, {
      ...env,
      UPLOAD_DIR: isolated,
      MEDIA_STORAGE_LIMIT: 1,
    });
    await service.storage.ready();
    await expect(
      service.upload(
        { userId: ownerId, workspaceId: randomUUID() },
        await image(),
        'image/jpeg',
        'gallery',
      ),
    ).rejects.toMatchObject({ code: 'STORAGE_LIMIT' });
    expect(await readdir(isolated)).toEqual([]);
  });
});

it('reserves workspace storage atomically under competing uploads without orphan files', async () => {
  const { createMediaService } = await import('../src/media/service.js');
  const directory = join(uploadDir, randomUUID()),
    scope = { userId: ownerId, workspaceId: randomUUID() };
  const bytes = await sharp({
    create: { width: 256, height: 128, channels: 3, background: '#225566' },
  })
    .png()
    .toBuffer();
  const probe = createMediaService(database.connection, {
    ...env,
    UPLOAD_DIR: directory,
  });
  await probe.storage.ready();
  const example = await probe.upload(
    { userId: ownerId, workspaceId: randomUUID() },
    bytes,
    'image/png',
    'gallery',
  );
  const limited = createMediaService(database.connection, {
    ...env,
    UPLOAD_DIR: directory,
    MEDIA_STORAGE_LIMIT: example.size,
  });
  const results = await Promise.allSettled([
    limited.upload(scope, bytes, 'image/png', 'gallery'),
    limited.upload(scope, bytes, 'image/png', 'gallery'),
  ]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
  expect(
    await limited.models.Asset.countDocuments({
      workspaceId: scope.workspaceId,
    }),
  ).toBe(1);
  expect(
    (await limited.models.Usage.findById(scope.workspaceId).lean())?.bytes,
  ).toBe(example.size);
  expect(await readdir(directory)).toHaveLength(4); // Probe + one successful upload, two variants each.
});

it('reports storage loss without lying about liveness and recovers after repair', async () => {
  const backup = uploadDir + '-saved';
  await rename(uploadDir, backup);
  try {
    await writeFile(uploadDir, 'fixture blocks the private storage directory');
    expect(await cards.isReady()).toBe(false);
    expect((await request(app).get('/api/v1/ready')).status).toBe(503);
    expect((await request(app).get('/api/v1/health')).status).toBe(200);
  } finally {
    await rm(uploadDir, { force: true });
    await rename(backup, uploadDir);
  }
  expect(await cards.isReady()).toBe(true);
});

it('allows overlapping uploads after an autosave fetches another valid CSRF challenge', async () => {
  const first = await agent
    .get('/api/v1/auth/csrf')
    .set(host)
    .set('X-Requested-With', 'vcard');
  const second = await agent
    .get('/api/v1/auth/csrf')
    .set(host)
    .set('X-Requested-With', 'vcard');
  const bytes = await sharp({
    create: { width: 64, height: 64, channels: 3, background: '#336655' },
  })
    .png()
    .toBuffer();
  const responses = await Promise.all(
    [first.body.token, second.body.token].map((token) =>
      agent
        .post('/api/v1/assets?purpose=gallery')
        .set(host)
        .set('Origin', env.PUBLIC_BASE_URL)
        .set('X-CSRF-Token', token)
        .set('Content-Type', 'image/png')
        .send(bytes),
    ),
  );
  expect(responses.map((r) => r.status)).toEqual([201, 201]);
});

describe('Phase 4 private QR config and verified exports', () => {
  async function state(card: Card) {
    const response = await agent.get(`/api/v1/cards/${card.id}/qr`).set(host);
    expect(response.status).toBe(200);
    return qrStateSchema.parse(response.body);
  }
  async function saveDesign(card: Card, design: QrDesign) {
    const response = await change(
      `/cards/${card.id}/qr`,
      { expectedRevision: card.revision, design },
      'patch',
    );
    expect(response.status).toBe(200);
    return cardSchema.parse(
      (await agent.get(`/api/v1/cards/${card.id}`).set(host)).body,
    );
  }
  async function logo() {
    const bytes = await sharp({
      create: { width: 64, height: 64, channels: 3, background: '#225577' },
    })
      .png()
      .toBuffer();
    const token = await agent
      .get('/api/v1/auth/csrf')
      .set(host)
      .set('X-Requested-With', 'vcard');
    const r = await agent
      .post('/api/v1/assets?purpose=qr-logo')
      .set(host)
      .set('Origin', env.PUBLIC_BASE_URL)
      .set('X-CSRF-Token', token.body.token)
      .set('Content-Type', 'image/png')
      .send(bytes);
    expect(r.status).toBe(201);
    return String(r.body.id);
  }
  it('saves scoped QR styles with revision locking while retaining content and immutable payload', async () => {
    let card = await create();
    card = await save(card, 'QR identity');
    const original = structuredClone(card),
      d = emptyQrDesign();
    d.module = 'rounded';
    d.frame.kind = 'banner';
    d.frame.text = 'আমার কার্ড';
    card = await saveDesign(card, d);
    expect(card.draft.profile).toEqual(original.draft.profile);
    expect(card.publicId).toBe(original.publicId);
    expect((await state(card)).payload).toBe(original.stableUrl);
    const stale = await change(
      `/cards/${card.id}/qr`,
      { expectedRevision: original.revision, design: emptyQrDesign() },
      'patch',
    );
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('REVISION_CONFLICT');
    const preview = await change(`/cards/${card.id}/qr/preview`, {
      design: d,
      pixels: 512,
    });
    expect(preview.status).toBe(200);
    expect(preview.body.verification.passed).toBe(true);
    expect(preview.body.payload).toBe(card.stableUrl);
    expect(preview.body.svg).not.toContain('QR identity');
  });
  it('denies anonymous, missing CSRF, invalid IDs and cross-workspace QR requests', async () => {
    const card = await create();
    expect(
      (await request(app).get(`/api/v1/cards/${card.id}/qr`).set(host)).status,
    ).toBe(401);
    expect(
      (
        await agent
          .patch(`/api/v1/cards/${card.id}/qr`)
          .set(host)
          .set('Origin', env.PUBLIC_BASE_URL)
          .send({ design: emptyQrDesign(), expectedRevision: card.revision })
      ).status,
    ).toBe(403);
    const other = await cards.service.create(
      { workspaceId: randomUUID(), userId: randomUUID() },
      'unrelated QR',
    );
    for (const id of [other.id, 'not-a-uuid']) {
      expect((await agent.get(`/api/v1/cards/${id}/qr`).set(host)).status).toBe(
        404,
      );
      expect(
        (await change(`/cards/${id}/qr/preview`, { design: emptyQrDesign() }))
          .status,
      ).toBe(404);
    }
  });
  it('keeps draft and published styles separate and preserves encoded bytes across content and alias changes', async () => {
    let card = await create();
    card = await save(card, 'First QR name');
    const d = emptyQrDesign();
    d.module = 'rounded';
    card = await saveDesign(card, d);
    card = await action(card, 'publish');
    const first = await change(`/cards/${card.id}/qr/export`, {
      expectedRevision: card.revision,
      source: 'published',
      format: 'png',
      pixels: 512,
    });
    expect(first.status).toBe(200);
    card = await save(card, 'Changed QR name');
    card = await alias(card, 'qr-new-alias');
    const next = await change(`/cards/${card.id}/qr/export`, {
      expectedRevision: card.revision,
      source: 'published',
      format: 'png',
      pixels: 512,
    });
    expect(next.status).toBe(200);
    expect(Buffer.from(next.body).equals(Buffer.from(first.body))).toBe(true);
    card = await saveDesign(card, { ...d, module: 'dots' });
    let q = await state(card);
    expect(q.design.module).toBe('dots');
    expect(q.publishedDesign?.module).toBe('rounded');
    expect(JSON.stringify((await publicGet(card.publicId)).body)).not.toContain(
      'publishedDesign',
    );
    card = await action(card, 'publish');
    q = await state(card);
    expect(q.publishedDesign?.module).toBe('dots');
    const clone = await action(card, 'clone');
    expect(clone.publicId).not.toBe(card.publicId);
    expect(clone.draft.qr).toEqual(card.draft.qr);
    expect((await state(clone)).publishedDesign).toBeNull();
  });
  it('exports deterministic safe SVG/PNG/PDF with exact dimensions and attachment headers', async () => {
    const card = await create('../unsafe owner label');
    for (const format of ['svg', 'png', 'pdf'] as const) {
      const result = await change(`/cards/${card.id}/qr/export`, {
        expectedRevision: card.revision,
        format,
        pixels: 512,
        printMm: 50,
      });
      expect(result.status, format).toBe(200);
      expect(result.headers['content-type']).toMatch(
        { svg: /image\/svg\+xml/, png: /image\/png/, pdf: /application\/pdf/ }[
          format
        ]!,
      );
      expect(result.headers['content-disposition']).toBe(
        `attachment; filename="card-${card.publicId}-qr-draft.${format}"`,
      );
      expect(result.headers['cache-control']).toContain('no-store');
      expect(result.headers['x-qr-verified']).toBe('true');
      if (format === 'svg') {
        const text =
          typeof result.text === 'string'
            ? result.text
            : Buffer.from(result.body).toString('utf8');
        expect(text).toContain(card.stableUrl);
        expect(text).not.toMatch(/<script|foreignObject|unsafe owner/);
      }
      if (format === 'png')
        expect((await sharp(result.body).metadata()).width).toBe(512);
      if (format === 'pdf')
        expect(Buffer.from(result.body).subarray(0, 5).toString()).toBe(
          '%PDF-',
        );
    }
    const max = await change(`/cards/${card.id}/qr/export`, {
      expectedRevision: card.revision,
      format: 'png',
      pixels: 2048,
    });
    expect(max.status).toBe(200);
    expect((await sharp(max.body).metadata()).width).toBe(2048);
  });
  it('blocks unreadable exports, unsafe overrides and stale requests with actionable errors', async () => {
    let card = await create();
    const bad = emptyQrDesign();
    bad.foreground.color = '#ffffff';
    bad.corners.outerPaint.color = '#ffffff';
    bad.corners.eyePaint.color = '#ffffff';
    card = await saveDesign(card, bad);
    const preview = await change(`/cards/${card.id}/qr/preview`, {
      design: bad,
    });
    expect(preview.status).toBe(200);
    expect(preview.body.verification.passed).toBe(false);
    const output = await change(`/cards/${card.id}/qr/export`, {
      expectedRevision: card.revision,
      format: 'png',
    });
    expect(output.status).toBe(422);
    expect(output.body.error.code).toBe('QR_UNREADABLE');
    expect(output.body.error.message).toContain('Increase contrast');
    expect(
      (
        await change(`/cards/${card.id}/qr/export`, {
          expectedRevision: card.revision - 1,
          format: 'svg',
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await change(`/cards/${card.id}/qr/preview`, {
          design: emptyQrDesign(),
          payload: 'https://evil.test',
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await change(`/cards/${card.id}/qr/preview`, {
          design: { ...emptyQrDesign(), quietZone: 0 },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await change(`/cards/${card.id}/qr/export`, {
          expectedRevision: card.revision,
          format: 'svg',
          source: 'published',
        })
      ).status,
    ).toBe(409);
  });
  it('accepts only owned bounded custom logos and keeps their media reference private', async () => {
    let card = await create();
    const id = await logo(),
      d = emptyQrDesign();
    d.correction = 'H';
    d.logo = { kind: 'custom', assetId: id, size: 0.14, padding: 1 };
    card = await saveDesign(card, d);
    const rendered = await change(`/cards/${card.id}/qr/preview`, {
      design: d,
    });
    expect(rendered.status).toBe(200);
    expect(rendered.body.verification.passed).toBe(true);
    expect(rendered.body.svg).toContain('data:image/png;base64,');
    expect(rendered.body.svg).not.toContain(id);
    card = await save(card, 'Logo identity');
    card = await action(card, 'publish');
    expect(JSON.stringify((await publicGet(card.publicId)).body)).not.toContain(
      id,
    );
    expect(
      (
        await request(app)
          .get(`/api/v1/public/cards/${card.publicId}/assets/${id}`)
          .set(host)
      ).status,
    ).toBe(404);
    await database.connection
      .collection<{ _id: string; workspaceId: string }>('assets')
      .updateOne({ _id: id }, { $set: { workspaceId: randomUUID() } });
    expect(
      (await change(`/cards/${card.id}/qr/preview`, { design: d })).status,
    ).toBe(400);
    expect(
      (
        await change(
          `/cards/${card.id}/qr`,
          { expectedRevision: card.revision, design: d },
          'patch',
        )
      ).status,
    ).toBe(400);
  });
  it('preserves old QR defaults/public IDs through repeatable migration and old published snapshots', async () => {
    let card = await create();
    card = await save(card, 'Legacy QR');
    card = await action(card, 'publish');
    await database.connection
      .collection<{ _id: string }>('cards')
      .updateOne({ _id: card.id }, { $unset: { 'draft.qr': '' } });
    await cards.service.models.Version.collection.updateMany(
      { cardId: card.id },
      { $unset: { qr: '' } },
    );
    await migrateQr(database.connection);
    await migrateQr(database.connection);
    const q = await state(card);
    expect(q.design).toEqual(emptyQrDesign());
    expect(q.publishedDesign).toEqual(emptyQrDesign());
    expect(q.payload).toBe(card.stableUrl);
    expect(
      await database.connection
        .collection<{ _id: string }>('schema_migrations')
        .countDocuments({ _id: '004-qr-design' }),
    ).toBe(1);
  });
  it('applies a separate bounded export limiter without disabling health or ordinary owner reads', async () => {
    const cardsModule = createCardsModule(database.connection, {
      ...env,
      QR_EXPORTS_PER_MINUTE: 1,
    });
    await expect.poll(cardsModule.isReady).toBe(true);
    const auth = createAuthModule(
      database.connection,
      env,
      undefined,
      cardsModule.privateRouter,
    );
    await expect.poll(auth.isReady, { timeout: 10000 }).toBe(true);
    const limitedApp = createApp(
        database,
        pino({ level: 'silent' }),
        auth,
        cardsModule,
      ),
      client = request.agent(limitedApp);
    async function call(path: string, body: object) {
      const challenge = await client
        .get('/api/v1/auth/csrf')
        .set(host)
        .set('X-Requested-With', 'vcard');
      return client
        .post('/api/v1' + path)
        .set(host)
        .set('Origin', env.PUBLIC_BASE_URL)
        .set('X-CSRF-Token', challenge.body.token)
        .send(body);
    }
    expect((await call('/auth/login', { email, password })).status).toBe(200);
    const created = cardSchema.parse(
      (await call('/cards', { label: 'Limited QR' })).body,
    );
    const body = { expectedRevision: created.revision, format: 'png' };
    expect((await call(`/cards/${created.id}/qr/export`, body)).status).toBe(
      200,
    );
    expect((await call(`/cards/${created.id}/qr/export`, body)).status).toBe(
      429,
    );
    expect(
      (await client.get(`/api/v1/cards/${created.id}/qr`).set(host)).status,
    ).toBe(200);
    expect((await request(limitedApp).get('/api/v1/health')).status).toBe(200);
  });
});

it('blocks black-backing-only transparent designs from white-paper PDF exports', async () => {
  let card = await create();
  const design = emptyQrDesign();
  design.transparent = true;
  design.inverted = true;
  const updated = await change(
    `/cards/${card.id}/qr`,
    { expectedRevision: card.revision, design },
    'patch',
  );
  expect(updated.status).toBe(200);
  card = cardSchema.parse(
    (await agent.get(`/api/v1/cards/${card.id}`).set(host)).body,
  );
  const preview = await change(`/cards/${card.id}/qr/preview`, { design });
  expect(preview.body.verification.passed).toBe(true);
  expect(preview.body.verification.white).toBe(false);
  expect(preview.body.verification.black).toBe(true);
  const output = await change(`/cards/${card.id}/qr/export`, {
    expectedRevision: card.revision,
    format: 'pdf',
  });
  expect(output.status).toBe(422);
  expect(output.body.error.code).toBe('QR_PAPER_CONTRAST');
});
it('rejects QR reuse of an image whose original upload exceeds the logo cap', async () => {
  const card = await create(),
    id = randomUUID(),
    workspace = workspaceId;
  await database.connection
    .collection<{
      _id: string;
      schemaVersion: number;
      workspaceId: string;
      purpose: string;
      mime: string;
      width: number;
      height: number;
      size: number;
      originalSize: number;
      checksum: string;
      key: string;
      thumbnailKey: string;
      state: string;
      createdAt: Date;
    }>('assets')
    .insertOne({
      _id: id,
      schemaVersion: 1,
      workspaceId: workspace,
      purpose: 'profile',
      mime: 'image/webp',
      width: 10,
      height: 10,
      size: 100,
      originalSize: 2097153,
      checksum: 'a'.repeat(64),
      key: 'b'.repeat(48) + '.webp',
      thumbnailKey: 'b'.repeat(48) + '-thumb.webp',
      state: 'ready',
      createdAt: new Date(),
    });
  const design = emptyQrDesign();
  design.logo = { kind: 'custom', assetId: id, size: 0.14, padding: 1 };
  expect(
    (await change(`/cards/${card.id}/qr/preview`, { design })).body.error.code,
  ).toBe('QR_LOGO_TOO_LARGE');
  expect(
    (
      await change(
        `/cards/${card.id}/qr`,
        { expectedRevision: card.revision, design },
        'patch',
      )
    ).status,
  ).toBe(400);
});

describe('Phase 5 permitted contact downloads', () => {
  async function download(id: string, kind = 'cards') {
    return request(app)
      .get(`/api/v1/public/${kind}/${id}/contact.vcf`)
      .set(host);
  }
  function text(response: { text?: string; body: unknown }) {
    return (
      response.text ||
      (Buffer.isBuffer(response.body) ? response.body.toString('utf8') : '')
    ).replace(/\r\n[ \t]/g, '');
  }
  it('downloads actual UTF-8 published contact bytes with safe MIME, attachment, filename and privacy headers', async () => {
    let card = await create('Private label canary');
    const draft = card.draft;
    draft.professional.firstName = 'রহিম';
    draft.professional.lastName = 'উদ্দিন';
    draft.profile.organization = 'Example, Inc;';
    draft.profile.title = 'Director';
    draft.contacts = [
      {
        id: randomUUID(),
        kind: 'phone',
        label: 'Mobile',
        value: '1712345678',
        countryCode: '+880',
        primary: true,
        type: 'mobile',
        visible: true,
      },
      {
        id: randomUUID(),
        kind: 'email',
        label: 'Email',
        value: 'contact@example.test',
        visible: true,
      },
      {
        id: randomUUID(),
        kind: 'email',
        label: 'Hidden',
        value: 'hidden-canary@example.test',
        visible: false,
      },
    ];
    card = await save(card, 'Published নাম', {
      ...draft,
      summary: 'Line 1\nLine 2, ; \\',
    });
    card = await action(card, 'publish');
    const result = await download(card.publicId);
    expect(result.status).toBe(200);
    expect(result.headers['content-type']).toBe('text/vcard; charset=utf-8');
    expect(result.headers['content-disposition']).toBe(
      `attachment; filename="contact-${card.publicId}.vcf"`,
    );
    expect(result.headers['cache-control']).toContain('no-store');
    expect(result.headers['x-content-type-options']).toBe('nosniff');
    expect(result.headers['x-robots-tag']).toContain('noindex');
    const vcf = text(result);
    expect(vcf).toContain('N:উদ্দিন;রহিম;;;');
    expect(vcf).toContain('TEL;TYPE=CELL,PREF:+8801712345678');
    expect(vcf).toContain('EMAIL;TYPE=INTERNET:contact@example.test');
    expect(vcf).toContain('ORG:Example\\, Inc\\;');
    for (const canary of [
      ownerId,
      workspaceId,
      card.id,
      card.label,
      email,
      password,
      'hidden-canary',
      'passwordHash',
      'sessionHash',
      'expectedRevision',
      'storageKey',
    ])
      expect(vcf).not.toContain(canary);
  });
  it('keeps downloads and historical aliases on the immutable live version until republish', async () => {
    let card = await action(
      await save(await create(), 'Original published'),
      'publish',
    );
    card = await alias(card, 'contact-original');
    const before = text(await download(card.publicId));
    card = await save(card, 'Draft canary');
    card = await alias(card, 'contact-new');
    expect(text(await download(card.publicId))).toBe(before);
    expect(text(await download('contact-original', 'aliases'))).toBe(before);
    card = await action(card, 'publish');
    expect(text(await download('contact-original', 'aliases'))).toContain(
      'FN:Draft canary',
    );
    expect(text(await download(card.publicId))).toContain('FN:Draft canary');
    expect(card.stableUrl).toBe(`${env.PUBLIC_BASE_URL}/q/${card.publicId}`);
  });
  it('denies unpublished, archived, cloned and restored cards through both download paths immediately', async () => {
    let card = await create();
    expect((await download(card.publicId)).status).toBe(404);
    card = await action(await save(card, 'Visible'), 'publish');
    card = await alias(card, 'download-policy');
    const clone = await action(card, 'clone');
    expect((await download(clone.publicId)).status).toBe(404);
    for (const operation of ['unpublish', 'publish', 'archive', 'restore']) {
      card = await action(card, operation);
      if (operation === 'publish')
        expect((await download(card.publicId)).status).toBe(200);
      else
        for (const [id, kind] of [
          [card.publicId, 'cards'],
          ['download-policy', 'aliases'],
        ])
          expect((await download(id!, kind)).status).toBe(404);
    }
  });
  it('honors organization/title choices, hidden sections, and does not expose draft photos', async () => {
    let card = await create();
    const draft = card.draft;
    draft.profile.displayName = 'Name';
    draft.profile.organization = 'Organization canary';
    draft.profile.title = 'Title canary';
    draft.professional.download.include = 'title';
    card = await action(await save(card, 'Name', draft), 'publish');
    expect(text(await download(card.publicId))).toContain('TITLE:Title canary');
    expect(text(await download(card.publicId))).not.toContain(
      'Organization canary',
    );
    draft.professional.download.include = 'organization';
    card = await action(await save(card, 'Name', draft), 'publish');
    expect(text(await download(card.publicId))).toContain(
      'ORG:Organization canary',
    );
    expect(text(await download(card.publicId))).not.toContain('Title canary');
    draft.sections = draft.sections.map((s) => ({ ...s, visible: false }));
    card = await action(await save(card, 'Hidden profile', draft), 'publish');
    expect(text(await download(card.publicId))).not.toMatch(
      /Hidden profile|Organization canary|Title canary/,
    );
  });
  it('embeds only an opted-in permitted avatar as a bounded metadata-free JPEG', async () => {
    const csrf = await agent
      .get('/api/v1/auth/csrf')
      .set(host)
      .set('X-Requested-With', 'vcard');
    const upload = await agent
      .post('/api/v1/assets?purpose=profile')
      .set(host)
      .set('Origin', env.PUBLIC_BASE_URL)
      .set('X-CSRF-Token', csrf.body.token)
      .set('Content-Type', 'image/png')
      .send(
        await sharp({
          create: {
            width: 600,
            height: 400,
            channels: 3,
            background: '#246844',
          },
        })
          .png()
          .toBuffer(),
      );
    expect(upload.status).toBe(201);
    let card = await create();
    card.draft.profile.displayName = 'Photo';
    card.draft.professional.media.avatar = upload.body.id;
    card.draft.professional.download.includePhoto = true;
    card = await action(await save(card, 'Photo', card.draft), 'publish');
    const result = text(await download(card.publicId));
    const encoded = result.match(/PHOTO;ENCODING=b;TYPE=JPEG:([^\r]+)/)?.[1];
    expect(encoded).toBeTruthy();
    const image = Buffer.from(encoded!, 'base64');
    expect(image.length).toBeLessThanOrEqual(65536);
    const metadata = await sharp(image).metadata();
    expect(metadata.format).toBe('jpeg');
    expect(metadata.width).toBeLessThanOrEqual(256);
    expect(metadata.exif).toBeUndefined();
    card.draft.professional.download.includePhoto = false;
    card = await action(await save(card, 'Photo', card.draft), 'publish');
    expect(text(await download(card.publicId))).not.toContain('PHOTO;');
    card = await action(card, 'unpublish');
    expect((await download(card.publicId)).status).toBe(404);
  });
  it('rejects unknown/invalid/private identifiers and untrusted hosts and bounds contact requests', async () => {
    const card = await action(
      await save(await create(), 'Rate test'),
      'publish',
    );
    for (const id of [card.id, 'invalid', 'unknownunknownunknownxx'])
      expect((await download(id)).status).toBe(404);
    expect(
      (
        await request(app)
          .get(`/api/v1/public/cards/${card.publicId}/contact.vcf`)
          .set('Host', 'evil.example')
      ).status,
    ).toBe(404);
    for (let i = 0; i < 27; i++)
      expect((await download(card.publicId)).status).toBe(200);
    expect((await download(card.publicId)).status).toBe(429);
    expect((await request(app).get('/api/v1/health')).status).toBe(200);
  });
});
