import { randomUUID } from 'node:crypto';
import type { Connection, ClientSession } from 'mongoose';
import { z } from 'zod';
import {
  folderSchema,
  presetSchema,
  emptyDraft,
  draftSchema,
  qrDesignSchema,
  cardStyleSchema,
  parseCsv,
  publishDraftSchema,
  templates,
  importPlanSchema,
  publicAssetIds,
  draftAssetIds,
  type ImportInput,
  type Preset,
  type bulkSchema,
} from '@vcard/contracts';
import type { CardService, OwnerScope } from '../cards/service.js';
import { ApiFault } from '../errors.js';
import { validateAssetReferences } from '../media/service.js';
import { resourceTransaction, resourceAudit } from './transaction.js';
import {
  managementCollections,
  type FolderRecord,
  type PresetRecord,
  type ImportRecord,
  type PlannedRow,
} from './models.js';
import { csvCell } from '../analytics/time.js';
const nameKey = (v: string) => v.trim().toLowerCase();
const literal = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function missing(): never {
  throw new ApiFault(404, 'NOT_FOUND', 'Resource not found.');
}
export function revision(actual: number, expected: number) {
  if (actual !== expected)
    throw new ApiFault(
      409,
      'REVISION_CONFLICT',
      'Resource changed. Reload before trying again.',
    );
}
export function createManagementService(
  c: Connection,
  cards: CardService,
  now: () => Date = () => new Date(),
) {
  const m = managementCollections(c);
  const folderDto = (r: FolderRecord) =>
    folderSchema.parse({
      id: r._id,
      name: r.name,
      revision: r.revision,
      updatedAt: r.updatedAt.toISOString(),
    });
  const presetDto = (r: PresetRecord) => {
    const parsed = presetSchema.safeParse({
      id: r._id,
      name: r.name,
      revision: r.revision,
      schemaVersion: r.schemaVersion ?? 1,
      kind: r.kind,
      data: r.data,
      updatedAt: r.updatedAt.toISOString(),
    });
    if (!parsed.success)
      throw new ApiFault(
        409,
        'PRESET_UNSUPPORTED',
        'This saved preset needs a compatible application version. Its data and existing card designs are preserved.',
      );
    return parsed.data;
  };
  async function folder(
    scope: OwnerScope,
    id: string,
    session?: ClientSession,
  ) {
    const r = await m.folders.findOne(
      { _id: id, workspaceId: scope.workspaceId },
      session ? { session } : {},
    );
    if (!r) missing();
    return r;
  }
  async function preset(
    scope: OwnerScope,
    id: string,
    session?: ClientSession,
  ) {
    const r = await m.presets.findOne(
      { _id: id, workspaceId: scope.workspaceId },
      session ? { session } : {},
    );
    if (!r) missing();
    return r;
  }
  async function listFolders(
    scope: OwnerScope,
    q: { q: string; page: number; pageSize: number },
  ) {
    const filter = {
      workspaceId: scope.workspaceId,
      name: { $regex: literal(q.q), $options: 'i' },
    };
    const [rows, total] = await Promise.all([
      m.folders
        .find(filter)
        .sort({ updatedAt: -1, _id: -1 })
        .skip((q.page - 1) * q.pageSize)
        .limit(q.pageSize)
        .toArray(),
      m.folders.countDocuments(filter),
    ]);
    return {
      items: rows.map(folderDto),
      page: q.page,
      pageSize: q.pageSize,
      total,
    };
  }
  async function createFolder(scope: OwnerScope, name: string) {
    return resourceTransaction(c, scope, async (session) => {
      const r: FolderRecord = {
        _id: randomUUID(),
        schemaVersion: 1,
        workspaceId: scope.workspaceId,
        name,
        nameKey: nameKey(name),
        revision: 1,
        createdAt: now(),
        updatedAt: now(),
      };
      await m.folders.insertOne(r, { session });
      await resourceAudit(c, scope, 'folder.create', r._id, session, now());
      return folderDto(r);
    });
  }
  async function editFolder(
    scope: OwnerScope,
    id: string,
    name: string,
    expected: number,
  ) {
    return resourceTransaction(c, scope, async (session) => {
      const r = await folder(scope, id, session);
      revision(r.revision, expected);
      r.name = name;
      r.nameKey = nameKey(name);
      r.revision++;
      r.updatedAt = now();
      await m.folders.replaceOne({ _id: id }, r, { session });
      await resourceAudit(c, scope, 'folder.update', id, session, now());
      return folderDto(r);
    });
  }
  async function deleteFolder(
    scope: OwnerScope,
    id: string,
    expected: number,
    target: string | null,
  ) {
    return resourceTransaction(c, scope, async (session) => {
      const r = await folder(scope, id, session);
      revision(r.revision, expected);
      if (target === id)
        throw new ApiFault(
          400,
          'INVALID_FOLDER',
          'Choose a different destination.',
        );
      if (target) await folder(scope, target, session);
      await cards.models.Card.updateMany(
        { workspaceId: scope.workspaceId, folderId: id },
        { $set: { folderId: target, updatedAt: now() }, $inc: { revision: 1 } },
        { session },
      );
      await m.folders.deleteOne(
        { _id: id, workspaceId: scope.workspaceId },
        { session },
      );
      await resourceAudit(c, scope, 'folder.delete', id, session, now());
    });
  }
  async function move(
    scope: OwnerScope,
    id: string,
    expected: number,
    target: string | null,
  ) {
    return resourceTransaction(c, scope, async (session) => {
      if (target) await folder(scope, target, session);
      const r = await cards.models.Card.findOne({
        _id: id,
        workspaceId: scope.workspaceId,
      })
        .session(session)
        .lean();
      if (!r) missing();
      revision(r.revision, expected);
      await cards.models.Card.updateOne(
        { _id: id, workspaceId: scope.workspaceId, revision: expected },
        { $set: { folderId: target, updatedAt: now() }, $inc: { revision: 1 } },
        { session },
      );
      await resourceAudit(c, scope, 'bulk.move', id, session, now());
      return { id, revision: expected + 1 };
    });
  }
  async function listPresets(
    scope: OwnerScope,
    q: {
      q: string;
      page: number;
      pageSize: number;
      kind?: 'card' | 'qr' | undefined;
    },
  ) {
    const filter = {
      workspaceId: scope.workspaceId,
      name: { $regex: literal(q.q), $options: 'i' },
      ...(q.kind ? { kind: q.kind } : {}),
    };
    const [rows, total] = await Promise.all([
      m.presets
        .find(filter)
        .sort({ updatedAt: -1, _id: -1 })
        .skip((q.page - 1) * q.pageSize)
        .limit(q.pageSize)
        .toArray(),
      m.presets.countDocuments(filter),
    ]);
    return {
      items: rows.map(presetDto),
      page: q.page,
      pageSize: q.pageSize,
      total,
    };
  }
  async function capture(
    scope: OwnerScope,
    name: string,
    kind: Preset['kind'],
    cardId: string,
    expected: number,
  ) {
    return resourceTransaction(c, scope, async (session) => {
      const card = await cards.models.Card.findOne({
        _id: cardId,
        workspaceId: scope.workspaceId,
      })
        .session(session)
        .lean();
      if (!card) missing();
      revision(card.revision, expected);
      const d = draftSchema.parse(card.draft);
      await validateAssetReferences(c, scope, d, session);
      const data =
        kind === 'qr'
          ? qrDesignSchema.parse(d.qr)
          : cardStyleSchema.parse({
              appearance: d.appearance,
              sections: d.sections,
              galleryLayout: d.professional.media.layout,
            });
      const r: PresetRecord = {
        _id: randomUUID(),
        schemaVersion: 1,
        workspaceId: scope.workspaceId,
        name,
        nameKey: nameKey(name),
        revision: 1,
        kind,
        data,
        createdAt: now(),
        updatedAt: now(),
      };
      await m.presets.insertOne(r, { session });
      await resourceAudit(c, scope, 'preset.create', r._id, session, now());
      return presetDto(r);
    });
  }
  async function editPreset(
    scope: OwnerScope,
    id: string,
    name: string,
    expected: number,
    duplicate = false,
  ) {
    return resourceTransaction(c, scope, async (session) => {
      const r = await preset(scope, id, session);
      revision(r.revision, expected);
      const result = {
        ...r,
        _id: duplicate ? randomUUID() : id,
        name,
        nameKey: nameKey(name),
        revision: duplicate ? 1 : r.revision + 1,
        updatedAt: now(),
        createdAt: duplicate ? now() : r.createdAt,
      };
      if (duplicate) await m.presets.insertOne(result, { session });
      else await m.presets.replaceOne({ _id: id }, result, { session });
      await resourceAudit(
        c,
        scope,
        duplicate ? 'preset.duplicate' : 'preset.update',
        result._id,
        session,
        now(),
      );
      return presetDto(result);
    });
  }
  async function deletePreset(scope: OwnerScope, id: string, expected: number) {
    return resourceTransaction(c, scope, async (session) => {
      const r = await preset(scope, id, session);
      revision(r.revision, expected);
      await m.presets.deleteOne(
        { _id: id, workspaceId: scope.workspaceId },
        { session },
      );
      await resourceAudit(c, scope, 'preset.delete', id, session, now());
    });
  }
  function applyStyle(draft: ReturnType<typeof emptyDraft>, p: Preset) {
    return p.kind === 'qr'
      ? { ...draft, qr: p.data }
      : {
          ...draft,
          appearance: p.data.appearance,
          sections: p.data.sections,
          professional: {
            ...draft.professional,
            media: {
              ...draft.professional.media,
              layout: p.data.galleryLayout,
            },
          },
        };
  }
  async function apply(
    scope: OwnerScope,
    id: string,
    presetRevision: number,
    cardId: string,
    expected: number,
  ) {
    return resourceTransaction(c, scope, async (session) => {
      const p = presetDto(await preset(scope, id, session));
      revision(p.revision, presetRevision);
      const card = await cards.models.Card.findOne({
        _id: cardId,
        workspaceId: scope.workspaceId,
      })
        .session(session)
        .lean();
      if (!card) missing();
      const result = await cards.saveInSession(
        scope,
        cardId,
        expected,
        card.label,
        applyStyle(draftSchema.parse(card.draft), p),
        session,
      );
      await resourceAudit(c, scope, 'preset.apply', id, session, now());
      return result;
    });
  }
  async function referenced(
    scope: OwnerScope,
    ids: string[],
    session?: ClientSession,
  ) {
    const found = new Set<string>();
    if (!ids.length) return found;
    const set = new Set(ids);
    const paths = [
      'professional.media.avatar',
      'professional.media.cover',
      'professional.media.qrLogo',
      'professional.media.gallery.assetId',
      'professional.welcome.assetId',
      'qr.logo.assetId',
    ];
    for await (const r of cards.models.Card.find({
      workspaceId: scope.workspaceId,
      $or: paths.map((path) => ({ [`draft.${path}`]: { $in: ids } })),
    })
      .select({ draft: 1 })
      .session(session ?? null)
      .lean()
      .cursor())
      for (const id of draftAssetIds(draftSchema.parse(r.draft)))
        if (set.has(id)) found.add(id);
    for await (const r of cards.models.Version.find({
      workspaceId: scope.workspaceId,
      $or: [
        ...paths
          .filter((p) => p !== 'qr.logo.assetId')
          .map((path) => ({ [`content.${path}`]: { $in: ids } })),
        { 'qr.logo.assetId': { $in: ids } },
      ],
    })
      .select({ content: 1, qr: 1 })
      .session(session ?? null)
      .lean()
      .cursor()) {
      for (const id of publicAssetIds(r.content))
        if (set.has(id)) found.add(id);
      const id = r.qr?.logo.assetId;
      if (id && set.has(id)) found.add(id);
    }
    for await (const r of m.presets.find(
      {
        workspaceId: scope.workspaceId,
        kind: 'qr',
        'data.logo.assetId': { $in: ids },
      },
      session ? { session } : {},
    )) {
      const p = presetDto(r);
      if (p.kind === 'qr' && p.data.logo.assetId)
        found.add(p.data.logo.assetId);
    }
    return found;
  }
  async function duplicateLabel(
    scope: OwnerScope,
    label: string,
    session?: ClientSession,
  ) {
    return !!(await cards.models.Card.exists({
      workspaceId: scope.workspaceId,
      label: { $regex: `^${literal(label)}$`, $options: 'i' },
    }).session(session ?? null));
  }
  const importDto = (r: ImportRecord) =>
    importPlanSchema.parse({
      id: r._id,
      status: r.status,
      expiresAt: r.expiresAt.toISOString(),
      rows:
        r.result ??
        r.rows.map((v) => ({
          row: v.row,
          label: v.label,
          status: v.errors.length
            ? 'invalid'
            : v.duplicate && r.duplicates === 'skip'
              ? 'duplicate'
              : 'ready',
          errors: v.errors,
        })),
    });
  async function previewImport(scope: OwnerScope, input: ImportInput) {
    let csv: string[][];
    try {
      csv = parseCsv(input.csv);
    } catch (e) {
      throw new ApiFault(
        400,
        'INVALID_CSV',
        e instanceof Error ? e.message : 'Invalid CSV.',
      );
    }
    if (!input.mapping.displayName && !input.mapping.organization)
      throw new ApiFault(
        400,
        'INVALID_MAPPING',
        'Map a display name or organization column.',
      );
    for (const column of Object.values(input.mapping))
      if (column && !csv[0]!.includes(column))
        throw new ApiFault(
          400,
          'INVALID_MAPPING',
          'A mapped column is missing.',
        );
    const rows: PlannedRow[] = [],
      seen = new Set<string>();
    for (let i = 1; i < csv.length; i++) {
      const values = csv[i]!,
        errors: string[] = [];
      const get = (field: keyof ImportInput['mapping']) => {
        const name = input.mapping[field];
        return name ? (values[csv[0]!.indexOf(name)] ?? '').trim() : '';
      };
      if (values.length !== csv[0]!.length)
        errors.push('Column count does not match the header.');
      const d = emptyDraft();
      d.profile = {
        displayName: get('displayName'),
        organization: get('organization'),
        title: get('title'),
      };
      const label =
        get('label') || d.profile.displayName || d.profile.organization;
      let folderId: string | null = null;
      if (!label || label.length > 120)
        errors.push('Use an identity and label of at most 120 characters.');
      for (const kind of ['email', 'phone', 'website'] as const)
        if (get(kind))
          d.contacts.push({
            id: randomUUID(),
            kind,
            value: get(kind),
            label: kind,
            visible: true,
          });
      if (get('company')) {
        d.professional.companies = [
          {
            id: randomUUID(),
            name: get('company'),
            website: '',
            description: '',
            roles: [{ id: randomUUID(), title: get('title') }],
            primaryRoleId: null,
            primary: true,
            visible: true,
          },
        ];
      }
      if (get('folder')) {
        const f = await m.folders.findOne({
          workspaceId: scope.workspaceId,
          nameKey: nameKey(get('folder')),
        });
        if (f) folderId = f._id;
        else errors.push('Folder not found in this workspace.');
      }
      let draft = d;
      if (get('preset')) {
        const value = get('preset');
        if (templates.includes(value as (typeof templates)[number]))
          draft.appearance.template = value as (typeof templates)[number];
        else {
          const p = await m.presets.findOne({
            workspaceId: scope.workspaceId,
            kind: 'card',
            nameKey: nameKey(value),
          });
          if (p) draft = applyStyle(d, presetDto(p));
          else errors.push('Card preset not found.');
        }
      }
      const valid = publishDraftSchema.safeParse(draft);
      if (!valid.success)
        errors.push(
          ...valid.error.issues.map((v) => `${v.path.join('.')}: ${v.message}`),
        );
      const duplicate =
        seen.has(nameKey(label)) || (await duplicateLabel(scope, label));
      if (!errors.length && valid.success) seen.add(nameKey(label));
      rows.push({
        row: i + 1,
        label,
        draft: valid.success ? valid.data : null,
        folderId,
        errors,
        duplicate,
      });
    }
    const r: ImportRecord = {
      _id: randomUUID(),
      schemaVersion: 1,
      ...scope,
      status: 'preview',
      duplicates: input.duplicates,
      rows,
      result: null,
      createdAt: now(),
      expiresAt: new Date(now().getTime() + 900000),
    };
    await m.imports.insertOne(r);
    return importDto(r);
  }
  async function importRecord(
    scope: OwnerScope,
    id: string,
    session?: ClientSession,
  ) {
    const r = await m.imports.findOne(
      { _id: id, workspaceId: scope.workspaceId, expiresAt: { $gt: now() } },
      session ? { session } : {},
    );
    if (!r) missing();
    return r;
  }
  async function commitImport(scope: OwnerScope, id: string) {
    return resourceTransaction(c, scope, async (session) => {
      const r = await importRecord(scope, id, session);
      if (r.status === 'complete') return importDto(r);
      const result: NonNullable<ImportRecord['result']> = [];
      for (const row of r.rows) {
        if (row.errors.length || !row.draft) {
          result.push({
            row: row.row,
            label: row.label,
            status: 'error',
            errors: row.errors,
          });
          continue;
        }
        if (
          r.duplicates === 'skip' &&
          (await duplicateLabel(scope, row.label, session))
        ) {
          result.push({
            row: row.row,
            label: row.label,
            status: 'skipped',
            errors: ['Duplicate label; existing card preserved.'],
          });
          continue;
        }
        if (
          row.folderId &&
          !(await m.folders.findOne(
            { _id: row.folderId, workspaceId: scope.workspaceId },
            { session },
          ))
        ) {
          result.push({
            row: row.row,
            label: row.label,
            status: 'error',
            errors: ['Folder was removed; validate again.'],
          });
          continue;
        }
        await validateAssetReferences(c, scope, row.draft, session);
        const record = {
          ...cards.newRecord(scope, row.label, row.draft),
          folderId: row.folderId,
        };
        await cards.models.Card.create([record], { session });
        result.push({
          row: row.row,
          label: row.label,
          status: 'created',
          errors: [],
          cardId: record._id,
        });
      }
      r.status = 'complete';
      r.result = result;
      r.expiresAt = new Date(now().getTime() + 86400000);
      await m.imports.replaceOne(
        { _id: id, workspaceId: scope.workspaceId },
        r,
        { session },
      );
      await resourceAudit(c, scope, 'import.create', id, session, now());
      return importDto(r);
    });
  }
  async function bulk(
    scope: OwnerScope,
    input: z.infer<typeof bulkSchema>,
    cancelled: () => boolean = () => false,
  ) {
    const results: { id: string; status: string; message: string }[] = [],
      csv: (string | number)[][] = [
        ['Label', 'Name', 'Organization', 'Status', 'Public URL'],
      ];
    for (const item of input.items) {
      if (cancelled()) {
        results.push({
          id: item.id,
          status: 'cancelled',
          message: 'Request cancelled before this item.',
        });
        continue;
      }
      try {
        if (input.action === 'move')
          await move(scope, item.id, item.expectedRevision, input.folderId);
        else {
          const card = await cards.get(scope, item.id);
          revision(card.revision, item.expectedRevision);
          if (input.action === 'archive')
            await cards.lifecycle(
              scope,
              item.id,
              item.expectedRevision,
              'archive',
            );
          else {
            csv.push([
              card.label,
              card.draft.profile.displayName,
              card.draft.profile.organization,
              card.status,
              card.stableUrl,
            ]);
            await resourceTransaction(c, scope, (s) =>
              resourceAudit(c, scope, 'bulk.export', item.id, s, now()),
            );
          }
        }
        results.push({ id: item.id, status: 'success', message: 'Completed.' });
      } catch (e) {
        results.push({
          id: item.id,
          status: 'error',
          message:
            e instanceof ApiFault ? e.message : 'Item could not be processed.',
        });
      }
    }
    return {
      items: results,
      ...(input.action === 'export'
        ? {
            csv: csv.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n',
          }
        : {}),
    };
  }
  return {
    m,
    folder,
    preset,
    presetDto,
    listFolders,
    createFolder,
    editFolder,
    deleteFolder,
    move,
    listPresets,
    capture,
    editPreset,
    deletePreset,
    apply,
    referenced,
    previewImport,
    commitImport,
    getImport: async (s: OwnerScope, id: string) =>
      importDto(await importRecord(s, id)),
    bulk,
  };
}
export type ManagementService = ReturnType<typeof createManagementService>;
