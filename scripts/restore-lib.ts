import {
  readFile,
  lstat,
  readdir,
  writeFile,
  copyFile,
  unlink,
  chmod,
} from 'node:fs/promises';
import { constants } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { backupDatabaseName } from '@vcard/contracts';
import { createMongoDatabase } from '../apps/api/src/database.js';
import { authModels } from '../apps/api/src/auth/models.js';
import { withVerifiedBackup } from './backup-lib.js';
export async function privateFile(file: string, max = 8192) {
  const stat = await lstat(file);
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    stat.size > max ||
    (stat.mode & 0o077) !== 0
  )
    throw new Error('Use a private regular secret file.');
  return readFile(file);
}
export function namedDatabase(uri: string) {
  const match =
    /^mongodb(?:\+srv)?:\/\/[^/?#]+\/([A-Za-z0-9_-]{1,63})(?:\?|$)/.exec(uri);
  return backupDatabaseName.parse(match?.[1]);
}
export async function restoreBackup(input: {
  file: string;
  password: Buffer;
  targetUriFile: string;
  targetMedia: string;
  expectedOrigin: string;
  sourceDatabase?: string;
  confirmation: string;
  offlineConfirmation: string;
}) {
  if (
    input.confirmation !== 'RESTORE_NEW_EMPTY_DESTINATION' ||
    input.offlineConfirmation !== 'APPLICATION_STOPPED'
  )
    throw new Error(
      'Explicit stopped-writer and new-empty-destination confirmations are required.',
    );
  return withVerifiedBackup(input, async ({ directory, manifest }) => {
    if (input.expectedOrigin !== manifest.primaryOrigin)
      throw new Error('Keep the exact original primary origin.');
    const uri = (await privateFile(input.targetUriFile)).toString().trim(),
      targetName = namedDatabase(uri);
    const sourceName = backupDatabaseName.parse(
      manifest.databaseName ?? input.sourceDatabase,
    );
    if (
      manifest.databaseName &&
      input.sourceDatabase &&
      input.sourceDatabase !== manifest.databaseName
    )
      throw new Error('Source database does not match manifest.');
    const targetMedia = resolve(input.targetMedia),
      mediaStat = await lstat(targetMedia);
    if (
      !mediaStat.isDirectory() ||
      mediaStat.isSymbolicLink() ||
      (await readdir(targetMedia)).length
    )
      throw new Error(
        'Restore media destination must be an existing real empty directory.',
      );
    const database = createMongoDatabase(uri);
    try {
      await database.connection.asPromise();
      const db = database.connection.db!;
      if (
        db.databaseName !== targetName ||
        (await db.listCollections({}, { nameOnly: true }).hasNext())
      )
        throw new Error('Restore database destination must be new and empty.');
      // Recheck immediately before mutation. The attestation excludes external writers.
      if ((await readdir(targetMedia)).length)
        throw new Error('Restore media destination changed.');
      const marker = join(targetMedia, '.vcard-restore-incomplete');
      await writeFile(
        marker,
        'Restore in progress or interrupted. Keep application writers stopped. Use a fresh destination after failure.\n',
        { flag: 'wx', mode: 0o600 },
      );
      const config = join(directory, 'target-config.json');
      await writeFile(config, JSON.stringify({ uri }), {
        flag: 'wx',
        mode: 0o600,
      });
      await new Promise<void>((resolve, reject) => {
        const child = spawn(
          'mongorestore',
          [
            '--config',
            config,
            `--archive=${join(directory, 'database.archive.gz')}`,
            '--gzip',
            '--stopOnError',
            `--nsInclude=${sourceName}.*`,
            `--nsFrom=${sourceName}.*`,
            `--nsTo=${targetName}.*`,
          ],
          { stdio: 'ignore', timeout: 600000 },
        );
        child.once('error', () =>
          reject(new Error('mongorestore unavailable.')),
        );
        child.once('close', (code) =>
          code === 0
            ? resolve()
            : reject(
                new Error(
                  'Restore interrupted; keep the destination offline and use a fresh destination.',
                ),
              ),
        );
      });
      if (!(await db.listCollections({}, { nameOnly: true }).hasNext()))
        throw new Error(
          'Archive contained no matching application collections.',
        );
      for (const item of manifest.media) {
        const target = join(targetMedia, item.name);
        await copyFile(
          join(directory, 'media', item.name),
          target,
          constants.COPYFILE_EXCL,
        );
        await chmod(target, 0o600);
      }
      // Old cookies cannot regain authorization from a historical snapshot.
      for (const name of [
        'sessions',
        'csrf_challenges',
        'access_grants',
        'analytics_visits',
        'import_plans',
      ])
        await db.collection(name).deleteMany({});
      const models = authModels(database.connection);
      await models.User.updateMany({}, { $inc: { sessionVersion: 1 } });
      for await (const owner of models.User.find({ status: 'active' })
        .lean()
        .cursor())
        await models.Audit.create({
          _id: randomUUID(),
          schemaVersion: 1,
          userId: owner._id,
          workspaceId: owner.workspace.id,
          action: 'system.restore',
          occurredAt: new Date(),
        });
      await unlink(marker);
      return {
        restored: true,
        mediaFiles: manifest.media.length,
        primaryOrigin: manifest.primaryOrigin,
        sessionsRevoked: true,
      };
    } finally {
      await database.close();
    }
  });
}
