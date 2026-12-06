import { resourceTransaction } from '../management/transaction.js';
import { createAccessService } from '../access/service.js';
import { randomUUID, randomBytes } from 'node:crypto';
import type { ClientSession, Connection } from 'mongoose';
import {
  emptyDraft,
  emptyQrDesign,
  qrDesignSchema,
  qrStateSchema,
  type QrDesign,
  draftSchema,
  publicAssetIds,
  projectPublicContent,
  publishDraftSchema,
  cardSchema,
  publicCardSchema,
  type Card,
  type CardDraft,
  type PublicCard,
  type cardQuerySchema,
} from '@vcard/contracts';
import type { z } from 'zod';
import { validateAssetReferences } from '../media/service.js';
import { ApiFault } from '../errors.js';
import { cardModels, type CardRecord } from './models.js';
export interface OwnerScope {
  userId: string;
  workspaceId: string;
}
function missing(): never {
  throw new ApiFault(404, 'NOT_FOUND', 'Resource not found.');
}
function conflict(): never {
  throw new ApiFault(
    409,
    'REVISION_CONFLICT',
    'This card changed in another session. Your local edits are preserved. Reload the latest saved version before trying again.',
  );
}
export function createCardService(
  connection: Connection,
  baseUrl: string,
  now: () => Date = () => new Date(),
  galleryLimit = 20,
  timezone = 'UTC',
  gtmAllowed = false,
) {
  const models = cardModels(connection);
  const access = createAccessService(connection, now, timezone, gtmAllowed);
  const base = new URL(baseUrl).origin;
  const host = new URL(baseUrl).host;
  function owned(scope: OwnerScope, id: string) {
    return { _id: id, workspaceId: scope.workspaceId };
  }
  function dto(card: CardRecord): Card {
    return cardSchema.parse({
      id: card._id,
      publicId: card.publicId,
      label: card.label,
      folderId: card.folderId ?? null,
      status: card.status,
      revision: card.revision,
      draft: card.draft,
      slug: card.slug,
      stableUrl: `${base}/q/${card.publicId}`,
      shareUrl: card.slug
        ? `${base}/v/${card.slug}`
        : `${base}/q/${card.publicId}`,
      updatedAt: card.updatedAt.toISOString(),
      publishedAt: card.publishedAt?.toISOString() ?? null,
    });
  }
  async function getRecord(
    scope: OwnerScope,
    id: string,
    session?: ClientSession,
  ) {
    const query = models.Card.findOne(owned(scope, id));
    if (session) query.session(session);
    const record = await query.lean();
    if (!record) missing();
    return record;
  }
  function check(record: CardRecord, revision: number) {
    if (record.revision !== revision) conflict();
  }
  function newRecord(
    scope: OwnerScope,
    label: string,
    draft = emptyDraft(),
  ): CardRecord {
    const time = now();
    return {
      _id: randomUUID(),
      schemaVersion: 1,
      workspaceId: scope.workspaceId,
      publicId: randomBytes(16).toString('base64url'),
      label,
      status: 'draft',
      revision: 1,
      draft,
      slug: null,
      publishedVersionId: null,
      publishedAt: null,
      createdAt: time,
      updatedAt: time,
    };
  }
  async function get(scope: OwnerScope, id: string) {
    return dto(await getRecord(scope, id));
  }
  async function create(
    scope: OwnerScope,
    label: string,
    entityType?: CardDraft['profile']['entityType'],
  ) {
    return resourceTransaction(connection, scope, async (session) => {
      const record = newRecord(scope, label);
      if (entityType) record.draft.profile.entityType = entityType;
      await models.Card.create([record], { session });
      return dto(record);
    });
  }
  async function saveInSession(
    scope: OwnerScope,
    id: string,
    revision: number,
    label: string,
    draft: CardDraft,
    session: ClientSession,
  ) {
    const previous = await getRecord(scope, id, session);
    check(previous, revision);
    if (previous.status === 'archived')
      throw new ApiFault(
        409,
        'CARD_ARCHIVED',
        'Restore this card before editing.',
      );
    if (draft.professional.media.gallery.length > galleryLimit)
      throw new ApiFault(
        400,
        'GALLERY_LIMIT',
        'Gallery exceeds the configured image count limit.',
      );
    await validateAssetReferences(connection, scope, draft, session);
    const result = await models.Card.findOneAndUpdate(
      { ...owned(scope, id), revision, status: { $ne: 'archived' } },
      { $set: { label, draft, updatedAt: now() }, $inc: { revision: 1 } },
      { session, returnDocument: 'after', runValidators: true },
    ).lean();
    if (!result) conflict();
    return dto(result);
  }
  async function save(
    scope: OwnerScope,
    id: string,
    revision: number,
    label: string,
    draft: CardDraft,
  ) {
    return resourceTransaction(connection, scope, (session) =>
      saveInSession(scope, id, revision, label, draft, session),
    );
  }
  async function lifecycle(
    scope: OwnerScope,
    id: string,
    revision: number,
    action: 'publish' | 'unpublish' | 'archive' | 'restore' | 'clone',
  ): Promise<Card> {
    return resourceTransaction(connection, scope, async (session) => {
      const record = await getRecord(scope, id, session);
      check(record, revision);
      if (action === 'clone') {
        await validateAssetReferences(
          connection,
          scope,
          draftSchema.parse(record.draft),
          session,
        );
        const clone = newRecord(
          scope,
          `${record.label.slice(0, 113)} (copy)`,
          draftSchema.parse(structuredClone(record.draft)),
        );
        await models.Card.create([clone], { session });
        return dto(clone);
      }
      if (action === 'restore' && record.status !== 'archived')
        throw new ApiFault(
          409,
          'INVALID_STATE',
          'Only archived cards can be restored.',
        );
      if (record.status === 'archived' && action !== 'restore')
        throw new ApiFault(
          409,
          'CARD_ARCHIVED',
          'Restore this card before changing it.',
        );
      const time = now();
      let versionId = record.publishedVersionId;
      let publishedAt = record.publishedAt;
      const status =
        action === 'publish'
          ? 'published'
          : action === 'archive'
            ? 'archived'
            : 'unpublished';
      if (action === 'publish') {
        if (
          draftSchema.parse(record.draft).professional.media.gallery.length >
          galleryLimit
        )
          throw new ApiFault(
            400,
            'GALLERY_LIMIT',
            'Gallery exceeds the configured image count limit.',
          );
        await validateAssetReferences(
          connection,
          scope,
          draftSchema.parse(record.draft),
          session,
        );
        const content = projectPublicContent(
          publishDraftSchema.parse(record.draft),
        );
        versionId = randomUUID();
        publishedAt = time;
        await models.Version.create(
          [
            {
              _id: versionId,
              schemaVersion: 1,
              workspaceId: scope.workspaceId,
              cardId: id,
              version: revision + 1,
              content,
              qr: draftSchema.parse(record.draft).qr,
              createdAt: time,
            },
          ],
          { session },
        );
      }
      const policy = access.policy(record);
      await access.revoke(id, session);
      await access.audit(scope, 'access.status.change', session);
      const result = await models.Card.findOneAndUpdate(
        { ...owned(scope, id), revision },
        {
          $set: {
            policy: { ...policy, version: policy.version + 1 },
            status,
            publishedVersionId: versionId,
            publishedAt,
            updatedAt: time,
          },
          $inc: { revision: 1 },
        },
        { session, returnDocument: 'after', runValidators: true },
      ).lean();
      if (!result) conflict();
      return dto(result);
    });
  }
  async function setSlug(
    scope: OwnerScope,
    id: string,
    revision: number,
    slug: string | null,
  ) {
    try {
      return await resourceTransaction(connection, scope, async (session) => {
        const record = await getRecord(scope, id, session);
        check(record, revision);
        if (record.status === 'archived')
          throw new ApiFault(
            409,
            'CARD_ARCHIVED',
            'Restore this card before changing its alias.',
          );
        if (slug) {
          const existing = await models.Alias.findOne({ host, slug })
            .session(session)
            .lean();
          if (
            existing &&
            (existing.cardId !== id ||
              existing.workspaceId !== scope.workspaceId)
          )
            throw new ApiFault(
              409,
              'SLUG_TAKEN',
              'This alias is already reserved.',
            );
          if (!existing)
            await models.Alias.create(
              [
                {
                  _id: randomUUID(),
                  schemaVersion: 1,
                  workspaceId: scope.workspaceId,
                  cardId: id,
                  host,
                  slug,
                  historical: false,
                  createdAt: now(),
                },
              ],
              { session },
            );
        }
        await models.Alias.updateMany(
          { workspaceId: scope.workspaceId, cardId: id, host },
          { $set: { historical: true } },
          { session },
        );
        if (slug)
          await models.Alias.updateOne(
            { workspaceId: scope.workspaceId, cardId: id, host, slug },
            { $set: { historical: false } },
            { session },
          );
        const result = await models.Card.findOneAndUpdate(
          { ...owned(scope, id), revision },
          { $set: { slug, updatedAt: now() }, $inc: { revision: 1 } },
          { session, returnDocument: 'after', runValidators: true },
        ).lean();
        if (!result) conflict();
        return dto(result);
      });
    } catch (error) {
      if (
        typeof error === 'object' &&
        error &&
        'code' in error &&
        error.code === 11000
      )
        throw new ApiFault(
          409,
          'SLUG_TAKEN',
          'This alias is already reserved.',
        );
      throw error;
    }
  }
  async function list(
    scope: OwnerScope,
    query: z.infer<typeof cardQuerySchema>,
  ) {
    let search = query.q;
    try {
      const url = new URL(search);
      if (url.origin === base)
        search = url.pathname.replace(/^\/(?:q|v)\//, '');
    } catch {
      /* Plain text search is expected. */
    }
    const expression = new RegExp(
      search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      'i',
    );
    const previousAlias = search
      ? await models.Alias.findOne({
          workspaceId: scope.workspaceId,
          host,
          slug: search.toLowerCase(),
        })
          .select({ cardId: 1 })
          .lean()
      : null;
    const filter = {
      workspaceId: scope.workspaceId,
      ...(query.folderId !== 'all'
        ? { folderId: query.folderId === 'unassigned' ? null : query.folderId }
        : {}),
      ...(query.status !== 'all' ? { status: query.status } : {}),
      ...(query.template !== 'all'
        ? { 'draft.appearance.template': query.template }
        : {}),
      ...(search
        ? {
            $or: [
              { label: expression },
              { 'draft.profile.displayName': expression },
              { 'draft.profile.organization': expression },
              { publicId: expression },
              { slug: expression },
              ...(previousAlias ? [{ _id: previousAlias.cardId }] : []),
            ],
          }
        : {}),
    };
    const sort =
      query.sort === 'name'
        ? { label: 1 as const, _id: 1 as const }
        : { updatedAt: -1 as const, _id: -1 as const };
    const [cards, total] = await Promise.all([
      models.Card.find(filter)
        .sort(sort)
        .skip((query.page - 1) * query.pageSize)
        .limit(query.pageSize)
        .lean(),
      models.Card.countDocuments(filter),
    ]);
    return {
      items: cards.map((record) => {
        const { draft, ...item } = dto(record);
        return {
          ...item,
          displayName:
            draft.profile.displayName ||
            [draft.professional.firstName, draft.professional.lastName]
              .filter(Boolean)
              .join(' '),
          organization: draft.profile.organization,
          appearance: draft.appearance,
        };
      }),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }
  /** All public routes share this policy and select only immutable published content. */
  async function publicRecord(
    record: CardRecord | null,
    token?: string | null,
  ): Promise<PublicCard> {
    await access.assert(record, token);
    if (!record || record.status !== 'published' || !record.publishedVersionId)
      missing();
    const version = await models.Version.findOne({
      _id: record.publishedVersionId,
      workspaceId: record.workspaceId,
      cardId: record._id,
    }).lean();
    if (!version) missing();
    const active = await models.Card.findOne({
      _id: record._id,
      workspaceId: record.workspaceId,
      status: 'published',
      publishedVersionId: record.publishedVersionId,
    });
    if (!active) missing();
    await access.assert(active, token);
    return publicCardSchema.parse({
      publicId: record.publicId,
      content: version.content,
    });
  }
  async function byPublicId(publicId: string, token?: string | null) {
    if (!/^[A-Za-z0-9_-]{22}$/.test(publicId)) missing();
    return publicRecord(await models.Card.findOne({ publicId }).lean(), token);
  }
  async function bySlug(slug: string, token?: string | null) {
    const alias = await models.Alias.findOne({ host, slug }).lean();
    if (!alias) missing();
    return publicRecord(
      await models.Card.findOne({
        _id: alias.cardId,
        workspaceId: alias.workspaceId,
      }).lean(),
      token,
    );
  }
  async function qrStateRecord(record: CardRecord) {
    const card = dto(record);
    const version = record.publishedVersionId
      ? await models.Version.findOne({
          _id: record.publishedVersionId,
          workspaceId: record.workspaceId,
          cardId: record._id,
        }).lean()
      : null;
    return qrStateSchema.parse({
      id: card.id,
      publicId: card.publicId,
      label: card.label,
      revision: card.revision,
      status: card.status,
      payload: card.stableUrl,
      design: card.draft.qr,
      publishedDesign: version
        ? qrDesignSchema.parse(version.qr ?? emptyQrDesign())
        : null,
    });
  }
  async function qrState(scope: OwnerScope, id: string) {
    return qrStateRecord(await getRecord(scope, id));
  }
  async function saveQr(
    scope: OwnerScope,
    id: string,
    revision: number,
    design: QrDesign,
  ) {
    const record = await getRecord(scope, id);
    check(record, revision);
    const draft = { ...draftSchema.parse(record.draft), qr: design };
    const result = await save(scope, id, revision, record.label, draft);
    return qrStateRecord({
      ...record,
      revision: result.revision,
      draft: result.draft,
    });
  }
  async function publicAsset(
    publicId: string,
    assetId: string,
    token?: string | null,
  ) {
    const record = await models.Card.findOne({ publicId }).lean();
    const card = await publicRecord(record, token);
    if (!record || !publicAssetIds(card.content).includes(assetId)) missing();
    return { workspaceId: record.workspaceId };
  }
  return {
    access,
    newRecord,
    saveInSession,
    qrState,
    saveQr,
    publicAsset,
    models,
    get,
    create,
    save,
    lifecycle,
    setSlug,
    list,
    byPublicId,
    bySlug,
  };
}
export type CardService = ReturnType<typeof createCardService>;
