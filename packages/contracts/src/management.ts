/* eslint-disable no-control-regex -- Reject unsafe controls in resource names and bounded CSV input. */
import { z } from 'zod';
import { appearanceSchema, draftSchema } from './cards.js';
import { qrDesignSchema } from './qr.js';
import { galleryLayouts, assetSchema } from './professional.js';
export const resourceName = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .refine((v) => !/[\u0000-\u001f\u007f]/u.test(v), 'Use a single-line name');
export const resourcePage = z
  .object({
    page: z.coerce.number().int().min(1).max(10000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    q: z.string().trim().max(120).default(''),
  })
  .strict();
export const folderSchema = z
  .object({
    id: z.uuid(),
    name: resourceName,
    revision: z.number().int().positive(),
    updatedAt: z.iso.datetime(),
  })
  .strict();
export type Folder = z.infer<typeof folderSchema>;
export const folderListSchema = z
  .object({
    items: z.array(folderSchema),
    page: z.number(),
    pageSize: z.number(),
    total: z.number(),
  })
  .strict();
export const cardStyleSchema = z
  .object({
    appearance: appearanceSchema,
    sections: draftSchema.shape.sections,
    galleryLayout: z.enum(galleryLayouts),
  })
  .strict();
const presetBase = z.object({
  id: z.uuid(),
  name: resourceName,
  revision: z.number().int().positive(),
  schemaVersion: z.literal(1),
  updatedAt: z.iso.datetime(),
});
export const presetSchema = z.discriminatedUnion('kind', [
  presetBase
    .extend({ kind: z.literal('card'), data: cardStyleSchema })
    .strict(),
  presetBase.extend({ kind: z.literal('qr'), data: qrDesignSchema }).strict(),
]);
export type Preset = z.infer<typeof presetSchema>;
export const presetListSchema = z
  .object({
    items: z.array(presetSchema),
    page: z.number(),
    pageSize: z.number(),
    total: z.number(),
  })
  .strict();
export const capturePresetSchema = z
  .object({
    name: resourceName,
    kind: z.enum(['card', 'qr']),
    cardId: z.uuid(),
    expectedRevision: z.number().int().positive(),
  })
  .strict();
export const resourceEditSchema = z
  .object({ name: resourceName, expectedRevision: z.number().int().positive() })
  .strict();
export const moveCardSchema = z
  .object({
    expectedRevision: z.number().int().positive(),
    folderId: z.uuid().nullable(),
  })
  .strict();
export const bulkItems = z
  .array(
    z
      .object({ id: z.uuid(), expectedRevision: z.number().int().positive() })
      .strict(),
  )
  .min(1)
  .max(25)
  .refine(
    (v) => new Set(v.map((i) => i.id)).size === v.length,
    'Select each card once',
  );
export const bulkSchema = z
  .object({
    action: z.enum(['move', 'archive', 'export']),
    items: bulkItems,
    folderId: z.uuid().nullable().default(null),
    confirmation: z.string(),
  })
  .strict()
  .refine(
    (v) => v.confirmation === `${v.action.toUpperCase()} CARDS`,
    'Confirm this bulk action',
  );
export const zipInputSchema = z
  .object({
    items: bulkItems.refine(
      (v) => v.length <= 10,
      'Export at most ten QR files per batch',
    ),
    source: z.enum(['draft', 'published']),
    format: z.enum(['png', 'svg', 'pdf']),
    pixels: z
      .union([z.literal(256), z.literal(512), z.literal(1024)])
      .default(512),
    printMm: z
      .union([z.literal(30), z.literal(50), z.literal(75), z.literal(100)])
      .default(50),
    confirmation: z.literal('EXPORT QR ZIP'),
  })
  .strict();
export const mediaItemSchema = assetSchema
  .extend({
    label: resourceName,
    state: z.enum(['ready', 'trashed', 'purging']),
    createdAt: z.iso.datetime(),
    trashedAt: z.iso.datetime().nullable(),
    referenced: z.boolean(),
    originalSize: z.number(),
    revision: z.number().int().positive(),
  })
  .strict();
export type MediaItem = z.infer<typeof mediaItemSchema>;
export const mediaListSchema = z
  .object({
    items: z.array(mediaItemSchema),
    page: z.number(),
    pageSize: z.number(),
    total: z.number(),
    trashDays: z.number(),
  })
  .strict();
export const mediaQuerySchema = resourcePage
  .extend({ state: z.enum(['ready', 'trashed', 'purging']).default('ready') })
  .strict();
export const importFields = [
  'label',
  'displayName',
  'organization',
  'title',
  'email',
  'phone',
  'website',
  'company',
  'folder',
  'preset',
] as const;
export const importInputSchema = z
  .object({
    csv: z.string().max(262144),
    mapping: z.partialRecord(z.enum(importFields), z.string().max(120)),
    duplicates: z.enum(['skip', 'allow']),
  })
  .strict();
export type ImportInput = z.infer<typeof importInputSchema>;
export const importRowSchema = z
  .object({
    row: z.number(),
    label: z.string(),
    status: z.enum([
      'ready',
      'duplicate',
      'invalid',
      'created',
      'skipped',
      'error',
    ]),
    errors: z.array(z.string()),
    cardId: z.uuid().optional(),
  })
  .strict();
export const importPlanSchema = z
  .object({
    id: z.uuid(),
    status: z.enum(['preview', 'complete']),
    expiresAt: z.iso.datetime(),
    rows: z.array(importRowSchema).max(200),
  })
  .strict();
export type ImportPlan = z.infer<typeof importPlanSchema>;
export function parseCsv(source: string): string[][] {
  if (new TextEncoder().encode(source).length > 262144)
    throw new Error('CSV exceeds 256 KiB');
  const input = source.replace(/^\uFEFF/, '');
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(input))
    throw new Error('CSV contains unsupported control characters');
  const rows: string[][] = [];
  let row: string[] = [],
    cell = '',
    quoted = false,
    closed = false;
  const add = () => {
    if (cell.length > 4096) throw new Error('CSV cell exceeds 4096 characters');
    row.push(cell);
    cell = '';
    closed = false;
    if (row.length > 20) throw new Error('CSV allows at most 20 columns');
  };
  const finish = () => {
    add();
    if (row.some((v) => v !== '')) rows.push(row);
    row = [];
    if (rows.length > 201)
      throw new Error('CSV allows at most 200 data records');
  };
  for (let i = 0; i < input.length; i++) {
    const c = input[i]!;
    if (quoted) {
      if (c === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else cell += c;
    } else if (c === ',') add();
    else if (c === '\r' || c === '\n') {
      if (c === '\r' && input[i + 1] === '\n') i++;
      finish();
    } else if (c === '"' && !cell && !closed) quoted = true;
    else {
      if (closed || c === '"') throw new Error('Malformed CSV quoting');
      cell += c;
    }
    if (cell.length > 4096) throw new Error('CSV cell exceeds 4096 characters');
  }
  if (quoted) throw new Error('Unclosed CSV quote');
  if (cell || row.length || closed) finish();
  if (rows.length < 2)
    throw new Error('Include headers and at least one data record');
  const headers = rows[0]!.map((v) => v.trim());
  if (
    headers.some((v) => !v || v.length > 120) ||
    new Set(headers.map((v) => v.toLowerCase())).size !== headers.length
  )
    throw new Error('Headers must be nonempty and unique');
  rows[0] = headers;
  return rows;
}
export const domainHostSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(253)
  .refine(
    (v) =>
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(v) &&
      !/(?:^|\.)(?:localhost|local|internal|test|invalid|onion)$/.test(v),
    'Use a public DNS hostname without protocol, path, port or wildcard',
  );
export const domainSchema = z
  .object({
    id: z.uuid(),
    host: domainHostSchema,
    revision: z.number().int().positive(),
    state: z.enum([
      'pending',
      'verified',
      'active',
      'error',
      'suspended',
      'detached',
    ]),
    challenge: z.string(),
    verifiedAt: z.iso.datetime().nullable(),
    verifiedUntil: z.iso.datetime().nullable(),
    message: z.string(),
    updatedAt: z.iso.datetime(),
  })
  .strict();
export type Domain = z.infer<typeof domainSchema>;
export const domainListSchema = z
  .object({
    items: z.array(domainSchema),
    page: z.number(),
    pageSize: z.number(),
    total: z.number(),
    routingAddresses: z.array(z.string()),
    primaryOrigin: z.url(),
  })
  .strict();
