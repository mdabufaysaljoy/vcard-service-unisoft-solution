import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { pino } from 'pino';
import {
  parseEnvironment,
  apiErrorSchema,
  ownerSchema,
  auditResponseSchema,
} from '@vcard/contracts';
import { createMongoDatabase } from '../src/database.js';
import { authModels, migrateAuth } from '../src/auth/models.js';
import { bootstrapOwner, recoverOwner } from '../src/auth/admin.js';
import { createAuthModule } from '../src/auth/router.js';
import { digest, hashPassword, verifyPassword } from '../src/auth/password.js';
import { createApp } from '../src/app.js';

const env = parseEnvironment({
  NODE_ENV: 'test',
  PUBLIC_BASE_URL: 'http://localhost:3000',
  INTERNAL_API_URL: 'http://127.0.0.1:4000',
  MONGODB_URI: 'mongodb://127.0.0.1:1/unused',
  SESSION_TTL: '600',
  SESSION_IDLE_TTL: '60',
});
const email = 'owner@example.test';
const password = 'a generated test password only';
let mongo: MongoMemoryServer;
let database: ReturnType<typeof createMongoDatabase>;
let models: ReturnType<typeof authModels>;
let now = new Date();
let app: ReturnType<typeof createApp>;
let cachedHash: string;
const host = { Host: '127.0.0.1:4000' };
type Agent = ReturnType<typeof request.agent>;
async function csrf(agent: Agent) {
  const response = await agent
    .get('/api/v1/auth/csrf')
    .set(host)
    .set('X-Requested-With', 'vcard');
  expect(response.status).toBe(200);
  return response.body.token as string;
}
async function login(
  agent: Agent,
  inputEmail = email,
  inputPassword = password,
) {
  const token = await csrf(agent);
  return agent
    .post('/api/v1/auth/login')
    .set(host)
    .set('Origin', env.PUBLIC_BASE_URL)
    .set('X-CSRF-Token', token)
    .send({ email: inputEmail, password: inputPassword });
}
async function mutation(
  agent: Agent,
  path: string,
  body = {},
  method: 'post' | 'patch' = 'post',
) {
  const token = await csrf(agent);
  return agent[method](`/api/v1${path}`)
    .set(host)
    .set('Origin', env.PUBLIC_BASE_URL)
    .set('X-CSRF-Token', token)
    .send(body);
}
function sessionCookie(response: request.Response): string {
  const values = response.headers['set-cookie'] as unknown as string[];
  return (
    values.find((value) => value.startsWith('vcard_session='))?.split(';')[0] ??
    ''
  );
}
beforeAll(async () => {
  mongo = await MongoMemoryServer.create({ binary: { version: '8.0.17' } });
  database = createMongoDatabase(mongo.getUri('vcard_auth_disposable'));
  await database.connection.asPromise();
  models = authModels(database.connection);
  await migrateAuth(database.connection, models);
  cachedHash = await hashPassword(password);
});
afterAll(async () => {
  await database?.close();
  await mongo?.stop();
});
beforeEach(async () => {
  await Promise.all([
    models.User.deleteMany({}),
    models.Session.deleteMany({}),
    models.Csrf.deleteMany({}),
    models.Audit.deleteMany({}),
  ]);
  now = new Date();
  const id = randomUUID();
  await models.User.create({
    _id: id,
    instanceKey: 'owner',
    schemaVersion: 1,
    normalizedEmail: email,
    passwordHash: cachedHash,
    displayName: 'Test Owner',
    status: 'active',
    sessionVersion: 0,
    workspace: {
      id: randomUUID(),
      ownerUserId: id,
      role: 'owner',
      name: 'Test workspace',
      appName: env.APP_NAME,
      locale: 'en',
      timezone: 'Asia/Dhaka',
    },
    createdAt: now,
    updatedAt: now,
  });
  const auth = createAuthModule(database.connection, env, { now: () => now });
  await expect.poll(auth.isReady).toBe(true);
  app = createApp(database, pino({ level: 'silent' }), auth);
});
describe('owner authentication and scope', () => {
  it('denies anonymous management access and exposes no social login or HTTP setup', async () => {
    for (const path of [
      '/auth/me',
      '/workspace',
      '/account',
      '/audit-events',
      '/auth/sessions',
      '/cards',
    ])
      expect((await request(app).get(`/api/v1${path}`).set(host)).status).toBe(
        401,
      );
    const agent = request.agent(app);
    expect((await login(agent)).status).toBe(200);
    for (const path of ['/auth/register', '/auth/google', '/setup', '/cards'])
      expect((await agent.get(`/api/v1${path}`).set(host)).status).toBe(404);
  });
  it('normalizes email, stores only hashed opaque sessions and revokes logout tokens', async () => {
    const agent = request.agent(app);
    const response = await login(agent, '  OWNER@EXAMPLE.TEST  ');
    expect(response.status).toBe(200);
    expect(ownerSchema.safeParse(response.body).success).toBe(true);
    const cookie = sessionCookie(response);
    expect(cookie).toMatch(/^vcard_session=[A-Za-z0-9_-]{43}$/);
    const set = (response.headers['set-cookie'] as unknown as string[]).find(
      (value) => value.startsWith('vcard_session='),
    );
    expect(set).toContain('HttpOnly');
    expect(set).toContain('SameSite=Lax');
    expect(set).toContain('Path=/');
    expect(set).not.toContain('Domain=');
    const session = await models.Session.findOne().lean();
    expect(session?._id).toBe(digest(cookie.split('=')[1]!));
    expect(JSON.stringify(session)).not.toContain(cookie.split('=')[1]);
    expect((await agent.get('/api/v1/auth/me').set(host)).status).toBe(200);
    expect((await mutation(agent, '/auth/logout')).status).toBe(204);
    expect(
      (
        await request(app)
          .get('/api/v1/auth/me')
          .set(host)
          .set('Cookie', cookie)
      ).status,
    ).toBe(401);
  });
  it('uses generic invalid-login errors for wrong password, absent email and injection input', async () => {
    const agent = request.agent(app);
    const wrong = await login(agent, email, 'incorrect');
    const unknown = await login(agent, 'absent@example.test', 'incorrect');
    expect(wrong.status).toBe(401);
    expect(unknown.body.error).toEqual(wrong.body.error);
    const token = await csrf(agent);
    const injected = await agent
      .post('/api/v1/auth/login')
      .set(host)
      .set('Origin', env.PUBLIC_BASE_URL)
      .set('X-CSRF-Token', token)
      .send({ email: { $ne: null }, password: { $ne: null } });
    expect(injected.status).toBe(401);
    expect(injected.body.error).toEqual(wrong.body.error);
    expect(await models.Session.countDocuments()).toBe(0);
  });
  it('rotates on login and rejects the previous session', async () => {
    const agent = request.agent(app);
    const first = sessionCookie(await login(agent));
    const second = sessionCookie(await login(agent));
    expect(second).not.toBe(first);
    expect(
      (await request(app).get('/api/v1/auth/me').set(host).set('Cookie', first))
        .status,
    ).toBe(401);
    expect((await agent.get('/api/v1/auth/me').set(host)).status).toBe(200);
  });
  it('requires same-origin, session-bound unexpired CSRF tokens including login and logout', async () => {
    const agent = request.agent(app);
    expect(
      (
        await agent
          .post('/api/v1/auth/login')
          .set(host)
          .send({ email, password })
      ).status,
    ).toBe(403);
    const token = await csrf(agent);
    expect(
      (
        await agent
          .post('/api/v1/auth/login')
          .set(host)
          .set('Origin', 'https://evil.example')
          .set('X-CSRF-Token', token)
          .send({ email, password })
      ).status,
    ).toBe(403);
    now = new Date(now.getTime() + 20 * 60000);
    expect(
      (
        await agent
          .post('/api/v1/auth/login')
          .set(host)
          .set('Origin', env.PUBLIC_BASE_URL)
          .set('X-CSRF-Token', token)
          .send({ email, password })
      ).status,
    ).toBe(403);
    const signedIn = await login(agent);
    expect(signedIn.status).toBe(200);
    const authenticatedCookie = sessionCookie(signedIn);
    expect(
      (
        await agent
          .post('/api/v1/auth/logout')
          .set(host)
          .set('Origin', env.PUBLIC_BASE_URL)
          .send({})
      ).status,
    ).toBe(403);
    const ownToken = await csrf(agent);
    const other = request.agent(app);
    const otherToken = await csrf(other);
    // Even a matching cookie/header pair from another context cannot bind to this session.
    expect(
      (
        await request(app)
          .post('/api/v1/auth/logout')
          .set(host)
          .set('Origin', env.PUBLIC_BASE_URL)
          .set('Cookie', `${authenticatedCookie}; vcard_csrf=${otherToken}`)
          .set('X-CSRF-Token', otherToken)
          .send({})
      ).status,
    ).toBe(403);
    expect(
      (
        await agent
          .post('/api/v1/auth/logout')
          .set(host)
          .set('Origin', env.PUBLIC_BASE_URL)
          .set('X-CSRF-Token', otherToken)
          .send({})
      ).status,
    ).toBe(403);
    expect(
      (
        await agent
          .post('/api/v1/auth/logout')
          .set(host)
          .set('Origin', env.PUBLIC_BASE_URL)
          .set('X-CSRF-Token', ownToken)
          .set('Sec-Fetch-Site', 'cross-site')
          .send({})
      ).status,
    ).toBe(403);
  });
  it('enforces idle and absolute expiry at request time independently of TTL cleanup', async () => {
    const agent = request.agent(app);
    const first = sessionCookie(await login(agent));
    now = new Date(now.getTime() + 60000);
    expect(
      (await request(app).get('/api/v1/auth/me').set(host).set('Cookie', first))
        .status,
    ).toBe(401);
    expect(
      await models.Session.exists({ _id: digest(first.split('=')[1]!) }),
    ).toBeTruthy();
    const second = sessionCookie(await login(agent));
    for (let i = 0; i < 19; i++) {
      now = new Date(now.getTime() + 30000);
      expect(
        (
          await request(app)
            .get('/api/v1/auth/me')
            .set(host)
            .set('Cookie', second)
        ).status,
      ).toBe(200);
    }
    now = new Date(now.getTime() + 30000);
    expect(
      (
        await request(app)
          .get('/api/v1/auth/me')
          .set(host)
          .set('Cookie', second)
      ).status,
    ).toBe(401);
  });
  it('persists sessions across API recreation and rejects revoked epochs', async () => {
    const agent = request.agent(app);
    const cookie = sessionCookie(await login(agent));
    const restarted = createAuthModule(database.connection, env, {
      now: () => now,
    });
    await expect.poll(restarted.isReady).toBe(true);
    const otherApp = createApp(database, pino({ level: 'silent' }), restarted);
    expect(
      (
        await request(otherApp)
          .get('/api/v1/auth/me')
          .set(host)
          .set('Cookie', cookie)
      ).status,
    ).toBe(200);
    expect((await mutation(agent, '/auth/revoke-sessions')).status).toBe(204);
    expect(
      (
        await request(otherApp)
          .get('/api/v1/auth/me')
          .set(host)
          .set('Cookie', cookie)
      ).status,
    ).toBe(401);
  });
  it('verifies current password, rotates after password change and invalidates every old session', async () => {
    const agent = request.agent(app);
    const secondAgent = request.agent(app);
    const first = sessionCookie(await login(agent));
    const second = sessionCookie(await login(secondAgent));
    const replacement = 'a different generated test password';
    expect(
      (
        await mutation(agent, '/account/password', {
          currentPassword: 'wrong',
          newPassword: replacement,
        })
      ).status,
    ).toBe(400);
    const response = await mutation(agent, '/account/password', {
      currentPassword: password,
      newPassword: replacement,
    });
    expect(response.status).toBe(204);
    const rotated = sessionCookie(response);
    expect(rotated).not.toBe(first);
    for (const cookie of [first, second])
      expect(
        (
          await request(app)
            .get('/api/v1/auth/me')
            .set(host)
            .set('Cookie', cookie)
        ).status,
      ).toBe(401);
    expect((await agent.get('/api/v1/auth/me').set(host)).status).toBe(200);
    expect((await login(secondAgent, email, password)).status).toBe(401);
    expect((await login(secondAgent, email, replacement)).status).toBe(200);
    expect(
      await verifyPassword(
        replacement,
        (await models.User.findOne().lean())!.passwordHash,
      ),
    ).toBe(true);
  });
  it('scopes workspace lookups, updates, sessions and paginated audit history to ownership', async () => {
    const id = randomUUID();
    const workspaceId = randomUUID();
    await models.User.create({
      _id: id,
      schemaVersion: 1,
      normalizedEmail: 'other@example.test',
      passwordHash: cachedHash,
      displayName: 'Other test owner',
      status: 'active',
      sessionVersion: 0,
      workspace: {
        id: workspaceId,
        ownerUserId: id,
        role: 'owner',
        name: 'Unrelated private workspace',
        appName: 'Test',
        locale: 'en',
        timezone: 'UTC',
      },
      createdAt: now,
      updatedAt: now,
    });
    await models.Audit.create({
      _id: randomUUID(),
      schemaVersion: 1,
      workspaceId,
      userId: id,
      action: 'account.update',
      occurredAt: now,
    });
    const agent = request.agent(app);
    expect((await login(agent)).status).toBe(200);
    const otherAgent = request.agent(app);
    expect((await login(otherAgent, 'other@example.test')).status).toBe(200);
    expect(
      (await login(otherAgent, 'other@example.test', 'wrong')).status,
    ).toBe(401);
    expect(
      (await agent.get(`/api/v1/workspace/${workspaceId}`).set(host)).status,
    ).toBe(404);
    const attack = await mutation(
      agent,
      '/workspace',
      {
        id: workspaceId,
        name: 'Stolen',
        appName: 'Test',
        locale: 'en',
        timezone: 'UTC',
      },
      'patch',
    );
    expect(attack.status).toBe(400);
    expect((await models.User.findById(id).lean())!.workspace.name).toBe(
      'Unrelated private workspace',
    );
    const events = await agent
      .get('/api/v1/audit-events?page=1&pageSize=1')
      .set(host);
    expect(events.status).toBe(200);
    expect(auditResponseSchema.safeParse(events.body).success).toBe(true);
    expect(events.body.total).toBe(1);
    expect(
      (await agent.get('/api/v1/audit-events?pageSize=101').set(host)).status,
    ).toBe(400);
    expect(
      (await agent.get('/api/v1/auth/sessions').set(host)).body.items,
    ).toHaveLength(1);
    expect(JSON.stringify(events.body)).not.toContain(workspaceId);
  });
  it('updates account and workspace settings with strict validation and safe security events', async () => {
    const agent = request.agent(app);
    expect((await login(agent)).status).toBe(200);
    expect(
      (
        await mutation(
          agent,
          '/account',
          {
            email: 'Changed@Example.Test',
            displayName: 'Updated owner',
            currentPassword: 'wrong',
          },
          'patch',
        )
      ).status,
    ).toBe(400);
    const account = await mutation(
      agent,
      '/account',
      {
        email: 'Changed@Example.Test',
        displayName: 'Updated owner',
        currentPassword: password,
      },
      'patch',
    );
    expect(account.status).toBe(200);
    expect(account.body.account.email).toBe('changed@example.test');
    const prefs = {
      name: 'Updated workspace',
      appName: 'Private cards',
      locale: 'bn',
      timezone: 'Asia/Dhaka',
    };
    expect(
      (
        await mutation(
          agent,
          '/workspace',
          { ...prefs, timezone: 'invalid' },
          'patch',
        )
      ).status,
    ).toBe(400);
    expect((await mutation(agent, '/workspace', prefs, 'patch')).status).toBe(
      200,
    );
    const events = await agent.get('/api/v1/audit-events').set(host);
    const serialized = JSON.stringify(events.body);
    expect(
      events.body.items.map((item: { action: string }) => item.action),
    ).toContain('account.update');
    for (const secret of [
      password,
      'passwordHash',
      'sessionVersion',
      'normalizedEmail',
      'changed@example.test',
    ])
      expect(serialized).not.toContain(secret);
  });
  it('limits repeated attempts by normalized email and ignores spoofed forwarded IP', async () => {
    const agent = request.agent(app);
    for (let i = 0; i < 10; i++)
      expect(
        (await login(agent, i % 2 ? ' OWNER@EXAMPLE.TEST ' : email, 'wrong'))
          .status,
      ).toBe(401);
    const token = await csrf(agent);
    const limited = await agent
      .post('/api/v1/auth/login')
      .set(host)
      .set('Origin', env.PUBLIC_BASE_URL)
      .set('X-CSRF-Token', token)
      .set('X-Forwarded-For', '203.0.113.7')
      .send({ email, password });
    expect(limited.status).toBe(429);
    expect(apiErrorSchema.safeParse(limited.body).success).toBe(true);
    expect(limited.headers['retry-after']).toBeTruthy();
  });
  it('rejects untrusted hosts and cookies never contain secrets in API projections', async () => {
    expect(
      (
        await request(app)
          .get('/api/v1/auth/csrf')
          .set('Host', 'evil.example')
          .set('X-Requested-With', 'vcard')
      ).status,
    ).toBe(403);
    const agent = request.agent(app);
    const response = await login(agent);
    for (const path of [
      '/auth/me',
      '/workspace',
      '/auth/sessions',
      '/audit-events',
    ]) {
      const result = await agent.get(`/api/v1${path}`).set(host);
      expect(result.status).toBe(200);
      for (const value of [
        cachedHash,
        password,
        sessionCookie(response).split('=')[1]!,
        'passwordHash',
        'sessionVersion',
        'userId',
      ])
        expect(JSON.stringify(result.body)).not.toContain(value);
    }
  });
  it('paginates security history deterministically without losing ownership scope', async () => {
    const agent = request.agent(app);
    expect((await login(agent)).status).toBe(200);
    const owner = (await models.User.findOne({ instanceKey: 'owner' }).lean())!;
    await models.Audit.insertMany(
      Array.from({ length: 30 }, (_, index) => ({
        _id: randomUUID(),
        schemaVersion: 1,
        userId: owner._id,
        workspaceId: owner.workspace.id,
        action: 'workspace.update',
        occurredAt: new Date(now.getTime() - index * 1000),
      })),
    );
    const first = await agent
      .get('/api/v1/audit-events?page=1&pageSize=20')
      .set(host);
    const second = await agent
      .get('/api/v1/audit-events?page=2&pageSize=20')
      .set(host);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    const pageOne = auditResponseSchema.parse(first.body);
    const pageTwo = auditResponseSchema.parse(second.body);
    expect(pageOne.total).toBe(31);
    expect(pageOne.items).toHaveLength(20);
    expect(pageTwo.items).toHaveLength(11);
    expect(
      new Set([...pageOne.items, ...pageTwo.items].map((item) => item.id)).size,
    ).toBe(31);
  });
  it('rejects a session scoped to another workspace or a mismatched owner membership', async () => {
    const agent = request.agent(app);
    const response = await login(agent);
    expect(response.status).toBe(200);
    const original = (await models.Session.findOne().lean())!;
    await models.Session.updateOne(
      { _id: original._id },
      { $set: { workspaceId: randomUUID() } },
    );
    expect((await agent.get('/api/v1/auth/me').set(host)).status).toBe(401);
    await models.Session.updateOne(
      { _id: original._id },
      { $set: { workspaceId: original.workspaceId } },
    );
    await models.User.updateOne(
      { _id: original.userId },
      { $set: { 'workspace.ownerUserId': randomUUID() } },
    );
    expect((await agent.get('/api/v1/auth/me').set(host)).status).toBe(401);
  });
  it('keeps one complete owner/workspace under concurrent bootstrap', async () => {
    await models.User.deleteMany({});
    const input = {
      email,
      password,
      displayName: 'Concurrent test owner',
      workspaceName: 'Concurrent workspace',
    };
    const results = await Promise.all([
      bootstrapOwner(models, input, env),
      bootstrapOwner(models, input, env),
    ]);
    expect(results.filter((item) => item.created)).toHaveLength(1);
    expect(await models.User.countDocuments()).toBe(1);
    const owner = (await models.User.findOne().lean())!;
    expect(owner.workspace.ownerUserId).toBe(owner._id);
    expect(
      await models.Audit.countDocuments({ action: 'owner.bootstrap' }),
    ).toBe(1);
  });
  it('uses Secure host-prefixed session cookies in production', async () => {
    const production = {
      ...env,
      NODE_ENV: 'production' as const,
      PUBLIC_BASE_URL: 'https://cards.example.test',
    };
    const auth = createAuthModule(database.connection, production);
    await expect.poll(auth.isReady).toBe(true);
    const productionApp = createApp(database, pino({ level: 'silent' }), auth);
    const challenge = await request(productionApp)
      .get('/api/v1/auth/csrf')
      .set(host)
      .set('X-Requested-With', 'vcard');
    const cookie = (challenge.headers['set-cookie'] as unknown as string[])
      .find((value) => value.startsWith('__Host-vcard_csrf='))!
      .split(';')[0]!;
    const result = await request(productionApp)
      .post('/api/v1/auth/login')
      .set(host)
      .set('Origin', production.PUBLIC_BASE_URL)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', challenge.body.token)
      .send({ email, password });
    expect(result.status).toBe(200);
    const cookies = result.headers['set-cookie'] as unknown as string[];
    const session = cookies.find((value) =>
      value.startsWith('__Host-vcard_session='),
    )!;
    expect(session).toContain('Secure');
    expect(session).toContain('HttpOnly');
    expect(session).not.toContain('Domain=');
  });
  it('bootstraps idempotently, preserves the existing owner and applies additive migrations twice', async () => {
    await models.User.deleteMany({});
    const input = {
      email: ' Initial@Example.Test ',
      password,
      displayName: 'Initial owner',
      workspaceName: 'Initial workspace',
    };
    expect((await bootstrapOwner(models, input, env)).created).toBe(true);
    const owner = await models.User.findOne().lean();
    expect(
      (
        await bootstrapOwner(
          models,
          {
            ...input,
            password: 'different ignored password',
            workspaceName: 'Do not replace',
          },
          env,
        )
      ).created,
    ).toBe(false);
    expect(await models.User.countDocuments()).toBe(1);
    expect((await models.User.findOne().lean())!.workspace).toEqual(
      owner!.workspace,
    );
    expect(
      await verifyPassword(
        password,
        (await models.User.findOne().lean())!.passwordHash,
      ),
    ).toBe(true);
    await expect(
      bootstrapOwner(
        models,
        { ...input, email: 'different@example.test' },
        env,
      ),
    ).rejects.toThrow('An owner already exists');
    await migrateAuth(database.connection, models);
    await migrateAuth(database.connection, models);
    expect(
      await models.Audit.countDocuments({ action: 'owner.bootstrap' }),
    ).toBe(1);
  });
  it('administrative recovery invalidates existing sessions without an email provider', async () => {
    const agent = request.agent(app);
    const cookie = sessionCookie(await login(agent));
    const replacement = 'a recovery-only generated password';
    await recoverOwner(models, email, replacement);
    expect(
      (
        await request(app)
          .get('/api/v1/auth/me')
          .set(host)
          .set('Cookie', cookie)
      ).status,
    ).toBe(401);
    expect((await login(agent, email, replacement)).status).toBe(200);
    expect(
      await models.Audit.countDocuments({ action: 'owner.recovery' }),
    ).toBe(1);
  });
});

it('hides expired audit events immediately, including cursor reads before TTL cleanup', async () => {
  const agent = request.agent(app);
  expect((await login(agent)).status).toBe(200);
  const owner = (await models.User.findOne({ instanceKey: 'owner' }).lean())!;
  const id = randomUUID();
  await models.Audit.create({
    _id: id,
    schemaVersion: 1,
    userId: owner._id,
    workspaceId: owner.workspace.id,
    action: 'auth.logout',
    occurredAt: new Date(now.getTime() - 366 * 86400000),
  });
  for (const query of [
    '',
    '?cursor=' +
      Buffer.from(
        JSON.stringify({
          time: new Date(now.getTime() + 1000).toISOString(),
          id: randomUUID(),
        }),
      ).toString('base64url'),
  ]) {
    const r = await agent.get('/api/v1/audit-events' + query).set(host);
    expect(r.status).toBe(200);
    expect(r.body.items.some((v: { id: string }) => v.id === id)).toBe(false);
  }
});
