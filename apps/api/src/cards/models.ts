import { storedPolicySchema } from '../access/schema.js';
import { Schema, type Connection } from 'mongoose';
import {
  draftSchema,
  publicContentSchema,
  type CardDraft,
  type PublicContent,
  qrDesignSchema,
  type QrDesign,
} from '@vcard/contracts';
export interface CardRecord {
  _id: string;
  schemaVersion: number;
  workspaceId: string;
  publicId: string;
  label: string;
  status: 'draft' | 'published' | 'unpublished' | 'archived';
  folderId?: string | null;
  revision: number;
  policy?: import('../access/schema.js').StoredPolicy;
  draft: CardDraft;
  slug: string | null;
  publishedVersionId: string | null;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
export interface VersionRecord {
  _id: string;
  schemaVersion: number;
  workspaceId: string;
  cardId: string;
  version: number;
  content: PublicContent;
  qr?: QrDesign;
  createdAt: Date;
}
export interface AliasRecord {
  _id: string;
  schemaVersion: number;
  workspaceId: string;
  cardId: string;
  host: string;
  slug: string;
  historical: boolean;
  createdAt: Date;
}
export function cardModels(connection: Connection) {
  const card = new Schema<CardRecord>(
    {
      _id: String,
      schemaVersion: { type: Number, enum: [1], required: true },
      workspaceId: { type: String, required: true, immutable: true },
      publicId: { type: String, required: true, immutable: true },
      label: { type: String, required: true, maxlength: 120 },
      status: {
        type: String,
        enum: ['draft', 'published', 'unpublished', 'archived'],
        required: true,
      },
      folderId: { type: String, default: null },
      policy: {
        type: Schema.Types.Mixed,
        validate: {
          validator: (value: unknown) =>
            value === undefined || storedPolicySchema.safeParse(value).success,
          message: 'Invalid access policy',
        },
      },
      revision: { type: Number, required: true, min: 1 },
      draft: {
        type: Schema.Types.Mixed,
        required: true,
        validate: {
          validator: (value: unknown) => draftSchema.safeParse(value).success,
          message: 'Invalid draft',
        },
      },
      slug: { type: String, default: null },
      publishedVersionId: { type: String, default: null },
      publishedAt: { type: Date, default: null },
      createdAt: { type: Date, required: true },
      updatedAt: { type: Date, required: true },
    },
    { strict: 'throw', autoIndex: false },
  );
  card.index({ workspaceId: 1, folderId: 1, updatedAt: -1, _id: -1 });
  card.index({ publicId: 1 }, { unique: true });
  card.index({ workspaceId: 1, status: 1, updatedAt: -1, _id: -1 });
  card.index({ workspaceId: 1, updatedAt: -1, _id: -1 });
  card.index({ workspaceId: 1, label: 1, _id: 1 });
  const version = new Schema<VersionRecord>(
    {
      _id: String,
      schemaVersion: {
        type: Number,
        enum: [1],
        required: true,
        immutable: true,
      },
      workspaceId: { type: String, required: true, immutable: true },
      cardId: { type: String, required: true, immutable: true },
      version: { type: Number, required: true, immutable: true },
      qr: {
        type: Schema.Types.Mixed,
        immutable: true,
        validate: {
          validator: (value: unknown) =>
            qrDesignSchema.safeParse(value).success,
          message: 'Invalid QR design',
        },
      },
      content: {
        type: Schema.Types.Mixed,
        required: true,
        immutable: true,
        validate: {
          validator: (value: unknown) =>
            publicContentSchema.safeParse(value).success,
          message: 'Invalid public content',
        },
      },
      createdAt: { type: Date, required: true, immutable: true },
    },
    { strict: 'throw', autoIndex: false },
  );
  version.index({ workspaceId: 1, cardId: 1, version: 1 }, { unique: true });
  const alias = new Schema<AliasRecord>(
    {
      _id: String,
      schemaVersion: { type: Number, enum: [1], required: true },
      workspaceId: { type: String, required: true, immutable: true },
      cardId: { type: String, required: true, immutable: true },
      host: { type: String, required: true, immutable: true },
      slug: { type: String, required: true, immutable: true },
      historical: { type: Boolean, required: true },
      createdAt: { type: Date, required: true, immutable: true },
    },
    { strict: 'throw', autoIndex: false },
  );
  alias.index({ host: 1, slug: 1 }, { unique: true });
  alias.index({ workspaceId: 1, cardId: 1 });
  return {
    Card: connection.models.Card
      ? connection.model<CardRecord>('Card')
      : connection.model<CardRecord>('Card', card, 'cards'),
    Version: connection.models.CardVersion
      ? connection.model<VersionRecord>('CardVersion')
      : connection.model<VersionRecord>(
          'CardVersion',
          version,
          'card_versions',
        ),
    Alias: connection.models.CardAlias
      ? connection.model<AliasRecord>('CardAlias')
      : connection.model<AliasRecord>('CardAlias', alias, 'card_aliases'),
  };
}
export type CardModels = ReturnType<typeof cardModels>;
export async function migrateCards(
  connection: Connection,
  models = cardModels(connection),
) {
  await models.Card.createIndexes();
  await models.Version.createIndexes();
  await models.Alias.createIndexes();
  await connection
    .collection<{ _id: string; completedAt: Date }>('schema_migrations')
    .updateOne(
      { _id: '002-cards' },
      { $setOnInsert: { completedAt: new Date() } },
      { upsert: true },
    );
}

export async function migrateQr(connection: Connection) {
  await connection
    .collection<{ _id: string; completedAt: Date }>('schema_migrations')
    .updateOne(
      { _id: '004-qr-design' },
      { $setOnInsert: { completedAt: new Date() } },
      { upsert: true },
    );
}
