import { beforeAll, afterAll, beforeEach, describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import sharp from 'sharp';
import { pino } from 'pino';
import {
  parseEnvironment,
  type Card,
  type Environment,
  emptyTracking,
  policyInputSchema,
} from '@vcard/contracts';
import { createMongoDatabase } from '../src/database.js';
import { createCardsModule } from '../src/cards/router.js';
import { createAuthModule } from '../src/auth/router.js';
import { authModels } from '../src/auth/models.js';
import { bootstrapOwner } from '../src/auth/admin.js';
import { createApp } from '../src/app.js';
import { createCardService } from '../src/cards/service.js';
import { opaqueToken } from '../src/auth/password.js';
const host = { Host: '127.0.0.1:4000' };
const ua =
  'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36';
let mongo: MongoMemoryReplSet,
  dir: string,
  env: Environment,
  database: ReturnType<typeof createMongoDatabase>,
  cards: ReturnType<typeof createCardsModule>,
  app: ReturnType<typeof createApp>,
  agent: ReturnType<typeof request.agent>;
let scope: { userId: string; workspaceId: string }, card: Card;
const email = 'analytics-owner@example.test',
  password = 'generated disposable analytics fixture password';
async function change(
  path: string,
  body: object,
  method: 'post' | 'patch' = 'post',
) {
  const csrf = await agent
    .get('/api/v1/auth/csrf')
    .set(host)
    .set('X-Requested-With', 'vcard');
  return agent[method](`/api/v1${path}`)
    .set(host)
    .set('Origin', env.PUBLIC_BASE_URL)
    .set('X-CSRF-Token', csrf.body.token)
    .send(body);
}
function post(path: string, body: object, visitor = request.agent(app)) {
  return visitor
    .post(`/api/v1/public/cards/${card.publicId}/${path}`)
    .set(host)
    .set('Origin', env.PUBLIC_BASE_URL)
    .set('User-Agent', ua)
    .send(body);
}
async function visit(
  visitor = request.agent(app),
  path = `/q/${card.publicId}`,
  eventId = randomUUID(),
) {
  const result = await post('visit', { eventId, path }, visitor);
  expect(result.status).toBe(200);
  return result.body as { visitId: string; counted: boolean };
}
async function report() {
  const r = await agent.get('/api/v1/analytics/overview').set(host);
  expect(r.status).toBe(200);
  return r.body;
}
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'vcard-access-media-'));
  env = parseEnvironment({
    NODE_ENV: 'test',
    MONGODB_URI: 'mongodb://127.0.0.1:1/unused',
    PUBLIC_BASE_URL: 'http://localhost:3000',
    INTERNAL_API_URL: 'http://127.0.0.1:4000',
    UPLOAD_DIR: dir,
  });
  mongo = await MongoMemoryReplSet.create({
    binary: { version: '8.0.17' },
    replSet: { count: 1 },
  });
  database = createMongoDatabase(mongo.getUri('vcard_access_disposable'));
  await database.connection.asPromise();
  const models = authModels(database.connection);
  await models.User.createIndexes();
  await models.Audit.createIndexes();
  await bootstrapOwner(
    models,
    {
      email,
      password,
      displayName: 'Analytics Fixture',
      workspaceName: 'Fixture',
    },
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
  cards = createCardsModule(database.connection, env);
  await expect.poll(cards.isReady, { timeout: 10000 }).toBe(true);
  await expect.poll(cards.analytics.isReady, { timeout: 10000 }).toBe(true);
  await cards.analytics.reset(scope);
  await cards.service.models.Card.deleteMany({});
  await cards.service.models.Version.deleteMany({});
  await cards.service.models.Alias.deleteMany({});
  await database.connection.collection('access_grants').deleteMany({});
  const auth = createAuthModule(
    database.connection,
    env,
    undefined,
    cards.privateRouter,
  );
  await expect.poll(auth.isReady).toBe(true);
  app = createApp(database, pino({ level: 'silent' }), auth, cards);
  agent = request.agent(app);
  expect((await change('/auth/login', { email, password })).status).toBe(200);
  card = await cards.service.create(scope, 'Access fixture');
  card.draft.profile.displayName = 'PROTECTED CONTACT CANARY';
  card = await cards.service.save(
    scope,
    card.id,
    card.revision,
    card.label,
    card.draft,
  );
  card = await cards.service.setSlug(
    scope,
    card.id,
    card.revision,
    'protected-alias',
  );
  card = await cards.service.lifecycle(
    scope,
    card.id,
    card.revision,
    'publish',
  );
});
async function settings(extra: object = {}) {
  const current = await cards.service.access.get(scope, card.id);
  return policyInputSchema.parse({
    expectedRevision: current.revision,
    enabled: current.enabled,
    timezone: current.timezone,
    startsLocal: current.startsLocal,
    endsLocal: current.endsLocal,
    scanLimit: current.scanLimit,
    confirmLimitChange: true,
    passwordAction: 'keep',
    tracking: current.tracking,
    ...extra,
  });
}
async function policy(extra: object = {}) {
  return cards.service.access.update(scope, card.id, await settings(extra));
}
const pub = () => `/api/v1/public/cards/${card.publicId}`;
describe('Phase 7 real Mongo gate', () => {
  it('protects JSON/alias/contact/media/tracking/analytics and never leaks hashes in owner DTOs', async () => {
    await policy({
      passwordAction: 'set',
      password: 'private card fixture password',
    });
    for (const path of [
      pub(),
      '/api/v1/public/aliases/protected-alias',
      pub() + '/contact.vcf',
      '/api/v1/public/aliases/protected-alias/contact.vcf',
      pub() + '/assets/' + randomUUID(),
      pub() + '/tracking',
    ]) {
      const r = await request(app).get(path).set(host);
      expect(r.status).toBe(401);
      expect(r.text).not.toContain('CANARY');
    }
    expect(
      (
        await post('visit', {
          eventId: randomUUID(),
          path: `/q/${card.publicId}`,
        })
      ).status,
    ).toBe(401);
    const privateCard = await agent.get(`/api/v1/cards/${card.id}`).set(host);
    expect(privateCard.text).not.toMatch(
      /passwordHash|scrypt|private card fixture password/,
    );
    const p = await agent.get(`/api/v1/cards/${card.id}/policy`).set(host);
    expect(p.body.hasPassword).toBe(true);
    expect(p.text).not.toMatch(/passwordHash|scrypt/);
    expect(
      (await agent.get(`/api/v1/cards/${card.id}/preview`).set(host)).status,
    ).toBe(200);
  });
  it('rejects wrong password, accepts correct, and revokes on replace/remove and status changes', async () => {
    await policy({
      passwordAction: 'set',
      password: 'private card fixture password',
    });
    const visitor = request.agent(app);
    expect(
      (await post('session', {}, visitor)).headers['set-cookie']?.toString(),
    ).toMatch(/HttpOnly/);
    expect(
      (await post('unlock', { password: 'incorrect' }, visitor)).status,
    ).toBe(401);
    expect(
      (
        await post(
          'unlock',
          { password: 'private card fixture password' },
          visitor,
        )
      ).status,
    ).toBe(200);
    expect(
      (await post('activate', { path: `/q/${card.publicId}` }, visitor)).status,
    ).toBe(200);
    expect((await visitor.get(pub()).set(host)).status).toBe(200);
    await policy({
      passwordAction: 'set',
      password: 'replacement fixture password',
    });
    expect((await visitor.get(pub()).set(host)).status).toBe(401);
    await policy({ passwordAction: 'remove' });
    expect((await visitor.get(pub()).set(host)).status).toBe(200);
    const current = await cards.service.get(scope, card.id);
    await cards.service.lifecycle(
      scope,
      card.id,
      current.revision,
      'unpublish',
    );
    expect((await visitor.get(pub()).set(host)).status).toBe(404);
  });
  it('applies exact server UTC schedule boundaries, timezone conversion and expiry despite a grant', async () => {
    let clock = new Date('2026-12-02T05:59:59.999Z');
    const service = createCardService(
      database.connection,
      env.PUBLIC_BASE_URL,
      () => clock,
    );
    await service.access.update(
      scope,
      card.id,
      await settings({
        timezone: 'Asia/Dhaka',
        startsLocal: '2026-12-02T12:00',
        endsLocal: '2026-12-02T13:00',
      }),
    );
    await expect(service.byPublicId(card.publicId)).rejects.toMatchObject({
      code: 'ACCESS_PENDING',
    });
    clock = new Date('2026-12-02T06:00:00Z');
    expect((await service.byPublicId(card.publicId)).publicId).toBe(
      card.publicId,
    );
    const token = opaqueToken();
    await service.access.activate(
      card.publicId,
      token,
      `/q/${card.publicId}`,
      'localhost:3000',
    );
    clock = new Date('2026-12-02T07:00:00Z');
    await expect(
      service.byPublicId(card.publicId, token),
    ).rejects.toMatchObject({ code: 'ACCESS_EXPIRED' });
    expect((await service.get(scope, card.id)).id).toBe(card.id);
  });
  it('rejects reversed, nonexistent and ambiguous local dates; handles DST offsets', async () => {
    for (const extra of [
      { startsLocal: '2026-12-02T13:00', endsLocal: '2026-12-02T12:00' },
      { timezone: 'America/New_York', startsLocal: '2026-03-08T02:30' },
      { timezone: 'America/New_York', startsLocal: '2026-11-01T01:30' },
    ])
      await expect(policy(extra)).rejects.toMatchObject({
        code: 'INVALID_SCHEDULE',
      });
    const p = await policy({
      timezone: 'America/New_York',
      startsLocal: '2026-03-08T03:30',
    });
    expect(p.startsAt).toBe('2026-03-08T07:30:00Z');
  });
  it('atomically accepts exactly N concurrent QR landings and retains final-visitor downloads', async () => {
    await policy({ scanLimit: 3 });
    const tokens = Array.from({ length: 12 }, () => opaqueToken());
    const results = await Promise.allSettled(
      tokens.map((t) =>
        cards.service.access.activate(
          card.publicId,
          t,
          `/q/${card.publicId}`,
          'localhost:3000',
        ),
      ),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(3);
    expect((await cards.service.access.get(scope, card.id)).scanCount).toBe(3);
    for (let i = 0; i < tokens.length; i++) {
      if (results[i]?.status === 'fulfilled') {
        const token = tokens[i]!;
        await cards.service.access.activate(
          card.publicId,
          token,
          `/v/protected-alias`,
          'localhost:3000',
        );
        expect(
          (await cards.service.bySlug('protected-alias', token)).publicId,
        ).toBe(card.publicId);
        expect(
          (
            await request(app)
              .get(pub() + '/contact.vcf')
              .set(host)
              .set('Cookie', `vcard_access=${token}`)
          ).status,
        ).toBe(200);
      }
    }
    expect((await cards.service.access.get(scope, card.id)).scanCount).toBe(3);
    await expect(cards.service.bySlug('protected-alias')).rejects.toMatchObject(
      { code: 'ACCESS_EXHAUSTED' },
    );
  });
  it('does not count alias before exhaustion; blocks new aliases afterwards and reuses existing visits', async () => {
    await policy({ scanLimit: 1 });
    const alias = opaqueToken(),
      qr = opaqueToken();
    await cards.service.access.activate(
      card.publicId,
      alias,
      '/v/protected-alias',
      'localhost:3000',
    );
    expect((await cards.service.access.get(scope, card.id)).scanCount).toBe(0);
    await cards.service.access.activate(
      card.publicId,
      qr,
      `/q/${card.publicId}`,
      'localhost:3000',
    );
    expect(
      (await cards.service.byPublicId(card.publicId, alias)).publicId,
    ).toBe(card.publicId);
    await expect(
      cards.service.access.activate(
        card.publicId,
        opaqueToken(),
        '/v/protected-alias',
        'localhost:3000',
      ),
    ).rejects.toMatchObject({ code: 'ACCESS_EXHAUSTED' });
    expect((await cards.service.access.get(scope, card.id)).scanCount).toBe(1);
  });
  it('expires grants at 30 minutes and never persists raw browser tokens', async () => {
    let clock = new Date();
    const service = createCardService(
      database.connection,
      env.PUBLIC_BASE_URL,
      () => clock,
    );
    await service.access.update(
      scope,
      card.id,
      await settings({ scanLimit: 1 }),
    );
    const token = opaqueToken();
    await service.access.activate(
      card.publicId,
      token,
      `/q/${card.publicId}`,
      'localhost:3000',
    );
    const records = await database.connection
      .collection('access_grants')
      .find({})
      .toArray();
    expect(JSON.stringify(records)).not.toContain(token);
    clock = new Date(clock.getTime() + 1800000);
    await expect(
      service.byPublicId(card.publicId, token),
    ).rejects.toMatchObject({ code: 'ACCESS_EXHAUSTED' });
  });
  it('requires confirmed limit/reset changes, uses CAS/workspace scope, and audits while preserving native analytics', async () => {
    await expect(
      policy({ scanLimit: 1, confirmLimitChange: false }),
    ).rejects.toMatchObject({ code: 'CONFIRM_LIMIT' });
    const p = await policy({ scanLimit: 2 });
    await expect(
      cards.service.access.get(
        { userId: scope.userId, workspaceId: randomUUID() },
        card.id,
      ),
    ).rejects.toMatchObject({ status: 404 });
    const stale = await settings();
    await policy({ enabled: false });
    await expect(
      cards.service.access.update(scope, card.id, stale),
    ).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
    expect((await request(app).get(pub()).set(host)).status).toBe(404);
    await policy({ enabled: true });
    const v = request.agent(app);
    await post('session', {}, v);
    await post('activate', { path: `/q/${card.publicId}` }, v);
    await visit(v);
    const before = (await report()).totals;
    const current = await cards.service.access.get(scope, card.id);
    await cards.service.access.update(scope, card.id, {
      expectedRevision: current.revision,
      reset: true,
    });
    expect((await cards.service.access.get(scope, card.id)).scanCount).toBe(0);
    expect((await report()).totals).toEqual(before);
    expect((await v.get(pub()).set(host)).status).toBe(409);
    expect(
      await authModels(database.connection).Audit.countDocuments({
        workspaceId: scope.workspaceId,
        action: 'access.scans.reset',
      }),
    ).toBeGreaterThan(0);
    expect(p.scanCount).toBe(0);
  });
  it('excludes bot/prefetch/owner activation and failed unlocks from quota; enforces origin and attempt limits', async () => {
    await policy({
      scanLimit: 1,
      passwordAction: 'set',
      password: 'fixture protection password',
    });
    const v = request.agent(app);
    await post('session', {}, v);
    expect((await post('unlock', { password: 'wrong' }, v)).status).toBe(401);
    expect((await cards.service.access.get(scope, card.id)).scanCount).toBe(0);
    await post('unlock', { password: 'fixture protection password' }, v);
    for (const header of [
      { 'User-Agent': 'Googlebot' },
      { Purpose: 'prefetch' },
      { Cookie: 'vcard_session=fake' },
    ]) {
      const r = await post('activate', { path: `/q/${card.publicId}` }, v).set(
        header,
      );
      expect(r.status).toBe(403);
    }
    expect(
      (
        await request(app)
          .post(pub() + '/activate')
          .set(host)
          .set('Origin', 'https://attacker.test')
          .send({ path: `/q/${card.publicId}` })
      ).status,
    ).toBe(403);
    for (let i = 0; i < 4; i++) await post('unlock', { password: 'wrong' }, v);
    expect((await post('unlock', { password: 'wrong' }, v)).status).toBe(429);
    expect((await cards.service.access.get(scope, card.id)).scanCount).toBe(0);
  });
  it('reconciles permitted native visits without refresh/alias double counting and keeps quota independent from analytics reset', async () => {
    await policy({ scanLimit: 2 });
    const v = request.agent(app);
    await post('session', {}, v);
    await post('activate', { path: '/v/protected-alias' }, v);
    await visit(v, '/v/protected-alias');
    await visit(v, `/q/${card.publicId}`);
    expect((await report()).totals).toMatchObject({
      pageViews: 1,
      qrVisits: 0,
    });
    const q = request.agent(app);
    await post('session', {}, q);
    await post('activate', { path: `/q/${card.publicId}` }, q);
    await visit(q);
    await visit(q);
    expect((await report()).totals).toMatchObject({
      pageViews: 2,
      qrVisits: 1,
    });
    await cards.analytics.reset(scope, card.id);
    expect((await cards.service.access.get(scope, card.id)).scanCount).toBe(1);
  });
  it('defaults tracking off, stores consent per card/policy, revokes it on change, and locks GTM behind deployment', async () => {
    expect(
      (
        await request(app)
          .get(pub() + '/tracking')
          .set(host)
      ).body.config,
    ).toEqual(emptyTracking());
    await expect(
      policy({
        tracking: {
          ...emptyTracking(),
          gtm: { enabled: true, id: 'GTM-TEST123', trusted: true },
        },
      }),
    ).rejects.toMatchObject({ code: 'GTM_DISABLED' });
    await policy({
      tracking: { ...emptyTracking(), ga4: { enabled: true, id: 'G-TEST123' } },
    });
    const v = request.agent(app);
    expect((await v.get(pub() + '/tracking').set(host)).body.consent).toBe(
      'unknown',
    );
    await post('session', {}, v);
    await post('consent', { choice: 'allowed' }, v);
    expect((await v.get(pub() + '/tracking').set(host)).body.consent).toBe(
      'allowed',
    );
    await post('consent', { choice: 'denied' }, v);
    expect((await v.get(pub() + '/tracking').set(host)).body.consent).toBe(
      'denied',
    );
    await policy();
    expect((await v.get(pub() + '/tracking').set(host)).body.consent).toBe(
      'unknown',
    );
  });
  it('guards actual referenced media, historical aliases, cross-card grants and unknown hosts', async () => {
    const bytes = await sharp({
      create: { width: 64, height: 64, channels: 3, background: '#2288cc' },
    })
      .png()
      .toBuffer();
    const asset = await cards.media.upload(
      scope,
      bytes,
      'image/png',
      'profile',
    );
    let current = await cards.service.get(scope, card.id);
    current.draft.professional.media.avatar = asset.id;
    current = await cards.service.save(
      scope,
      card.id,
      current.revision,
      current.label,
      current.draft,
    );
    current = await cards.service.setSlug(
      scope,
      card.id,
      current.revision,
      'current-alias',
    );
    current = await cards.service.lifecycle(
      scope,
      card.id,
      current.revision,
      'publish',
    );
    await policy({
      passwordAction: 'set',
      password: 'fixture protection password',
    });
    const token = opaqueToken();
    const path = pub() + '/assets/' + asset.id;
    expect((await request(app).get(path).set(host)).status).toBe(401);
    await cards.service.access.unlock(
      card.publicId,
      token,
      'fixture protection password',
    );
    await cards.service.access.activate(
      card.publicId,
      token,
      '/v/protected-alias',
      'localhost:3000',
    );
    const allowed = await request(app)
      .get(path)
      .set(host)
      .set('Cookie', `vcard_access=${token}`);
    expect(allowed.status).toBe(200);
    expect(allowed.type).toBe('image/webp');
    expect(
      (await cards.service.bySlug('protected-alias', token)).publicId,
    ).toBe(card.publicId);
    expect(
      (
        await request(app)
          .get(pub())
          .set('Host', 'attacker.test')
          .set('Cookie', `vcard_access=${token}`)
      ).status,
    ).toBe(404);
    const other = await cards.service.create(scope, 'Other card');
    other.draft.profile.displayName = 'Other';
    let otherSaved = await cards.service.save(
      scope,
      other.id,
      other.revision,
      other.label,
      other.draft,
    );
    otherSaved = await cards.service.lifecycle(
      scope,
      other.id,
      otherSaved.revision,
      'publish',
    );
    const p = await cards.service.access.get(scope, other.id);
    await cards.service.access.update(scope, other.id, {
      ...(await settings({
        passwordAction: 'set',
        password: 'different fixture password',
      })),
      expectedRevision: p.revision,
    });
    await expect(
      cards.service.byPublicId(otherSaved.publicId, token),
    ).rejects.toMatchObject({ code: 'ACCESS_LOCKED' });
    await policy({ enabled: false });
    expect(
      (
        await request(app)
          .get(path)
          .set(host)
          .set('Cookie', `vcard_access=${token}`)
      ).status,
    ).toBe(404);
  });
  it('preserves accepted quota increments racing a policy save', async () => {
    await policy({ scanLimit: 50 });
    const input = await settings({ timezone: 'UTC' });
    const results = await Promise.allSettled([
      cards.service.access.update(scope, card.id, input),
      ...Array.from({ length: 10 }, () =>
        cards.service.access.activate(
          card.publicId,
          opaqueToken(),
          `/q/${card.publicId}`,
          'localhost:3000',
        ),
      ),
    ]);
    expect(results[0]?.status).toBe('fulfilled');
    expect((await cards.service.access.get(scope, card.id)).scanCount).toBe(
      results.slice(1).filter((r) => r.status === 'fulfilled').length,
    );
    expect((await cards.service.access.get(scope, card.id)).scanCount).toBe(10);
  });
  it('disables an existing GTM configuration when the deployment switch is revoked', async () => {
    const trusted = createCardService(
      database.connection,
      env.PUBLIC_BASE_URL,
      undefined,
      20,
      env.DEFAULT_TIMEZONE,
      true,
    );
    await trusted.access.update(
      scope,
      card.id,
      await settings({
        tracking: {
          ...emptyTracking(),
          gtm: { enabled: true, id: 'GTM-TEST123', trusted: true },
        },
      }),
    );
    expect(
      (await trusted.access.tracking(card.publicId)).config.gtm.enabled,
    ).toBe(true);
    expect(
      (await cards.service.access.tracking(card.publicId)).config.gtm.enabled,
    ).toBe(false);
  });
  it('migrates additively and clone resets policy without sharing grants or quota', async () => {
    await policy({
      scanLimit: 2,
      passwordAction: 'set',
      password: 'fixture protection password',
    });
    const before = await cards.service.models.Card.findById(card.id).lean();
    await cards.service.access.migrate();
    await cards.service.access.migrate();
    expect(await cards.service.models.Card.findById(card.id).lean()).toEqual(
      before,
    );
    const current = await cards.service.get(scope, card.id),
      clone = await cards.service.lifecycle(
        scope,
        card.id,
        current.revision,
        'clone',
      );
    expect(await cards.service.access.get(scope, clone.id)).toMatchObject({
      enabled: true,
      hasPassword: false,
      scanLimit: null,
      scanCount: 0,
    });
    expect(clone.publicId).not.toBe(card.publicId);
  });
});
