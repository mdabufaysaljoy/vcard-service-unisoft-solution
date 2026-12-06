import { it, expect, afterEach } from 'vitest';
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  rm,
  symlink,
  readdir,
} from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { createBackup, verifyBackup } from '../../../scripts/backup-lib.js';
const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0))
    await rm(dir, { recursive: true, force: true });
});
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'vcard-backup-unit-'));
  dirs.push(root);
  const media = join(root, 'media'),
    dump = join(root, 'fixture.archive.gz'),
    output = join(root, 'fixture.vcard-backup');
  await mkdir(media);
  await writeFile(dump, 'disposable archive fixture, not a database dump');
  await writeFile(
    join(media, 'a'.repeat(48) + '.webp'),
    'disposable media fixture',
  );
  return {
    root,
    dump,
    media,
    output,
    password: randomBytes(48),
    primaryOrigin: 'https://cards.example.com',
  };
}
it('creates a private authenticated archive with manifest and explicit media inventory', async () => {
  const input = await fixture();
  await createBackup(input);
  const raw = await readFile(input.output);
  expect(raw.subarray(0, 8).toString()).toBe('VCARDBK1');
  expect(raw.includes(Buffer.from('disposable media'))).toBe(false);
  const result = await verifyBackup({
    file: input.output,
    password: input.password,
  });
  expect(result.authenticated).toBe(true);
  expect(result.manifest).toMatchObject({
    version: 1,
    primaryOrigin: input.primaryOrigin,
    media: [{ name: 'a'.repeat(48) + '.webp' }],
  });
});
it('rejects a wrong key and altered encrypted bytes', async () => {
  const input = await fixture();
  await createBackup(input);
  await expect(
    verifyBackup({ file: input.output, password: randomBytes(48) }),
  ).rejects.toThrow();
  const bytes = await readFile(input.output);
  bytes[45] = bytes[45]! ^ 1;
  await writeFile(input.output, bytes);
  await expect(
    verifyBackup({ file: input.output, password: input.password }),
  ).rejects.toThrow();
});
it('never overwrites an existing backup even if archive creation is retried', async () => {
  const input = await fixture();
  await createBackup(input);
  const original = await readFile(input.output);
  await expect(createBackup(input)).rejects.toThrow();
  expect(await readFile(input.output)).toEqual(original);
  expect((await readdir(input.root)).some((n) => n.endsWith('.partial'))).toBe(
    false,
  );
});
it('rejects unknown names and symlinked media without reading outside the library', async () => {
  const input = await fixture();
  const path = join(input.media, 'b'.repeat(48) + '.webp');
  await symlink(input.dump, path);
  await expect(createBackup(input)).rejects.toThrow('regular files');
  await rm(path);
  await writeFile(join(input.media, 'unexpected.txt'), 'preserve this');
  await expect(createBackup(input)).rejects.toThrow('Unexpected media');
  expect(await readFile(join(input.media, 'unexpected.txt'), 'utf8')).toBe(
    'preserve this',
  );
});
it('refuses an archive inside media and insufficient backup key material', async () => {
  const input = await fixture();
  await expect(
    createBackup({ ...input, output: join(input.media, 'backup') }),
  ).rejects.toThrow('outside');
  await expect(
    createBackup({ ...input, password: Buffer.from('short') }),
  ).rejects.toThrow('backup key');
});
