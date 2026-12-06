import { createHash, randomUUID } from 'node:crypto';
import type { Connection, ClientSession } from 'mongoose';
import {
  contactUrl,
  directionsUrl,
  analyticsReportSchema,
  analyticsEventsSchema,
  zeroAnalytics,
  type AnalyticsQuery,
  type Environment,
  type PublicContent,
} from '@vcard/contracts';
import type { OwnerScope } from '../cards/service.js';
import type { createCardService } from '../cards/service.js';
import { authModels } from '../auth/models.js';
import { ApiFault } from '../errors.js';
import {
  analyticsModels,
  migrateAnalytics,
  type Dimensions,
} from './models.js';
import { analyticsRange, buckets } from './time.js';
export const analyticsHash = (v: string) =>
  createHash('sha256').update(v).digest('hex');
const day = 86400000;
export function coarseAgent(ua: string) {
  const os = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad/i.test(ua)
      ? 'iOS'
      : /Windows/i.test(ua)
        ? 'Windows'
        : /Macintosh|Mac OS/i.test(ua)
          ? 'macOS'
          : /Linux/i.test(ua)
            ? 'Linux'
            : 'Other';
  return {
    os,
    device: /iPad|Tablet/i.test(ua)
      ? 'Tablet'
      : /Mobile|iPhone|Android/i.test(ua)
        ? 'Mobile'
        : ua
          ? 'Desktop'
          : 'Unknown',
    browser: /Edg\//i.test(ua)
      ? 'Edge'
      : /Firefox\//i.test(ua)
        ? 'Firefox'
        : /Chrome\//i.test(ua)
          ? 'Chrome'
          : /Safari\//i.test(ua)
            ? 'Safari'
            : 'Other',
  };
}
export function mappedAction(
  c: PublicContent,
  key: string,
): Pick<Dimensions, 'type' | 'platform' | 'actionId'> | null {
  if (key === 'directions')
    return c.professional.location.mode !== 'none' &&
      c.professional.location.showMap
      ? { type: 'directions_click', platform: null, actionId: null }
      : null;
  const [kind, id] = key.split(':');
  if (!id) return null;
  if (kind === 'contact') {
    const item = c.contacts.find((v) => v.id === id);
    return item
      ? {
          type:
            item.kind === 'phone'
              ? 'phone_click'
              : item.kind === 'email'
                ? 'email_click'
                : 'website_click',
          platform: null,
          actionId: item.id,
        }
      : null;
  }
  if (kind === 'company') {
    const item = c.professional.companies.find((v) => v.id === id && v.website);
    return item
      ? { type: 'website_click', platform: null, actionId: item.id }
      : null;
  }
  if (kind === 'social') {
    const item = c.professional.social.links.find((v) => v.id === id);
    return item
      ? { type: 'social_click', platform: item.platform, actionId: item.id }
      : null;
  }
  if (kind === 'action') {
    const item = c.professional.actions.find((v) => v.id === id);
    return item
      ? {
          type: item.href.startsWith('tel:')
            ? 'phone_click'
            : item.href.startsWith('mailto:')
              ? 'email_click'
              : item.href === directionsUrl(c.professional.location)
                ? 'directions_click'
                : c.contacts.some(
                      (contact) =>
                        contact.kind === 'website' &&
                        contactUrl(contact.kind, contact.value) === item.href,
                    )
                  ? 'website_click'
                  : 'custom_click',
          platform: null,
          actionId: item.id,
        }
      : null;
  }
  return null;
}
export function createAnalyticsService(
  c: Connection,
  env: Environment,
  cards: ReturnType<typeof createCardService>,
  now = () => new Date(),
) {
  const models = analyticsModels(c);
  let initialized = false;
  void c
    .asPromise()
    .then(() => migrateAnalytics(c))
    .then(() => {
      initialized = true;
    })
    .catch(() => undefined);
  const isReady = () => initialized && c.readyState === 1;
  function ready() {
    if (!isReady())
      throw new ApiFault(
        503,
        'ANALYTICS_UNAVAILABLE',
        'Analytics are temporarily unavailable.',
      );
  }
  async function context(publicId: string, accessToken?: string | null) {
    const card = await cards.byPublicId(publicId, accessToken);
    const record = await cards.models.Card.findOne({
      publicId,
      status: 'published',
    }).lean();
    if (!record) throw new ApiFault(404, 'NOT_FOUND', 'Resource not found.');
    return { card, record };
  }
  async function transaction<T>(
    fn: (session: ClientSession) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const session = await c.startSession();
      try {
        return await session.withTransaction(() => fn(session));
      } catch (error) {
        if (
          attempt >= 2 ||
          !(
            typeof error === 'object' &&
            error &&
            'code' in error &&
            error.code === 11000
          )
        )
          throw error;
      } finally {
        await session.endSession();
      }
    }
  }
  async function record(
    session: ClientSession,
    scope: { workspaceId: string; cardId: string },
    eventId: string,
    dims: Dimensions,
    visitorKey: string | null,
    uniqueVisitors = 0,
  ) {
    const time = now(),
      id = analyticsHash(`${scope.workspaceId}:${scope.cardId}:${eventId}`);
    if (await models.Event.exists({ _id: id }).session(session)) return false;
    await models.Event.create(
      [
        {
          _id: id,
          ...scope,
          ...dims,
          visitorKey,
          occurredAt: time,
          expiresAt: new Date(time.getTime() + env.ANALYTICS_RAW_DAYS * day),
        },
      ],
      { session },
    );
    const minuteAt = new Date(Math.floor(time.getTime() / 60000) * 60000);
    const aggregateId = analyticsHash(
      JSON.stringify([scope, minuteAt.toISOString(), dims]),
    );
    await models.Aggregate.updateOne(
      { _id: aggregateId },
      {
        $setOnInsert: {
          ...scope,
          ...dims,
          minuteAt,
          expiresAt: new Date(
            minuteAt.getTime() + env.ANALYTICS_AGGREGATE_DAYS * day,
          ),
        },
        $inc: { count: 1, uniqueVisitors },
      },
      { upsert: true, session },
    );
    return true;
  }
  async function landing(
    publicId: string,
    eventId: string,
    path: string,
    token: string,
    ua: string,
    accessToken?: string | null,
  ) {
    ready();
    const { card, record: cardRecord } = await context(publicId, accessToken);
    const linked = path.startsWith('/q/')
      ? await cards.byPublicId(path.slice(3), accessToken)
      : await cards.bySlug(path.slice(3), accessToken);
    if (linked.publicId !== publicId)
      throw new ApiFault(
        400,
        'INVALID_LANDING',
        'Landing path does not match this card.',
      );
    const scope = {
      workspaceId: cardRecord.workspaceId,
      cardId: cardRecord._id,
    };
    const accessGrant = await cards.access.grant(cardRecord, accessToken);
    if (accessGrant?.accepted) eventId = accessGrant.activationId;
    else eventId = `${eventId}:${cards.access.policy(cardRecord).version}`;
    const source = accessGrant?.accepted
      ? accessGrant.source
      : path.startsWith('/q/')
        ? ('qr' as const)
        : ('direct' as const);
    const key = analyticsHash(`${scope.workspaceId}:${scope.cardId}:${token}`);
    const visitorKey = analyticsHash(
      `${scope.workspaceId}:${now().toISOString().slice(0, 10)}:${token}`,
    );
    return transaction(async (session) => {
      const active = await models.Visit.findOne({
        _id: key,
        expiresAt: { $gt: now() },
      })
        .session(session)
        .lean();
      if (active) return { visitId: active.visitId, counted: false };
      // Idempotency survives cookie races and retries after a lost response.
      const duplicate = await models.Event.exists({
        _id: analyticsHash(`${scope.workspaceId}:${scope.cardId}:${eventId}`),
      }).session(session);
      const visitId = randomUUID();
      await models.Visit.updateOne(
        { _id: key },
        {
          $set: {
            ...scope,
            source,
            visitId,
            expiresAt: new Date(now().getTime() + 1800000),
          },
        },
        { upsert: true, session },
      );
      if (duplicate) return { visitId, counted: false };
      const visitorId = analyticsHash(`${scope.cardId}:${visitorKey}`);
      const visitor = await models.Visitor.exists({ _id: visitorId }).session(
        session,
      );
      if (!visitor)
        await models.Visitor.create(
          [
            {
              _id: visitorId,
              ...scope,
              expiresAt: new Date(now().getTime() + 2 * day),
            },
          ],
          { session },
        );
      const counted = await record(
        session,
        scope,
        eventId,
        {
          type: 'landing',
          source,
          ...coarseAgent(ua),
          actionId: null,
          platform: null,
        },
        visitorKey,
        visitor ? 0 : 1,
      );
      // Policy is checked again after transactional contention, before acceptance.
      await cards.byPublicId(card.publicId, accessToken);
      return { visitId, counted };
    });
  }
  async function click(
    publicId: string,
    eventId: string,
    visitId: string,
    action: string,
    token: string,
    ua: string,
    accessToken?: string | null,
  ) {
    ready();
    const { card, record: cardRecord } = await context(publicId, accessToken);
    const mapped = mappedAction(card.content, action);
    if (!mapped)
      throw new ApiFault(
        400,
        'INVALID_ACTION',
        'This action is not on the published card.',
      );
    const scope = {
      workspaceId: cardRecord.workspaceId,
      cardId: cardRecord._id,
    };
    return transaction(async (session) => {
      const visit = await models.Visit.findOne({
        _id: analyticsHash(`${scope.workspaceId}:${scope.cardId}:${token}`),
        visitId,
        expiresAt: { $gt: now() },
      })
        .session(session)
        .lean();
      if (!visit)
        throw new ApiFault(
          409,
          'VISIT_EXPIRED',
          'Open the card again to begin a visit.',
        );
      return record(
        session,
        scope,
        eventId,
        { ...mapped, source: visit.source, ...coarseAgent(ua) },
        null,
      );
    });
  }
  async function download(
    publicId: string,
    token: string | null,
    ua: string,
    accessToken?: string | null,
  ) {
    ready();
    const { record: card } = await context(publicId, accessToken);
    const scope = { workspaceId: card.workspaceId, cardId: card._id };
    const visit = token
      ? await models.Visit.findOne({
          _id: analyticsHash(`${scope.workspaceId}:${scope.cardId}:${token}`),
          expiresAt: { $gt: now() },
        }).lean()
      : null;
    return transaction((session) =>
      record(
        session,
        scope,
        randomUUID(),
        {
          type: 'download',
          source: visit?.source ?? 'unknown',
          ...coarseAgent(ua),
          actionId: null,
          platform: null,
        },
        null,
      ),
    );
  }
  async function options(scope: OwnerScope, query: AnalyticsQuery) {
    ready();
    if (query.cardId) await cards.get(scope, query.cardId);
    const user = await authModels(c)
      .User.findOne({ _id: scope.userId, 'workspace.id': scope.workspaceId })
      .lean();
    return analyticsRange(
      query,
      user?.workspace.timezone ?? env.DEFAULT_TIMEZONE,
      now(),
    );
  }
  const sums = {
    pageViews: {
      $sum: { $cond: [{ $eq: ['$type', 'landing'] }, '$count', 0] },
    },
    qrVisits: {
      $sum: {
        $cond: [
          { $and: [{ $eq: ['$type', 'landing'] }, { $eq: ['$source', 'qr'] }] },
          '$count',
          0,
        ],
      },
    },
    uniqueVisitors: { $sum: '$uniqueVisitors' },
    downloads: {
      $sum: { $cond: [{ $eq: ['$type', 'download'] }, '$count', 0] },
    },
    clicks: {
      $sum: {
        $cond: [{ $in: ['$type', ['landing', 'download']] }, 0, '$count'],
      },
    },
  };
  async function report(scope: OwnerScope, query: AnalyticsQuery) {
    const range = await options(scope, query);
    const match = {
      workspaceId: scope.workspaceId,
      ...(query.cardId ? { cardId: query.cardId } : {}),
      minuteAt: { $gte: range.start, $lt: range.end },
      expiresAt: { $gt: now() },
    };
    const rows = await models.Aggregate.aggregate<{
      _id: string | null;
      pageViews: number;
      qrVisits: number;
      downloads: number;
      clicks: number;
      uniqueVisitors: number;
    }>([
      { $match: match },
      {
        $group: {
          _id: {
            $dateToString: {
              date: {
                $dateTrunc: {
                  date: '$minuteAt',
                  unit: query.bucket,
                  timezone: range.timezone,
                  ...(query.bucket === 'week' ? { startOfWeek: 'monday' } : {}),
                },
              },
              format: '%Y-%m-%d',
              timezone: range.timezone,
            },
          },
          ...sums,
        },
      },
      { $sort: { _id: 1 } },
    ]).option({ maxTimeMS: 10000 });
    const total = (items: typeof rows) =>
      items.reduce(
        (acc, r) => ({
          pageViews: acc.pageViews + r.pageViews,
          qrVisits: acc.qrVisits + r.qrVisits,
          downloads: acc.downloads + r.downloads,
          clicks: acc.clicks + r.clicks,
          uniqueVisitors: acc.uniqueVisitors + r.uniqueVisitors,
        }),
        zeroAnalytics(),
      );
    const previousRows = await models.Aggregate.aggregate<
      (typeof rows)[number]
    >([
      {
        $match: {
          ...match,
          minuteAt: { $gte: range.previousStart, $lt: range.start },
        },
      },
      { $group: { _id: null, ...sums } },
    ]).option({ maxTimeMS: 10000 });
    const breakdown = async (
      field: 'source' | 'device' | 'browser' | 'os' | 'type',
    ) => {
      const values = await models.Aggregate.aggregate<{
        _id: string;
        count: number;
      }>([
        {
          $match: {
            ...match,
            ...(field === 'type'
              ? { type: { $nin: ['landing', 'download'] } }
              : { type: 'landing' }),
          },
        },
        {
          $group: {
            _id:
              field === 'type'
                ? {
                    $concat: [
                      '$type',
                      {
                        $cond: [
                          '$platform',
                          { $concat: [' · ', '$platform'] },
                          '',
                        ],
                      },
                    ],
                  }
                : `$${field}`,
            count: { $sum: '$count' },
          },
        },
        { $sort: { count: -1, _id: 1 } },
        { $limit: 30 },
      ]).option({ maxTimeMS: 10000 });
      return values.map((v) => ({ label: v._id, count: v.count }));
    };
    const [sources, devices, browsers, systems, actions] = await Promise.all(
      ['source', 'device', 'browser', 'os', 'type'].map((f) =>
        breakdown(f as 'source' | 'device' | 'browser' | 'os' | 'type'),
      ),
    );
    return analyticsReportSchema.parse({
      range: {
        from: range.from,
        to: range.to,
        timezone: range.timezone,
        bucket: range.bucket,
        start: range.start.toISOString(),
        end: range.end.toISOString(),
        previousFrom: range.previousFrom,
        previousTo: range.previousTo,
      },
      totals: total(rows),
      previous: total(previousRows),
      series: buckets(range.from, range.to, query.bucket).map((date) => {
        const row = rows.find((v) => v._id === date);
        return {
          date,
          ...(row
            ? {
                pageViews: row.pageViews,
                qrVisits: row.qrVisits,
                uniqueVisitors: row.uniqueVisitors,
                downloads: row.downloads,
                clicks: row.clicks,
              }
            : zeroAnalytics()),
        };
      }),
      sources,
      devices,
      browsers,
      systems,
      actions,
      retention: {
        rawDays: env.ANALYTICS_RAW_DAYS,
        aggregateDays: env.ANALYTICS_AGGREGATE_DAYS,
      },
    });
  }
  async function events(scope: OwnerScope, query: AnalyticsQuery) {
    const range = await options(scope, query);
    const filter = {
      workspaceId: scope.workspaceId,
      ...(query.cardId ? { cardId: query.cardId } : {}),
      occurredAt: { $gte: range.start, $lt: range.end },
      expiresAt: { $gt: now() },
    };
    const [items, total] = await Promise.all([
      models.Event.find(filter)
        .sort({ occurredAt: -1, _id: -1 })
        .skip((query.page - 1) * query.pageSize)
        .limit(query.pageSize)
        .lean(),
      models.Event.countDocuments(filter),
    ]);
    return analyticsEventsSchema.parse({
      items: items.map((e) => ({
        id: e._id,
        cardId: e.cardId,
        type: e.type,
        occurredAt: e.occurredAt.toISOString(),
        source: e.source,
        device: e.device,
        browser: e.browser,
        os: e.os,
        actionId: e.actionId,
        platform: e.platform,
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
    });
  }
  async function metrics(scope: OwnerScope, ids: string[]) {
    ready();
    const rows = await models.Aggregate.aggregate<{
      _id: string;
      pageViews: number;
      qrVisits: number;
      downloads: number;
    }>([
      {
        $match: {
          workspaceId: scope.workspaceId,
          cardId: { $in: ids },
          minuteAt: { $gte: new Date(now().getTime() - 30 * day) },
          expiresAt: { $gt: now() },
        },
      },
      { $group: { _id: '$cardId', ...sums } },
    ]).option({ maxTimeMS: 10000 });
    return new Map(
      rows.map((r) => [
        r._id,
        {
          pageViews: r.pageViews,
          qrVisits: r.qrVisits,
          downloads: r.downloads,
        },
      ]),
    );
  }
  async function reset(scope: OwnerScope, cardId?: string) {
    ready();
    if (cardId) await cards.get(scope, cardId);
    const filter = {
      workspaceId: scope.workspaceId,
      ...(cardId ? { cardId } : {}),
    };
    await transaction(async (session) => {
      await models.Event.deleteMany(filter, { session });
      await models.Aggregate.deleteMany(filter, { session });
      await models.Visit.deleteMany(filter, { session });
      await models.Visitor.deleteMany(filter, { session });
      await authModels(c).Audit.create(
        [
          {
            _id: randomUUID(),
            workspaceId: scope.workspaceId,
            userId: scope.userId,
            action: 'analytics.reset',
            schemaVersion: 1,
            occurredAt: now(),
          },
        ],
        { session },
      );
    });
  }
  const label = async (scope: OwnerScope, id: string) =>
    (await cards.get(scope, id)).label;
  return {
    label,
    models,
    isReady,
    landing,
    click,
    download,
    report,
    events,
    metrics,
    reset,
  };
}
export type AnalyticsService = ReturnType<typeof createAnalyticsService>;
