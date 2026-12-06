import type { Connection } from 'mongoose';
import type { Preset, ImportPlan, CardDraft } from '@vcard/contracts';
export interface FolderRecord {
  _id: string;
  schemaVersion: 1;
  workspaceId: string;
  name: string;
  nameKey: string;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
}
export interface PresetRecord {
  _id: string;
  schemaVersion: 1;
  workspaceId: string;
  name: string;
  nameKey: string;
  revision: number;
  kind: Preset['kind'];
  data: Preset['data'];
  createdAt: Date;
  updatedAt: Date;
}
export interface PlannedRow {
  row: number;
  label: string;
  draft: CardDraft | null;
  folderId: string | null;
  errors: string[];
  duplicate: boolean;
}
export interface ImportRecord {
  _id: string;
  schemaVersion: 1;
  workspaceId: string;
  userId: string;
  status: ImportPlan['status'];
  duplicates: 'skip' | 'allow';
  rows: PlannedRow[];
  result: ImportPlan['rows'] | null;
  createdAt: Date;
  expiresAt: Date;
}
export function managementCollections(c: Connection) {
  return {
    folders: c.collection<FolderRecord>('folders'),
    presets: c.collection<PresetRecord>('style_presets'),
    imports: c.collection<ImportRecord>('import_plans'),
  };
}
export async function migrateManagement(c: Connection) {
  const m = managementCollections(c);
  await Promise.all([
    m.folders.createIndex({ workspaceId: 1, nameKey: 1 }, { unique: true }),
    m.folders.createIndex({ workspaceId: 1, updatedAt: -1, _id: -1 }),
    m.presets.createIndex(
      { workspaceId: 1, kind: 1, nameKey: 1 },
      { unique: true },
    ),
    m.presets.createIndex({ workspaceId: 1, updatedAt: -1, _id: -1 }),
    m.imports.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    m.imports.createIndex({ workspaceId: 1, createdAt: -1 }),
  ]);
  await c
    .collection<{ _id: string; completedAt: Date }>('schema_migrations')
    .updateOne(
      { _id: '007-management' },
      { $setOnInsert: { completedAt: new Date() } },
      { upsert: true },
    );
}
