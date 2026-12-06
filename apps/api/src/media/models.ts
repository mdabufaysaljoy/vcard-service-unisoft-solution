import { Schema, type Connection } from 'mongoose';
import type { Asset } from '@vcard/contracts';
export interface AssetRecord {
  _id: string;
  schemaVersion: number;
  workspaceId: string;
  purpose: Asset['purpose'];
  mime: 'image/webp';
  width: number;
  height: number;
  size: number;
  originalSize: number;
  checksum: string;
  key: string;
  thumbnailKey: string;
  label?: string;
  revision?: number;
  trashedAt?: Date | null;
  state: 'ready' | 'trashed' | 'purging';
  createdAt: Date;
}
export function mediaModels(c: Connection) {
  const asset = new Schema<AssetRecord>(
    {
      _id: String,
      schemaVersion: { type: Number, enum: [1], required: true },
      workspaceId: { type: String, required: true, immutable: true },
      purpose: {
        type: String,
        enum: ['profile', 'cover', 'gallery', 'qr-logo', 'welcome'],
        required: true,
      },
      mime: { type: String, enum: ['image/webp'], required: true },
      width: { type: Number, required: true },
      height: { type: Number, required: true },
      size: { type: Number, required: true },
      originalSize: { type: Number, required: true },
      checksum: { type: String, required: true },
      key: { type: String, required: true },
      thumbnailKey: { type: String, required: true },
      label: String,
      revision: { type: Number, default: 1 },
      trashedAt: { type: Date, default: null },
      state: {
        type: String,
        enum: ['ready', 'trashed', 'purging'],
        required: true,
      },
      createdAt: { type: Date, required: true },
    },
    { strict: 'throw', autoIndex: false },
  );
  asset.index({ workspaceId: 1, _id: 1 }, { unique: true });
  asset.index({ workspaceId: 1, createdAt: -1, _id: -1 });
  asset.index({ key: 1 }, { unique: true });
  const usage = new Schema<{ _id: string; bytes: number }>(
    { _id: String, bytes: { type: Number, required: true, min: 0 } },
    { strict: 'throw', autoIndex: false },
  );
  return {
    Asset: c.models.Asset
      ? c.model<AssetRecord>('Asset')
      : c.model<AssetRecord>('Asset', asset, 'assets'),
    Usage: c.models.MediaUsage
      ? c.model<{ _id: string; bytes: number }>('MediaUsage')
      : c.model<{ _id: string; bytes: number }>(
          'MediaUsage',
          usage,
          'media_usage',
        ),
  };
}
export async function migrateMedia(c: Connection) {
  const m = mediaModels(c);
  await m.Asset.createIndexes();
  await m.Usage.createCollection();
  await c
    .collection<{ _id: string; completedAt: Date }>('schema_migrations')
    .updateOne(
      { _id: '003-professional-media' },
      { $setOnInsert: { completedAt: new Date() } },
      { upsert: true },
    );
}
