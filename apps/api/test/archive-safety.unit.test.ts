import { it, expect, afterEach } from 'vitest';
import tar from 'tar-stream';
import { gzipSync } from 'node:zlib';
import {
  randomBytes,
  createCipheriv,
  createHash,
  scryptSync,
} from 'node:crypto';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withVerifiedBackup } from '../../../scripts/backup-lib.js';
const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0))
    await rm(root, { recursive: true, force: true });
});
const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');
async function archive(
  extra: {
    name: string;
    type?: 'file' | 'symlink';
    linkname?: string;
    body?: string;
  }[],
  wrongHash = false,
) {
  const root = await mkdtemp(join(tmpdir(), 'vcard-archive-safety-'));
  roots.push(root);
  const manifest = {
    version: 1,
    createdAt: new Date().toISOString(),
    primaryOrigin: 'https://cards.example.com',
    databaseName: 'vcard',
    databaseSha256: wrongHash ? '0'.repeat(64) : digest('dump'),
    media: [],
    configuration: 'Keep original configuration separately.',
  };
  const pack = tar.pack(),
    chunks: Buffer[] = [];
  const collected = (async () => {
    for await (const chunk of pack) {
      if (!Buffer.isBuffer(chunk)) throw new Error('Unexpected archive chunk.');
      chunks.push(chunk);
    }
  })();
  pack.entry({ name: 'manifest.json' }, JSON.stringify(manifest));
  pack.entry({ name: 'database.archive.gz' }, 'dump');
  for (const entry of extra)
    pack.entry(
      {
        name: entry.name,
        type: entry.type ?? 'file',
        ...(entry.linkname ? { linkname: entry.linkname } : {}),
      },
      entry.body ?? '',
    );
  pack.finalize();
  await collected;
  const password = randomBytes(48),
    header = Buffer.concat([
      Buffer.from('VCARDBK1'),
      randomBytes(16),
      randomBytes(12),
    ]);
  const key = scryptSync(password, header.subarray(8, 24), 32, {
      N: 65536,
      r: 8,
      p: 1,
      maxmem: 128 * 1024 * 1024,
    }),
    cipher = createCipheriv('aes-256-gcm', key, header.subarray(24));
  cipher.setAAD(header);
  const file = join(root, 'fixture.backup');
  await writeFile(
    file,
    Buffer.concat([
      header,
      cipher.update(gzipSync(Buffer.concat(chunks))),
      cipher.final(),
      cipher.getAuthTag(),
    ]),
  );
  return { file, password };
}
it.each(['../outside', '/absolute', 'media/../../outside', 'unexpected.txt'])(
  'rejects authenticated unsafe entry %s before restore callback',
  async (name) => {
    const input = await archive([{ name, body: 'untrusted' }]);
    let invoked = false;
    await expect(
      withVerifiedBackup(input, async () => {
        invoked = true;
      }),
    ).rejects.toThrow();
    expect(invoked).toBe(false);
  },
);
it('rejects links and duplicate entries before restore callback', async () => {
  for (const extra of [
    [
      {
        name: 'media/' + 'a'.repeat(48) + '.webp',
        type: 'symlink' as const,
        linkname: '/outside',
      },
    ],
    [{ name: 'manifest.json', body: '{}' }],
  ]) {
    const input = await archive(extra);
    await expect(
      withVerifiedBackup(input, async () => {
        throw new Error('callback must not run');
      }),
    ).rejects.toThrow(/Unexpected|Duplicate/);
  }
});
it('checks database checksum before allowing restore', async () => {
  const input = await archive([], true);
  await expect(
    withVerifiedBackup(input, async () => {
      throw new Error('callback must not run');
    }),
  ).rejects.toThrow('checksum');
});
it('accepts bounded legacy AppleDouble metadata without extracting it', async () => {
  const input = await archive([
    { name: '._manifest.json', body: 'old metadata' },
    { name: '._database.archive.gz', body: 'old metadata' },
    { name: '._media', body: 'old metadata' },
  ]);
  const result = await withVerifiedBackup(input, async ({ directory }) => {
    const { readdir } = await import('node:fs/promises');
    return readdir(directory);
  });
  expect(result.sort()).toEqual([
    'database.archive.gz',
    'manifest.json',
    'media',
  ]);
});
