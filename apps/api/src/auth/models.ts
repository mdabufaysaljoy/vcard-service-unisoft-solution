import { Schema, type Connection, type InferSchemaType } from 'mongoose';
import { auditActions } from '@vcard/contracts';

export interface UserRecord {
  _id: string;
  instanceKey?: string;
  schemaVersion: number;
  normalizedEmail: string;
  passwordHash: string;
  displayName: string;
  status: 'active';
  sessionVersion: number;
  workspace: {
    id: string;
    ownerUserId: string;
    role: 'owner';
    name: string;
    appName: string;
    locale: string;
    timezone: string;
  };
  createdAt: Date;
  updatedAt: Date;
}
export interface SessionRecord {
  _id: string;
  id: string;
  schemaVersion: number;
  userId: string;
  workspaceId: string;
  sessionVersion: number;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
}
export interface AuditRecord {
  resourceId?: string;
  _id: string;
  schemaVersion: number;
  workspaceId: string;
  userId: string;
  action: (typeof auditActions)[number];
  occurredAt: Date;
}
export function authModels(connection: Connection) {
  const workspaceSchema = new Schema<UserRecord['workspace']>(
    {
      id: { type: String, required: true },
      ownerUserId: { type: String, required: true },
      role: { type: String, enum: ['owner'], required: true },
      name: { type: String, required: true, maxlength: 100 },
      appName: { type: String, required: true, maxlength: 80 },
      locale: { type: String, required: true },
      timezone: { type: String, required: true },
    },
    { _id: false, strict: 'throw' },
  );
  const user = new Schema<UserRecord>(
    {
      _id: String,
      instanceKey: String,
      schemaVersion: { type: Number, required: true, enum: [1] },
      normalizedEmail: { type: String, required: true },
      passwordHash: { type: String, required: true },
      displayName: { type: String, required: true },
      status: { type: String, enum: ['active'], required: true },
      sessionVersion: { type: Number, required: true },
      workspace: { type: workspaceSchema, required: true },
      createdAt: { type: Date, required: true },
      updatedAt: { type: Date, required: true },
    },
    { strict: 'throw', autoIndex: false },
  );
  user.index({ normalizedEmail: 1 }, { unique: true });
  user.index({ instanceKey: 1 }, { unique: true, sparse: true });
  user.index({ 'workspace.id': 1 }, { unique: true });
  user.index({ 'workspace.ownerUserId': 1 });
  const session = new Schema<SessionRecord>(
    {
      _id: String,
      id: { type: String, required: true },
      schemaVersion: { type: Number, enum: [1], required: true },
      userId: { type: String, required: true },
      workspaceId: { type: String, required: true },
      sessionVersion: { type: Number, required: true },
      createdAt: { type: Date, required: true },
      lastSeenAt: { type: Date, required: true },
      expiresAt: { type: Date, required: true },
      revokedAt: { type: Date, default: null },
    },
    { strict: 'throw', autoIndex: false },
  );
  session.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  session.index({ userId: 1, workspaceId: 1, createdAt: -1 });
  session.index({ id: 1 }, { unique: true });
  const csrf = new Schema(
    {
      _id: String,
      sessionHash: { type: String, required: true },
      expiresAt: { type: Date, required: true },
    },
    { strict: 'throw', autoIndex: false },
  );
  csrf.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  const audit = new Schema<AuditRecord>(
    {
      _id: String,
      schemaVersion: { type: Number, enum: [1], required: true },
      workspaceId: { type: String, required: true },
      userId: { type: String, required: true },
      resourceId: String,
      action: { type: String, enum: auditActions, required: true },
      occurredAt: { type: Date, required: true },
    },
    { strict: 'throw', autoIndex: false },
  );
  audit.index({ workspaceId: 1, occurredAt: -1, _id: -1 });
  audit.index({ occurredAt: 1 }, { expireAfterSeconds: 365 * 86400 });
  return {
    User: connection.models.User
      ? connection.model<UserRecord>('User')
      : connection.model<UserRecord>('User', user, 'users'),
    Session: connection.models.Session
      ? connection.model<SessionRecord>('Session')
      : connection.model<SessionRecord>('Session', session, 'sessions'),
    Csrf: connection.models.CsrfChallenge
      ? connection.model<InferSchemaType<typeof csrf>>('CsrfChallenge')
      : connection.model<InferSchemaType<typeof csrf>>(
          'CsrfChallenge',
          csrf,
          'csrf_challenges',
        ),
    Audit: connection.models.AuditEvent
      ? connection.model<AuditRecord>('AuditEvent')
      : connection.model<AuditRecord>('AuditEvent', audit, 'audit_events'),
  };
}
export type AuthModels = ReturnType<typeof authModels>;
/** Additive, repeatable migration. Never sync/drop indexes or rewrite owner documents. */
export async function migrateAuth(
  connection: Connection,
  models: AuthModels,
): Promise<void> {
  await Promise.all(
    Object.values(models).map((model) => model.createIndexes()),
  );
  await connection
    .collection<{ _id: string; completedAt: Date }>('schema_migrations')
    .updateOne(
      { _id: '001-owner-auth' },
      { $setOnInsert: { completedAt: new Date() } },
      { upsert: true },
    );
}
