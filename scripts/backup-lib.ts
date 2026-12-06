import tar from 'tar-stream';
import { createGunzip } from 'node:zlib';
import {
  backupManifestSchema,
  backupMediaName,
  type BackupManifest,
} from '@vcard/contracts';
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scrypt,
  createHash,
} from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import {
  readFile,
  statfs,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  copyFile,
  writeFile,
  open,
  rm,
  link,
  unlink,
} from 'node:fs/promises';
import { resolve, join, dirname, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
const magic = Buffer.from('VCARDBK1');
const fileName = /^[a-f0-9]{48}(?:-thumb)?\.webp$/;
async function key(password: Buffer, salt: Buffer) {
  if (password.length < 32 || password.length > 1024)
    throw new Error('Use a separate backup key file containing 32–1024 bytes.');
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(
      password,
      salt,
      32,
      { N: 65536, r: 8, p: 1, maxmem: 128 * 1024 * 1024 },
      (e, k) => (e ? reject(e) : resolve(k)),
    ),
  );
}
async function regular(path: string) {
  const stat = await lstat(path);
  if (!stat.isFile() || stat.isSymbolicLink())
    throw new Error('Backup inputs must be regular files, never symlinks.');
  return stat;
}
async function hash(path: string) {
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(path)) digest.update(chunk);
  return digest.digest('hex');
}
/** Copies only the application's flat, generated media keys; never traverses an unknown path. */
export async function createBackup(input: {
  dump: string;
  media: string;
  output: string;
  password: Buffer;
  primaryOrigin: string;
  databaseName?: string;
}) {
  const output = resolve(input.output),
    media = resolve(input.media);
  const outputRelative = relative(media, output);
  if (!(outputRelative === '..' || outputRelative.startsWith('../')))
    throw new Error('Backup output must be outside the media directory.');
  const root = await lstat(media);
  if (!root.isDirectory() || root.isSymbolicLink())
    throw new Error('Media directory must be a real directory.');
  await regular(input.dump);
  const staging = await mkdtemp(join(tmpdir(), 'vcard-backup-'));
  let partial: string | undefined;
  try {
    await mkdir(join(staging, 'media'), { mode: 0o700 });
    const inventory: { name: string; bytes: number; sha256: string }[] = [];
    const names = (await readdir(media)).sort();
    if (names.length > 100000)
      throw new Error('Media inventory exceeds the bounded backup limit.');
    for (const name of names) {
      if (!fileName.test(name))
        throw new Error(
          'Unexpected media file. Review the directory before backing up; nothing was deleted.',
        );
      const source = join(media, name),
        stat = await regular(source);
      await copyFile(source, join(staging, 'media', name));
      inventory.push({
        name,
        bytes: stat.size,
        sha256: await hash(join(staging, 'media', name)),
      });
    }
    await copyFile(input.dump, join(staging, 'database.archive.gz'));
    const manifest = {
      version: 1,
      createdAt: new Date().toISOString(),
      primaryOrigin: new URL(input.primaryOrigin).origin,
      ...(input.databaseName ? { databaseName: input.databaseName } : {}),
      databaseSha256: await hash(join(staging, 'database.archive.gz')),
      media: inventory,
      configuration:
        'Restore the original environment and secrets separately from encrypted owner-controlled storage. Never substitute a new primary origin.',
    };
    await writeFile(
      join(staging, 'manifest.json'),
      JSON.stringify(manifest, null, 2),
      { mode: 0o600 },
    );
    const salt = randomBytes(16),
      iv = randomBytes(12),
      header = Buffer.concat([magic, salt, iv]);
    const cipher = createCipheriv(
      'aes-256-gcm',
      await key(input.password, salt),
      iv,
    );
    cipher.setAAD(header);
    partial = join(
      dirname(output),
      `.vcard-backup-${randomBytes(12).toString('hex')}.partial`,
    );
    await writeFile(partial, header, { flag: 'wx', mode: 0o600 });
    const tar = spawn(
      'tar',
      [
        '-czf',
        '-',
        '-C',
        staging,
        'manifest.json',
        'database.archive.gz',
        'media',
      ],
      {
        stdio: ['ignore', 'pipe', 'ignore'],
        env: { ...process.env, COPYFILE_DISABLE: '1' },
      },
    );
    const finished = new Promise<void>((resolve, reject) => {
      tar.once('error', reject);
      tar.once('close', (code) =>
        code === 0 ? resolve() : reject(new Error('Backup archiving failed.')),
      );
    });
    try {
      await Promise.all([
        pipeline(
          tar.stdout,
          cipher,
          createWriteStream(partial, { flags: 'a', mode: 0o600 }),
        ),
        finished,
      ]);
    } catch (e) {
      tar.kill('SIGTERM');
      throw e;
    }
    const handle = await open(partial, 'a');
    try {
      await handle.write(cipher.getAuthTag());
      await handle.sync();
    } finally {
      await handle.close();
    }
    // Hard-link publication is atomic and cannot replace an existing backup.
    await link(partial, output);
    return {
      files: inventory.length,
      format: 'VCARDBK1 / scrypt / AES-256-GCM',
      output,
    };
  } finally {
    if (partial) await unlink(partial).catch(() => undefined);
    await rm(staging, { recursive: true, force: true });
  }
}
/** Authenticates before inspecting; it never restores into a database or extracts user paths. */
export async function withVerifiedBackup<T>(
  input: { file: string; password: Buffer },
  work: (value: {
    directory: string;
    manifest: BackupManifest;
    entries: number;
  }) => Promise<T>,
): Promise<T> {
  const stat = await regular(input.file);
  if (stat.size < 52) throw new Error('Invalid backup file.');
  const handle = await open(input.file, 'r'),
    header = Buffer.alloc(36),
    tag = Buffer.alloc(16);
  try {
    await handle.read(header, 0, 36, 0);
    await handle.read(tag, 0, 16, stat.size - 16);
  } finally {
    await handle.close();
  }
  if (!header.subarray(0, 8).equals(magic))
    throw new Error('Unsupported backup version.');
  const decipher = createDecipheriv(
    'aes-256-gcm',
    await key(input.password, header.subarray(8, 24)),
    header.subarray(24),
  );
  decipher.setAAD(header);
  decipher.setAuthTag(tag);
  const staging = await mkdtemp(join(tmpdir(), 'vcard-backup-verify-')),
    archive = join(staging, 'verified.tar.gz');
  try {
    await pipeline(
      createReadStream(input.file, { start: 36, end: stat.size - 17 }),
      decipher,
      createWriteStream(archive, { flags: 'wx', mode: 0o600 }),
    );
    const directory = join(staging, 'payload');
    await mkdir(directory, { mode: 0o700 });
    await mkdir(join(directory, 'media'), { mode: 0o700 });
    const parser = tar.extract(),
      seen = new Set<string>();
    let expanded = 0,
      metadataBytes = 0;
    const metadata = (name: string) =>
      ['._manifest.json', '._database.archive.gz', '._media'].includes(name) ||
      (name.startsWith('media/._') && backupMediaName.test(name.slice(8)));
    const finished = pipeline(
      createReadStream(archive),
      createGunzip(),
      parser,
    );
    void finished.catch(() => undefined);
    try {
      for await (const entry of parser) {
        const h = entry.header,
          name = h.name,
          size = h.size ?? 0;
        if (seen.has(name) || seen.size >= 200006)
          throw new Error('Duplicate or excessive archive entries.');
        seen.add(name);
        // Old macOS tar backups may carry AppleDouble metadata. It is bounded,
        // discarded, and never written or interpreted as application data.
        if (
          metadata(name) &&
          h.type === 'file' &&
          !h.linkname &&
          size >= 0 &&
          size <= 1048576
        ) {
          metadataBytes += size;
          if (metadataBytes > 134217728)
            throw new Error('Excessive legacy metadata.');
          for await (const chunk of entry) {
            void chunk;
          }
          continue;
        }

        if (
          (name === 'media/' || name === 'media') &&
          h.type === 'directory' &&
          size === 0
        ) {
          entry.resume();
          continue;
        }
        if (
          h.type !== 'file' ||
          h.linkname ||
          !(
            ['manifest.json', 'database.archive.gz'].includes(name) ||
            (name.startsWith('media/') && backupMediaName.test(name.slice(6)))
          )
        )
          throw new Error('Unexpected backup archive entry.');
        const limit =
          name === 'manifest.json'
            ? 33554432
            : name === 'database.archive.gz'
              ? 1099511627776
              : 67108864;
        expanded += size;
        if (
          !Number.isSafeInteger(size) ||
          size < 0 ||
          size > limit ||
          expanded > 2199023255552
        )
          throw new Error('Backup expansion exceeds safety limits.');
        const space = await statfs(directory);
        if (size > space.bavail * space.bsize)
          throw new Error('Insufficient private staging space.');
        await pipeline(
          entry,
          createWriteStream(join(directory, name), {
            flags: 'wx',
            mode: 0o600,
          }),
        );
      }
      await finished;
    } catch (e) {
      parser.destroy(e instanceof Error ? e : new Error('Invalid archive.'));
      await finished.catch(() => undefined);
      throw e;
    }
    const manifest = backupManifestSchema.parse(
      JSON.parse(await readFile(join(directory, 'manifest.json'), 'utf8')),
    );
    const expected = new Set([
      'manifest.json',
      'database.archive.gz',
      ...manifest.media.map((f) => 'media/' + f.name),
    ]);
    if (
      [...seen].some(
        (n) =>
          n !== 'media' && n !== 'media/' && !metadata(n) && !expected.has(n),
      ) ||
      [...expected].some((n) => !seen.has(n))
    )
      throw new Error('Backup inventory differs from archive entries.');
    if (
      (await hash(join(directory, 'database.archive.gz'))) !==
      manifest.databaseSha256
    )
      throw new Error('Database archive checksum does not match.');
    for (const item of manifest.media) {
      const file = join(directory, 'media', item.name),
        stat = await regular(file);
      if (stat.size !== item.bytes || (await hash(file)) !== item.sha256)
        throw new Error('Media checksum does not match.');
    }
    return await work({ directory, manifest, entries: seen.size });
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

export function verifyBackup(input: { file: string; password: Buffer }) {
  return withVerifiedBackup(input, async (value) => ({
    authenticated: true,
    entries: value.entries,
    manifest: value.manifest,
  }));
}
