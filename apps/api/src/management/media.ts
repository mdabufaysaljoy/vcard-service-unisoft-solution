import type { Connection } from 'mongoose';
import { mediaItemSchema, type Environment } from '@vcard/contracts';
import type { OwnerScope } from '../cards/service.js';
import type { createMediaService } from '../media/service.js';
import type { AssetRecord } from '../media/models.js';
import type { ManagementService } from './service.js';
import { missing, revision } from './service.js';
import { resourceTransaction, resourceAudit } from './transaction.js';
import { ApiFault } from '../errors.js';
export function createMediaLibrary(
  c: Connection,
  env: Environment,
  media: ReturnType<typeof createMediaService>,
  management: ManagementService,
  now: () => Date = () => new Date(),
) {
  const { Asset, Usage } = media.models;
  function dto(r: AssetRecord, referenced = false) {
    return mediaItemSchema.parse({
      id: r._id,
      label: r.label ?? `${r.purpose} image ${r._id.slice(0, 8)}`,
      mime: r.mime,
      width: r.width,
      height: r.height,
      size: r.size,
      originalSize: r.originalSize,
      purpose: r.purpose,
      state: r.state,
      revision: r.revision ?? 1,
      createdAt: r.createdAt.toISOString(),
      trashedAt: r.trashedAt?.toISOString() ?? null,
      referenced,
    });
  }
  async function list(
    scope: OwnerScope,
    q: {
      state: 'ready' | 'trashed' | 'purging';
      q: string;
      page: number;
      pageSize: number;
    },
  ) {
    const text = q.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const filter = {
      workspaceId: scope.workspaceId,
      state: q.state,
      ...(text
        ? {
            $or: [
              { label: { $regex: text, $options: 'i' } },
              { _id: { $regex: text, $options: 'i' } },
              { purpose: { $regex: text, $options: 'i' } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      Asset.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((q.page - 1) * q.pageSize)
        .limit(q.pageSize)
        .lean(),
      Asset.countDocuments(filter),
    ]);
    const references = await management.referenced(
      scope,
      rows.map((r) => r._id),
    );
    return {
      items: rows.map((r) => dto(r, references.has(r._id))),
      page: q.page,
      pageSize: q.pageSize,
      total,
      trashDays: env.MEDIA_TRASH_DAYS,
    };
  }
  async function edit(
    scope: OwnerScope,
    id: string,
    expected: number,
    action: 'rename' | 'trash' | 'restore' | 'purge',
    label?: string,
  ) {
    const r = await resourceTransaction(c, scope, async (session) => {
      const r = await Asset.findOne({ _id: id, workspaceId: scope.workspaceId })
        .session(session)
        .lean();
      if (!r) missing();
      revision(r.revision ?? 1, expected);
      if (action === 'rename') {
        if (r.state !== 'ready')
          throw new ApiFault(
            409,
            'ASSET_STATE',
            'Restore this image before renaming.',
          );
        r.label = label!;
      } else if (action === 'restore') {
        if (r.state !== 'trashed')
          throw new ApiFault(
            409,
            'ASSET_STATE',
            'Only trashed images can be restored.',
          );
        r.state = 'ready';
        r.trashedAt = null;
      } else {
        if ((await management.referenced(scope, [id], session)).has(id))
          throw new ApiFault(
            409,
            'ASSET_REFERENCED',
            'Image is referenced by a saved draft, immutable publication or preset. Keep it or remove all saved references first.',
          );
        if (action === 'trash') {
          if (r.state !== 'ready')
            throw new ApiFault(
              409,
              'ASSET_STATE',
              'Image is already in trash or cleanup.',
            );
          r.state = 'trashed';
          r.trashedAt = now();
        } else {
          if (
            !['trashed', 'purging'].includes(r.state) ||
            !r.trashedAt ||
            now().getTime() - r.trashedAt.getTime() <
              env.MEDIA_TRASH_DAYS * 86400000
          )
            throw new ApiFault(
              409,
              'RETENTION_REQUIRED',
              'Trash retention has not elapsed. Keep the image and a backup before permanent cleanup.',
            );
          r.state = 'purging';
        }
      }
      r.revision = (r.revision ?? 1) + 1;
      await Asset.replaceOne({ _id: id, workspaceId: scope.workspaceId }, r, {
        session,
        runValidators: true,
      });
      if (action !== 'purge')
        await resourceAudit(
          c,
          scope,
          action === 'rename'
            ? 'media.rename'
            : action === 'trash'
              ? 'media.trash'
              : 'media.restore',
          id,
          session,
          now(),
        );
      return r;
    });
    if (action !== 'purge') return dto(r);
    try {
      await media.storage.remove(r.key);
      await media.storage.remove(r.thumbnailKey);
    } catch {
      throw new ApiFault(
        503,
        'CLEANUP_UNAVAILABLE',
        'Cleanup interrupted. Image stays unavailable; refresh and retry permanent cleanup.',
      );
    }
    await resourceTransaction(c, scope, async (session) => {
      const removed = await Asset.findOneAndDelete(
        { _id: id, workspaceId: scope.workspaceId, state: 'purging' },
        { session },
      ).lean();
      if (!removed) return;
      const usage = await Usage.updateOne(
        { _id: scope.workspaceId, bytes: { $gte: removed.size } },
        { $inc: { bytes: -removed.size } },
        { session },
      );
      if (usage.matchedCount !== 1)
        throw new ApiFault(
          503,
          'STORAGE_ACCOUNTING',
          'Storage accounting needs administrative review. Cleanup can be retried.',
        );
      await resourceAudit(c, scope, 'media.purge', id, session, now());
    });
    return { deleted: true };
  }
  return { list, edit };
}
