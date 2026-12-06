import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import request from 'supertest';
import { pino } from 'pino';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import sharp from 'sharp';
import {
  cardSchema,
  ownerSchema,
  parseEnvironment,
  policyInputSchema,
} from '@vcard/contracts';
import { createMongoDatabase } from '../src/database.js';
import { createAuthModule } from '../src/auth/router.js';
import { authModels, migrateAuth } from '../src/auth/models.js';
import { bootstrapOwner, recoverAccount } from '../src/auth/admin.js';
import { digest, verifyPassword } from '../src/auth/password.js';
import { createCardsModule } from '../src/cards/router.js';
import { createApp } from '../src/app.js';
let mongo: MongoMemoryReplSet,
  database: ReturnType<typeof createMongoDatabase>,
  app: ReturnType<typeof createApp>,
  directory: string;
const env = parseEnvironment({
  NODE_ENV: 'test',
  PUBLIC_BASE_URL: 'http://localhost:3000',
  INTERNAL_API_URL: 'http://127.0.0.1:4000',
  MONGODB_URI: 'mongodb://127.0.0.1:1/unused',
});
const host = { Host: '127.0.0.1:4000' },
  password = 'generated registration fixture password';
type Agent = ReturnType<typeof request.agent>;
const input = (email: string) => ({
  email,
  password,
  displayName: 'Registration fixture',
  workspaceName: 'Private workspace',
});
async function csrf(agent: Agent) {
  const r = await agent
    .get('/api/v1/auth/csrf')
    .set(host)
    .set('X-Requested-With', 'vcard');
  expect(r.status).toBe(200);
  return r.body.token as string;
}
async function change(
  agent: Agent,
  path: string,
  body: object = {},
  method: 'post' | 'patch' = 'post',
) {
  const token = await csrf(agent);
  return agent[method]('/api/v1' + path)
    .set(host)
    .set('Origin', env.PUBLIC_BASE_URL)
    .set('X-CSRF-Token', token)
    .send(body);
}
async function register(email: string) {
  const agent = request.agent(app);
  const response = await change(agent, '/auth/register', input(email));
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  return { agent, response };
}
beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'vcard-registration-media-'));
  mongo = await MongoMemoryReplSet.create({
    binary: { version: '8.0.17' },
    replSet: { count: 1 },
  });
  database = createMongoDatabase(mongo.getUri('vcard_registration_disposable'));
  await database.connection.asPromise();
  await migrateAuth(database.connection, authModels(database.connection));
});
afterAll(async () => {
  await database?.close();
  await mongo?.stop();
  if (directory) await rm(directory, { recursive: true, force: true });
});
beforeEach(async () => {
  for (const collection of await database.connection
    .db!.listCollections()
    .toArray())
    if (collection.name !== 'schema_migrations')
      await database.connection.db!.collection(collection.name).deleteMany({});
  const config = { ...env, UPLOAD_DIR: directory };
  const cards = createCardsModule(database.connection, config);
  const auth = createAuthModule(
    database.connection,
    config,
    undefined,
    cards.privateRouter,
  );
  await expect
    .poll(async () => (await cards.isReady()) && (await auth.isReady()), {
      timeout: 10000,
    })
    .toBe(true);
  app = createApp(database, pino({ level: 'silent' }), auth, cards);
});
it('registers a normalized account, private workspace, hashed session and scoped audit atomically', async () => {
  const { agent, response } = await register('  FIRST@EXAMPLE.TEST  '),
    models = authModels(database.connection);
  expect(ownerSchema.safeParse(response.body).success).toBe(true);
  expect(response.body.account.email).toBe('first@example.test');
  const user = (await models.User.findOne().lean())!;
  expect(user.instanceKey).toBeUndefined();
  expect(user.workspace.ownerUserId).toBe(user._id);
  expect(await verifyPassword(password, user.passwordHash)).toBe(true);
  const cookie = (response.headers['set-cookie'] as unknown as string[]).find(
    (v) => v.startsWith('vcard_session='),
  )!;
  expect(cookie).toContain('HttpOnly');
  expect(cookie).toContain('SameSite=Lax');
  const token = cookie.split(';')[0]!.split('=')[1]!;
  expect((await models.Session.findOne().lean())?._id).toBe(digest(token));
  expect(JSON.stringify(response.body)).not.toMatch(
    /passwordHash|sessionVersion|instanceKey/,
  );
  expect(
    await models.Audit.countDocuments({ workspaceId: user.workspace.id }),
  ).toBe(2);
  expect((await agent.get('/api/v1/auth/me').set(host)).status).toBe(200);
  expect(
    (await change(agent, '/auth/register', input('another@example.test')))
      .status,
  ).toBe(409);
  expect(await models.User.countDocuments()).toBe(1);
});
it('keeps independently registered cards, settings, assets, reports and history private', async () => {
  const a = await register('first@example.test'),
    b = await register('second@example.test');
  expect(a.response.body.workspace.id).not.toBe(b.response.body.workspace.id);
  const created = await change(a.agent, '/cards', {
    label: 'First private card',
  });
  expect(created.status).toBe(201);
  const card = cardSchema.parse(created.body);
  expect((await b.agent.get(`/api/v1/cards/${card.id}`).set(host)).status).toBe(
    404,
  );
  expect(
    (
      await change(b.agent, `/cards/${card.id}/archive`, {
        expectedRevision: card.revision,
      })
    ).status,
  ).toBe(404);
  expect(
    (
      await b.agent
        .get(`/api/v1/workspace/${a.response.body.workspace.id}`)
        .set(host)
    ).status,
  ).toBe(404);
  expect(
    (await b.agent.get('/api/v1/cards').set(host)).body.items,
  ).toHaveLength(0);
  expect(
    JSON.stringify(
      (await b.agent.get('/api/v1/analytics/overview').set(host)).body,
    ),
  ).not.toContain(card.id);
  const folder = await change(a.agent, '/folders', { name: 'Private folder' });
  expect(folder.status).toBe(201);
  expect(
    (await b.agent.get('/api/v1/folders').set(host)).body.items,
  ).toHaveLength(0);
  const image = await sharp({
    create: { width: 32, height: 32, channels: 3, background: '#2459dc' },
  })
    .png()
    .toBuffer();
  const asset = await a.agent
    .post('/api/v1/assets?purpose=profile')
    .set(host)
    .set('Origin', env.PUBLIC_BASE_URL)
    .set('X-CSRF-Token', await csrf(a.agent))
    .set('Content-Type', 'image/png')
    .send(image);
  expect(asset.status).toBe(201);
  expect(
    (await b.agent.get('/api/v1/assets/' + asset.body.id).set(host)).status,
  ).toBe(404);
  const events = await b.agent.get('/api/v1/audit-events').set(host);
  expect(events.status).toBe(200);
  expect(events.body.items).toHaveLength(2);
  expect(
    events.body.items.every((e: { action: string }) =>
      ['auth.register', 'auth.login.success'].includes(e.action),
    ),
  ).toBe(true);
  expect(
    (await a.agent.get('/api/v1/cards/' + card.id).set(host)).body.label,
  ).toBe('First private card');
});
it('rejects missing/cross-origin CSRF, weak passwords and client-controlled ownership', async () => {
  const agent = request.agent(app);
  expect(
    (
      await agent
        .post('/api/v1/auth/register')
        .set(host)
        .send(input('a@example.test'))
    ).status,
  ).toBe(403);
  expect(
    (
      await agent
        .post('/api/v1/auth/register')
        .set(host)
        .set('Origin', 'https://attacker.test')
        .set('X-CSRF-Token', await csrf(agent))
        .send(input('a@example.test'))
    ).status,
  ).toBe(403);
  for (const extra of [
    { password: 'short' },
    { workspaceId: 'injected' },
    { instanceKey: 'owner' },
    { role: 'admin' },
    { email: { $ne: null } },
  ])
    expect(
      (
        await change(agent, '/auth/register', {
          ...input('a@example.test'),
          ...extra,
        })
      ).status,
    ).toBe(400);
  expect(await authModels(database.connection).User.countDocuments()).toBe(0);
});
it('serializes duplicate-email races without overwriting accounts or leaving partial records', async () => {
  const first = request.agent(app),
    second = request.agent(app);
  const responses = await Promise.all([
    change(first, '/auth/register', input('race@example.test')),
    change(second, '/auth/register', input('RACE@example.test')),
  ]);
  expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
  const models = authModels(database.connection);
  expect(await models.User.countDocuments()).toBe(1);
  expect(await models.Session.countDocuments()).toBe(1);
  expect(await models.Audit.countDocuments()).toBe(2);
});
it('consumes a registration challenge only once under concurrent different-account requests', async () => {
  const agent = request.agent(app),
    token = await csrf(agent);
  const submit = (email: string) =>
    agent
      .post('/api/v1/auth/register')
      .set(host)
      .set('Origin', env.PUBLIC_BASE_URL)
      .set('X-CSRF-Token', token)
      .send(input(email));
  const responses = await Promise.all([
    submit('one@example.test'),
    submit('two@example.test'),
  ]);
  expect(responses.map((r) => r.status).sort()).toEqual([201, 403]);
  const models = authModels(database.connection);
  expect(await models.User.countDocuments()).toBe(1);
  expect(await models.Session.countDocuments()).toBe(1);
});
it('rolls back account and session creation when the transactional audit write fails', async () => {
  const models = authModels(database.connection);
  const failure = vi
    .spyOn(models.Audit, 'create')
    .mockImplementationOnce(async () => {
      throw new Error('Disposable audit failure');
    });
  try {
    const response = await change(
      request.agent(app),
      '/auth/register',
      input('rollback@example.test'),
    );
    expect(response.status).toBe(500);
    expect(await models.User.countDocuments()).toBe(0);
    expect(await models.Session.countDocuments()).toBe(0);
    expect(await models.Audit.countDocuments()).toBe(0);
    expect(response.headers['set-cookie']).toBeUndefined();
  } finally {
    failure.mockRestore();
  }
});
it('registered users can sign out and sign back in, and administrative recovery affects only that account', async () => {
  const a = await register('recover@example.test'),
    b = await register('other@example.test');
  expect((await change(a.agent, '/auth/logout')).status).toBe(204);
  expect((await a.agent.get('/api/v1/auth/me').set(host)).status).toBe(401);
  expect(
    (
      await change(a.agent, '/auth/login', {
        email: 'RECOVER@example.test',
        password,
      })
    ).status,
  ).toBe(200);
  const next = 'replacement registration fixture password';
  await recoverAccount(
    authModels(database.connection),
    'recover@example.test',
    next,
  );
  expect((await a.agent.get('/api/v1/auth/me').set(host)).status).toBe(401);
  expect((await b.agent.get('/api/v1/auth/me').set(host)).status).toBe(200);
  expect(
    (
      await change(a.agent, '/auth/login', {
        email: 'recover@example.test',
        password: next,
      })
    ).status,
  ).toBe(200);
  expect(
    (await a.agent.get('/api/v1/audit-events').set(host)).body.items.some(
      (e: { action: string }) => e.action === 'account.recovery',
    ),
  ).toBe(true);
});
it('preserves the bootstrap owner and does not write unknown login failures into another workspace', async () => {
  const models = authModels(database.connection);
  await bootstrapOwner(
    models,
    { ...input('operator@example.test'), workspaceName: 'Legacy owner' },
    env,
  );
  const count = await models.Audit.countDocuments();
  const registered = await register('customer@example.test');
  expect(await models.User.countDocuments()).toBe(2);
  expect(
    (await models.User.findOne({ instanceKey: 'owner' }).lean())
      ?.normalizedEmail,
  ).toBe('operator@example.test');
  expect(
    (
      await change(request.agent(app), '/auth/login', {
        email: 'unknown@example.test',
        password,
      })
    ).status,
  ).toBe(401);
  expect(await models.Audit.countDocuments()).toBe(count + 2);
  expect((await registered.agent.get('/api/v1/auth/me').set(host)).status).toBe(
    200,
  );
});
it('allows a signed-in person to unlock another workspace card while retaining own-card and bot exclusions', async () => {
  const a = await register('publisher@example.test'),
    b = await register('visitor@example.test');
  let card = cardSchema.parse(
    (await change(a.agent, '/cards', { label: 'Protected card' })).body,
  );
  card.draft.profile.displayName = 'Protected public fixture';
  card = cardSchema.parse(
    (
      await change(
        a.agent,
        `/cards/${card.id}/draft`,
        {
          expectedRevision: card.revision,
          label: card.label,
          draft: card.draft,
        },
        'patch',
      )
    ).body,
  );
  card = cardSchema.parse(
    (
      await change(a.agent, `/cards/${card.id}/publish`, {
        expectedRevision: card.revision,
      })
    ).body,
  );
  const p = (await a.agent.get(`/api/v1/cards/${card.id}/policy`).set(host))
    .body;
  const body = policyInputSchema.parse({
    expectedRevision: p.revision,
    enabled: p.enabled,
    timezone: p.timezone,
    startsLocal: p.startsLocal,
    endsLocal: p.endsLocal,
    tracking: p.tracking,
    passwordAction: 'set',
    password,
    scanLimit: 2,
    confirmLimitChange: true,
  });
  expect(
    (await change(a.agent, `/cards/${card.id}/policy`, body, 'patch')).status,
  ).toBe(200);
  const pub = `/api/v1/public/cards/${card.publicId}`;
  const post = (agent: Agent, path: string, data: object) =>
    agent
      .post(pub + '/' + path)
      .set(host)
      .set('Origin', env.PUBLIC_BASE_URL)
      .set('User-Agent', 'Mozilla/5.0 Chrome/140 Safari/537.36')
      .send(data);
  expect((await b.agent.get(pub).set(host)).status).toBe(401);
  expect((await post(b.agent, 'session', {})).status).toBe(200);
  expect((await post(b.agent, 'unlock', { password })).status).toBe(200);
  expect(
    (await post(b.agent, 'activate', { path: '/q/' + card.publicId })).status,
  ).toBe(200);
  expect((await b.agent.get(pub).set(host)).status).toBe(200);
  expect((await post(a.agent, 'session', {})).status).toBe(200);
  expect(
    (await post(a.agent, 'activate', { path: '/q/' + card.publicId })).status,
  ).toBe(403);
});
it('bounds public registration attempts before hashing or creating accounts', async () => {
  const agent = request.agent(app);
  for (let n = 0; n < 20; n++)
    expect(
      (
        await change(agent, '/auth/register', {
          ...input('rate@example.test'),
          displayName: '',
        })
      ).status,
    ).toBe(400);
  const r = await change(agent, '/auth/register', input('rate@example.test'));
  expect(r.status).toBe(429);
  expect(r.headers['retry-after']).toBe('60');
  expect(await authModels(database.connection).User.countDocuments()).toBe(0);
});
