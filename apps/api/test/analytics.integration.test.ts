import { beforeAll, afterAll, beforeEach, describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { pino } from 'pino';
import {
  parseEnvironment,
  analyticsQuerySchema,
  type Card,
  type Environment,
} from '@vcard/contracts';
import { createMongoDatabase } from '../src/database.js';
import { createCardsModule } from '../src/cards/router.js';
import { createAuthModule } from '../src/auth/router.js';
import { authModels } from '../src/auth/models.js';
import { bootstrapOwner } from '../src/auth/admin.js';
import { createApp } from '../src/app.js';
import {
  createAnalyticsService,
  analyticsHash,
} from '../src/analytics/service.js';
import { migrateAnalytics } from '../src/analytics/models.js';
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
  dir = await mkdtemp(join(tmpdir(), 'vcard-analytics-media-'));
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
  database = createMongoDatabase(mongo.getUri('vcard_analytics_disposable'));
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
  card = await cards.service.create(scope, '=HYPERLINK("test")');
  card.draft.profile.displayName = 'Published analytics fixture';
  card.draft.contacts = [
    {
      id: randomUUID(),
      kind: 'website',
      value: 'https://example.test',
      label: 'Site',
      visible: true,
    },
  ];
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
});
describe('native analytics persistence, policy and reports', () => {
  it('counts scripted QR/direct landings, refreshes, clicks and actual VCF requests exactly once with private data excluded', async () => {
    const visitor = request.agent(app),
      id = randomUUID();
    const first = await visit(visitor, `/q/${card.publicId}`, id);
    expect(first.counted).toBe(true);
    expect((await visit(visitor, `/q/${card.publicId}`, id)).counted).toBe(
      false,
    );
    expect((await visit(visitor)).counted).toBe(false);
    const clickId = randomUUID(),
      body = {
        eventId: clickId,
        visitId: first.visitId,
        action: `contact:${card.draft.contacts[0]!.id}`,
      };
    expect((await post('events', body, visitor)).body.counted).toBe(true);
    expect((await post('events', body, visitor)).body.counted).toBe(false);
    expect(
      (
        await visitor
          .get(`/api/v1/public/cards/${card.publicId}/contact.vcf`)
          .set(host)
          .set('User-Agent', ua)
      ).status,
    ).toBe(200);
    card = await cards.service.setSlug(
      scope,
      card.id,
      card.revision,
      'analytics-direct',
    );
    await visit(request.agent(app), '/v/analytics-direct');
    const r = await report();
    expect(r.totals).toEqual({
      pageViews: 2,
      qrVisits: 1,
      uniqueVisitors: 2,
      downloads: 1,
      clicks: 1,
    });
    const sum = r.series.reduce(
      (a: number, v: { pageViews: number }) => a + v.pageViews,
      0,
    );
    expect(sum).toBe(2);
    const stored = JSON.stringify(
      await cards.analytics.models.Event.find().lean(),
    );
    for (const secret of [
      email,
      password,
      'https://example.test',
      'Published analytics fixture',
      ua,
      '127.0.0.1',
      'Cookie',
      'sessionHash',
    ])
      expect(stored).not.toContain(secret);
    expect(await cards.analytics.models.Event.countDocuments()).toBe(4);
  });
  it('atomically deduplicates concurrent visits and event replays, including service restart', async () => {
    const visitor = request.agent(app);
    await visit(visitor);
    await cards.analytics.models.Visit.deleteMany({});
    const eventId = randomUUID();
    await Promise.all(
      Array.from({ length: 8 }, () =>
        visit(visitor, `/q/${card.publicId}`, eventId),
      ),
    );
    expect((await report()).totals.pageViews).toBe(2);
    const restarted = createAnalyticsService(
      database.connection,
      env,
      cards.service,
    );
    await expect.poll(restarted.isReady).toBe(true);
    const token = (await cards.analytics.models.Visit.findOne().lean())!;
    expect(token.visitId).toBeTruthy();
    expect((await visit(visitor, `/q/${card.publicId}`, eventId)).counted).toBe(
      false,
    );
    expect((await report()).totals.pageViews).toBe(2);
  });
  it('counts signed-in public visits and excludes bots, prefetches, private previews and ordinary reads', async () => {
    const owner = await post(
      'visit',
      { eventId: randomUUID(), path: `/q/${card.publicId}` },
      agent,
    );
    expect(owner.body.counted).toBe(true);
    for (const header of [
      { 'User-Agent': 'Googlebot' },
      { Purpose: 'prefetch' },
      { 'Sec-Purpose': 'prefetch;prerender' },
    ]) {
      const response = await request(app)
        .post(`/api/v1/public/cards/${card.publicId}/visit`)
        .set(host)
        .set('Origin', env.PUBLIC_BASE_URL)
        .set(header)
        .send({ eventId: randomUUID(), path: `/q/${card.publicId}` });
      expect(response.body.excluded).toBe(true);
    }
    await request(app).get(`/api/v1/public/cards/${card.publicId}`).set(host);
    await agent.get(`/api/v1/cards/${card.id}/preview`).set(host);
    await agent
      .get(`/api/v1/public/cards/${card.publicId}/contact.vcf`)
      .set(host)
      .set('User-Agent', ua);
    expect((await report()).totals).toEqual({
      pageViews: 1,
      qrVisits: 1,
      uniqueVisitors: 1,
      downloads: 1,
      clicks: 0,
    });
  });
  it('rejects source/action/count forgery, expired visits, wrong origin and unpublished cards', async () => {
    expect(
      (
        await request(app)
          .post(`/api/v1/public/cards/${card.publicId}/visit`)
          .set(host)
          .set('Origin', 'https://evil.test')
          .send({ eventId: randomUUID(), path: `/q/${card.publicId}` })
      ).status,
    ).toBe(403);
    expect(
      (
        await post('visit', {
          eventId: randomUUID(),
          path: `/q/${card.publicId}`,
          count: 99,
        })
      ).status,
    ).toBe(400);
    const visitor = request.agent(app),
      v = await visit(visitor);
    expect(
      (
        await post(
          'events',
          {
            eventId: randomUUID(),
            visitId: v.visitId,
            action: `contact:${randomUUID()}`,
          },
          visitor,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await post(
          'events',
          {
            eventId: randomUUID(),
            visitId: v.visitId,
            action: `contact:${card.draft.contacts[0]!.id}`,
            type: 'landing',
          },
          visitor,
        )
      ).status,
    ).toBe(400);
    await cards.analytics.models.Visit.updateMany(
      {},
      { $set: { expiresAt: new Date(0) } },
    );
    expect(
      (
        await post(
          'events',
          {
            eventId: randomUUID(),
            visitId: v.visitId,
            action: `contact:${card.draft.contacts[0]!.id}`,
          },
          visitor,
        )
      ).status,
    ).toBe(409);
    card = await cards.service.lifecycle(
      scope,
      card.id,
      card.revision,
      'unpublish',
    );
    expect(
      (
        await post('visit', {
          eventId: randomUUID(),
          path: `/q/${card.publicId}`,
        })
      ).status,
    ).toBe(404);
    expect((await report()).totals.pageViews).toBe(1);
  });
  it('enforces owner/workspace scope, paginates raw events and protects reset with CSRF and confirmation', async () => {
    for (let i = 0; i < 4; i++) await visit();
    expect(
      (await request(app).get('/api/v1/analytics/overview').set(host)).status,
    ).toBe(401);
    const foreign = { userId: randomUUID(), workspaceId: randomUUID() };
    expect(
      (await cards.analytics.report(foreign, analyticsQuerySchema.parse({})))
        .totals.pageViews,
    ).toBe(0);
    await expect(
      cards.analytics.report(
        foreign,
        analyticsQuerySchema.parse({ cardId: card.id }),
      ),
    ).rejects.toMatchObject({ status: 404 });
    const one = await agent
        .get('/api/v1/analytics/events?pageSize=2')
        .set(host),
      two = await agent
        .get('/api/v1/analytics/events?pageSize=2&page=2')
        .set(host);
    expect(one.body.items).toHaveLength(2);
    expect(two.body.items).toHaveLength(2);
    expect(
      one.body.items
        .map((v: { id: string }) => v.id)
        .some((id: string) =>
          two.body.items.some((v: { id: string }) => v.id === id),
        ),
    ).toBe(false);
    expect(JSON.stringify(one.body)).not.toContain('visitorKey');
    expect(
      (
        await agent
          .post('/api/v1/analytics/reset')
          .set(host)
          .set('Origin', env.PUBLIC_BASE_URL)
          .send({ confirmation: 'RESET ANALYTICS' })
      ).status,
    ).toBe(403);
    expect(
      (await change('/analytics/reset', { confirmation: 'yes' })).status,
    ).toBe(400);
    expect(
      (
        await change('/analytics/reset', {
          confirmation: 'RESET ANALYTICS',
          cardId: card.id,
        })
      ).status,
    ).toBe(200);
    expect((await report()).totals.pageViews).toBe(0);
    expect((await cards.service.byPublicId(card.publicId)).publicId).toBe(
      card.publicId,
    );
    expect(
      await authModels(database.connection).Audit.countDocuments({
        workspaceId: scope.workspaceId,
        action: 'analytics.reset',
      }),
    ).toBeGreaterThan(0);
  });
  it('uses timezones and retention boundaries in zero-filled trends and preserves aggregates beyond raw retention', async () => {
    let time = new Date('2026-12-01T18:15:00Z');
    const service = createAnalyticsService(
      database.connection,
      env,
      cards.service,
      () => time,
    );
    await expect.poll(service.isReady).toBe(true);
    await service.landing(
      card.publicId,
      randomUUID(),
      `/q/${card.publicId}`,
      'token-a',
      ua,
    );
    const query = analyticsQuerySchema.parse({
      from: '2026-12-02',
      to: '2026-12-02',
      timezone: 'Asia/Dhaka',
    });
    expect((await service.report(scope, query)).totals.pageViews).toBe(1);
    expect(
      (
        await service.report(
          scope,
          analyticsQuerySchema.parse({
            from: '2026-12-02',
            to: '2026-12-02',
            timezone: 'UTC',
          }),
        )
      ).totals.pageViews,
    ).toBe(0);
    time = new Date('2027-04-01T00:00:00Z');
    expect((await service.events(scope, query)).total).toBe(0);
    expect((await service.report(scope, query)).totals.pageViews).toBe(1);
    time = new Date('2028-01-01T00:00:00Z');
    expect((await service.report(scope, query)).totals.pageViews).toBe(0);
  });
  it('exports actual safe CSV, repeats migration non-destructively and batches card-list metrics', async () => {
    await visit();
    await migrateAnalytics(database.connection);
    await migrateAnalytics(database.connection);
    const result = await agent
      .get(`/api/v1/analytics/export?cardId=${card.id}`)
      .set(host);
    expect(result.status).toBe(200);
    expect(result.headers['content-type']).toContain('text/csv');
    expect(result.text).toContain("'=HYPERLINK");
    expect(result.text).not.toContain('visitorKey');
    const list = await agent.get('/api/v1/cards').set(host);
    expect(list.body.items[0].metrics.pageViews).toBe(1);
    expect((await cards.service.byPublicId(card.publicId)).publicId).toBe(
      card.publicId,
    );
  });
  it('bounds anonymous ingestion and keeps valid public content/contact files working when measurement fails', async () => {
    const visitor = request.agent(app);
    await visit(visitor);
    const original = cards.analytics.download;
    cards.analytics.download = async () => {
      throw new Error('Injected analytics failure');
    };
    try {
      expect(
        (
          await visitor
            .get(`/api/v1/public/cards/${card.publicId}/contact.vcf`)
            .set(host)
            .set('User-Agent', ua)
        ).status,
      ).toBe(200);
    } finally {
      cards.analytics.download = original;
    }
    expect(
      (
        await request(app)
          .get(`/api/v1/public/cards/${card.publicId}`)
          .set(host)
      ).status,
    ).toBe(200);
    for (let i = 0; i < 119; i++) {
      const r = await request(app)
        .post(`/api/v1/public/cards/${card.publicId}/visit`)
        .set(host)
        .set('Origin', env.PUBLIC_BASE_URL)
        .set('User-Agent', 'Googlebot')
        .send({ eventId: randomUUID(), path: `/q/${card.publicId}` });
      expect(r.status).toBe(200);
    }
    expect(
      (
        await post('visit', {
          eventId: randomUUID(),
          path: `/q/${card.publicId}`,
        })
      ).status,
    ).toBe(429);
    expect((await request(app).get('/api/v1/health')).status).toBe(200);
  });
  it('reconciles a representative indexed dataset and records report latency without inventing performance guarantees', async () => {
    const base = {
      workspaceId: scope.workspaceId,
      cardId: card.id,
      type: 'landing' as const,
      source: 'qr' as const,
      device: 'Desktop',
      browser: 'Chrome',
      os: 'Windows',
      actionId: null,
      platform: null,
      count: 1,
      uniqueVisitors: 1,
      expiresAt: new Date(Date.now() + 365 * 86400000),
    };
    await cards.analytics.models.Aggregate.insertMany(
      Array.from({ length: 10000 }, (_, i) => ({
        ...base,
        _id: analyticsHash(`fixture:${i}`),
        minuteAt: new Date(Math.floor(Date.now() / 60000) * 60000 - i * 60000),
      })),
    );
    const measurements: number[] = [];
    for (let sample = 0; sample < 7; sample++) {
      const start = performance.now();
      const result = await report();
      measurements.push(performance.now() - start);
      expect(result.totals.pageViews).toBe(10000);
      expect(result.totals.qrVisits).toBe(10000);
    }
    measurements.sort((a, b) => a - b);
    await mkdir('test-results', { recursive: true });
    await writeFile(
      'test-results/analytics-performance.json',
      JSON.stringify(
        {
          rows: 10000,
          samples: 7,
          p95Ms: Math.round(measurements[6]!),
          timingsMs: measurements.map(Math.round),
        },
        null,
        2,
      ),
    );
  });
});
