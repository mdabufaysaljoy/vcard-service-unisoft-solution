import { Schema, type Connection } from 'mongoose';
import type { analyticsTypes } from '@vcard/contracts';
export type EventType = (typeof analyticsTypes)[number];
export interface Dimensions {
  type: EventType;
  source: 'qr' | 'direct' | 'unknown';
  device: string;
  browser: string;
  os: string;
  actionId: string | null;
  platform: string | null;
}
export interface EventRecord extends Dimensions {
  _id: string;
  workspaceId: string;
  cardId: string;
  occurredAt: Date;
  expiresAt: Date;
  visitorKey: string | null;
}
export interface AggregateRecord extends Dimensions {
  _id: string;
  workspaceId: string;
  cardId: string;
  minuteAt: Date;
  expiresAt: Date;
  count: number;
  uniqueVisitors: number;
}
export interface VisitRecord {
  _id: string;
  workspaceId: string;
  cardId: string;
  visitId: string;
  source: 'qr' | 'direct';
  expiresAt: Date;
}
export interface VisitorRecord {
  _id: string;
  workspaceId: string;
  cardId: string;
  expiresAt: Date;
}
export function analyticsModels(c: Connection) {
  const dims = {
    type: { type: String, required: true },
    source: { type: String, required: true },
    device: { type: String, required: true },
    browser: { type: String, required: true },
    os: { type: String, required: true },
    actionId: { type: String, default: null },
    platform: { type: String, default: null },
  };
  const common = {
    _id: String,
    workspaceId: { type: String, required: true },
    cardId: { type: String, required: true },
    expiresAt: { type: Date, required: true },
  };
  const events = new Schema<EventRecord>(
    {
      ...common,
      ...dims,
      occurredAt: { type: Date, required: true },
      visitorKey: { type: String, default: null },
    },
    { strict: 'throw', autoIndex: false },
  );
  events.index({ workspaceId: 1, cardId: 1, occurredAt: -1, _id: -1 });
  events.index({ workspaceId: 1, occurredAt: -1, _id: -1 });
  events.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  const aggregates = new Schema<AggregateRecord>(
    {
      ...common,
      ...dims,
      minuteAt: { type: Date, required: true },
      count: { type: Number, required: true },
      uniqueVisitors: { type: Number, required: true },
    },
    { strict: 'throw', autoIndex: false },
  );
  aggregates.index({ workspaceId: 1, cardId: 1, minuteAt: 1 });
  aggregates.index({ workspaceId: 1, minuteAt: 1 });
  aggregates.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  const visits = new Schema<VisitRecord>(
    {
      ...common,
      visitId: { type: String, required: true },
      source: { type: String, required: true },
    },
    { strict: 'throw', autoIndex: false },
  );
  visits.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  visits.index({ workspaceId: 1, cardId: 1 });
  const visitors = new Schema<VisitorRecord>(common, {
    strict: 'throw',
    autoIndex: false,
  });
  visitors.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  visitors.index({ workspaceId: 1, cardId: 1 });
  return {
    Event: c.models.AnalyticsEvent
      ? c.model<EventRecord>('AnalyticsEvent')
      : c.model<EventRecord>('AnalyticsEvent', events, 'analytics_events'),
    Aggregate: c.models.AnalyticsAggregate
      ? c.model<AggregateRecord>('AnalyticsAggregate')
      : c.model<AggregateRecord>(
          'AnalyticsAggregate',
          aggregates,
          'analytics_aggregates',
        ),
    Visit: c.models.AnalyticsVisit
      ? c.model<VisitRecord>('AnalyticsVisit')
      : c.model<VisitRecord>('AnalyticsVisit', visits, 'analytics_visits'),
    Visitor: c.models.AnalyticsVisitor
      ? c.model<VisitorRecord>('AnalyticsVisitor')
      : c.model<VisitorRecord>(
          'AnalyticsVisitor',
          visitors,
          'analytics_visitors',
        ),
  };
}
export async function migrateAnalytics(c: Connection) {
  const m = analyticsModels(c);
  await Promise.all([
    m.Event.createIndexes(),
    m.Aggregate.createIndexes(),
    m.Visit.createIndexes(),
    m.Visitor.createIndexes(),
  ]);
  await c.db
    ?.collection<{ _id: string; appliedAt: Date }>('schema_migrations')
    .updateOne(
      { _id: '005-native-analytics' },
      { $setOnInsert: { appliedAt: new Date() } },
      { upsert: true },
    );
}
