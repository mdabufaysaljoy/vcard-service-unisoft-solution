import { randomBytes, randomUUID, createHash } from 'node:crypto';
import type { Connection, ClientSession } from 'mongoose';
import sharp from 'sharp';
import {
  assetSchema,
  assetPurposes,
  draftAssetIds,
  type CardDraft,
  type Environment,
  type Asset,
} from '@vcard/contracts';
import { z } from 'zod';
import { ApiFault } from '../errors.js';
import type { OwnerScope } from '../cards/service.js';
import { mediaModels } from './models.js';
import { LocalStorage, type StorageAdapter } from './storage.js';
function missing(): never {
  throw new ApiFault(404, 'NOT_FOUND', 'Resource not found.');
}
function invalid(): never {
  throw new ApiFault(
    400,
    'INVALID_IMAGE',
    'Use a complete JPEG, PNG or WebP image within the byte and pixel limits. Animated images, SVG and documents are not supported.',
  );
}
function signature(b: Buffer): string | undefined {
  if (
    b.length >= 8 &&
    b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return 'image/png';
  if (b.length >= 3 && b[0] === 255 && b[1] === 216 && b[2] === 255)
    return 'image/jpeg';
  if (
    b.length >= 12 &&
    b.toString('ascii', 0, 4) === 'RIFF' &&
    b.toString('ascii', 8, 12) === 'WEBP'
  )
    return 'image/webp';
}
export async function validateAssetReferences(
  c: Connection,
  scope: OwnerScope,
  draft: CardDraft,
  session?: ClientSession,
) {
  const ids = draftAssetIds(draft);
  if (!ids.length) return;
  const count = await mediaModels(c)
    .Asset.countDocuments({
      workspaceId: scope.workspaceId,
      _id: { $in: ids },
      state: 'ready',
    })
    .session(session ?? null);
  if (count !== ids.length)
    throw new ApiFault(
      400,
      'INVALID_ASSET',
      'An image is missing or unavailable in this workspace. Remove or replace it before saving.',
    );
  // QR logos retain the tighter original upload limit even when reusing a reference.
  const logos = [draft.professional.media.qrLogo, draft.qr.logo.assetId].filter(
    (id): id is string => id !== null,
  );
  if (
    logos.length &&
    (await mediaModels(c)
      .Asset.exists({
        _id: { $in: logos },
        workspaceId: scope.workspaceId,
        originalSize: { $gt: 2097152 },
      })
      .session(session ?? null))
  )
    throw new ApiFault(400, 'INVALID_ASSET', 'QR logos must be at most 2 MB.');
}
export function createMediaService(
  c: Connection,
  env: Environment,
  storage: StorageAdapter = new LocalStorage(env.UPLOAD_DIR),
) {
  const models = mediaModels(c);
  let active = 0;
  async function upload(
    scope: OwnerScope,
    input: Buffer,
    mime: string,
    purposeInput: unknown,
  ): Promise<Asset> {
    const purpose = z.enum(assetPurposes).parse(purposeInput);
    if (
      input.length > env.MEDIA_MAX_BYTES ||
      (purpose === 'qr-logo' && input.length > 2097152)
    )
      throw new ApiFault(
        413,
        'PAYLOAD_TOO_LARGE',
        'Image exceeds the upload limit. QR logos allow 2 MB; other images allow the configured image byte limit.',
      );
    if (active >= 2)
      throw new ApiFault(
        429,
        'UPLOAD_BUSY',
        'Image processing is busy. Retry shortly.',
      );
    if (signature(input) !== mime) invalid();
    active++;
    const key = randomBytes(24).toString('hex') + '.webp',
      thumb = key.replace('.webp', '-thumb.webp');
    const written: string[] = [];
    try {
      let optimized: Buffer, thumbnail: Buffer, width: number, height: number;
      try {
        const image = sharp(input, {
          limitInputPixels: env.MEDIA_MAX_PIXELS,
          failOn: 'warning',
          animated: false,
          sequentialRead: true,
        }).timeout({ seconds: 10 });
        const meta = await image.metadata();
        if (
          !['jpeg', 'png', 'webp'].includes(meta.format ?? '') ||
          !meta.width ||
          !meta.height ||
          (meta.pages ?? 1) > 1 ||
          meta.width * meta.height > env.MEDIA_MAX_PIXELS
        )
          invalid();
        const result = await image
          .rotate()
          .resize({
            width: 2048,
            height: 2048,
            fit: 'inside',
            withoutEnlargement: true,
          })
          .webp({ quality: 82 })
          .toBuffer({ resolveWithObject: true });
        optimized = result.data;
        width = result.info.width;
        height = result.info.height;
        thumbnail = await sharp(optimized, {
          limitInputPixels: env.MEDIA_MAX_PIXELS,
        })
          .resize({
            width: 400,
            height: 400,
            fit: 'inside',
            withoutEnlargement: true,
          })
          .webp({ quality: 75 })
          .toBuffer();
      } catch {
        invalid();
      }
      const size = optimized.length + thumbnail.length;
      await storage.put(key, optimized);
      written.push(key);
      await storage.put(thumb, thumbnail);
      written.push(thumb);
      await models.Usage.updateOne(
        { _id: scope.workspaceId },
        { $setOnInsert: { bytes: 0 } },
        { upsert: true },
      );
      const session = await c.startSession();
      let record;
      try {
        record = await session.withTransaction(async () => {
          const reserved = await models.Usage.findOneAndUpdate(
            {
              _id: scope.workspaceId,
              bytes: { $lte: env.MEDIA_STORAGE_LIMIT - size },
            },
            { $inc: { bytes: size } },
            { session, returnDocument: 'after' },
          );
          if (!reserved)
            throw new ApiFault(
              413,
              'STORAGE_LIMIT',
              'Workspace image storage is full. Increase the configured safety limit before uploading.',
            );
          const value = {
            _id: randomUUID(),
            schemaVersion: 1,
            workspaceId: scope.workspaceId,
            purpose,
            mime: 'image/webp' as const,
            width,
            height,
            size,
            originalSize: input.length,
            checksum: createHash('sha256').update(optimized).digest('hex'),
            key,
            thumbnailKey: thumb,
            state: 'ready' as const,
            createdAt: new Date(),
          };
          await models.Asset.create([value], { session });
          return value;
        });
      } finally {
        await session.endSession();
      }
      return assetSchema.parse({
        id: record._id,
        mime: record.mime,
        width: record.width,
        height: record.height,
        size: record.size,
        purpose: record.purpose,
      });
    } catch (e) {
      await Promise.all(written.map((k) => storage.remove(k)));
      throw e;
    } finally {
      active--;
    }
  }
  async function read(
    scope: Pick<OwnerScope, 'workspaceId'>,
    id: string,
    variant: unknown,
  ) {
    if (!z.uuid().safeParse(id).success) missing();
    if (variant !== undefined && variant !== 'thumb')
      throw new ApiFault(400, 'INVALID_INPUT', 'Unknown image variant.');
    const asset = await models.Asset.findOne({
      _id: id,
      workspaceId: scope.workspaceId,
      state: 'ready',
    }).lean();
    if (!asset) missing();
    try {
      return await storage.get(
        variant === 'thumb' ? asset.thumbnailKey : asset.key,
      );
    } catch {
      throw new ApiFault(
        503,
        'MEDIA_UNAVAILABLE',
        'Image temporarily unavailable.',
      );
    }
  }
  return { models, storage, upload, read };
}
