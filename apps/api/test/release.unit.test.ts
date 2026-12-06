import { it, expect, afterEach } from 'vitest';
import {
  mkdtemp,
  mkdir,
  readFile,
  writeFile,
  rm,
  stat,
  symlink,
} from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { prepareRelease } from '../../../scripts/release-config.js';
import { namedDatabase, privateFile } from '../../../scripts/restore-lib.js';
import { parseEnvironment, parseWebEnvironment } from '@vcard/contracts';
import { LocalStorage } from '../src/media/storage.js';
const roots: string[] = [];
async function root() {
  const r = await mkdtemp(join(tmpdir(), 'vcard-release-unit-'));
  roots.push(r);
  return r;
}
afterEach(async () => {
  for (const r of roots.splice(0))
    await rm(r, { recursive: true, force: true });
});
it('validates a production web origin without database credentials while API still requires them', () => {
  const config = {
    NODE_ENV: 'production',
    PUBLIC_BASE_URL: 'https://cards.example.com',
    INTERNAL_API_URL: 'http://api:4000',
  };
  expect(parseWebEnvironment(config)).not.toHaveProperty('MONGODB_URI');
  expect(() => parseEnvironment(config)).toThrow('MONGODB_URI');
  expect(() =>
    parseWebEnvironment({
      ...config,
      PUBLIC_BASE_URL: 'http://cards.example.com',
    }),
  ).toThrow('PUBLIC_BASE_URL');
});
it('prepares private independent secrets and exact fixed-host proxy configuration without overwriting', async () => {
  const dir = join(await root(), 'config');
  const input = {
    directory: dir,
    origin: 'https://cards.example.com:8443',
    project: 'vcard-unit-test',
    httpPort: 8080,
  };
  expect(await prepareRelease(input)).toMatchObject({
    deployed: false,
    certificatesRequired: true,
  });
  const secret = await readFile(join(dir, 'secrets/mongo_app_uri'), 'utf8');
  expect(secret).toMatch(/^mongodb:\/\/vcard_app:/);
  expect((await stat(join(dir, 'secrets/mongo_app_uri'))).mode & 0o077).toBe(0);
  const proxy = await readFile(join(dir, 'nginx.conf'), 'utf8');
  expect(proxy).toContain("if ($http_host != 'cards.example.com:8443')");
  expect(proxy).toContain(
    'return 308 https://cards.example.com:8443$request_uri',
  );
  expect(proxy).not.toContain('__PRIMARY_');
  expect(await readFile(join(dir, 'release.env'), 'utf8')).not.toContain(
    secret,
  );
  await expect(prepareRelease(input)).rejects.toThrow();
  expect(await readFile(join(dir, 'secrets/mongo_app_uri'), 'utf8')).toBe(
    secret,
  );
});
it('rejects unsafe release input and ambiguous database names', async () => {
  for (const origin of [
    'http://cards.example.com',
    'https://user:password@cards.example.com',
    'https://cards.example.com/path',
  ])
    await expect(
      prepareRelease({
        directory: join(await root(), 'config'),
        origin,
        project: 'valid-project',
        httpPort: 8080,
      }),
    ).rejects.toThrow();
  for (const uri of [
    'mongodb://localhost',
    'mongodb://localhost/admin/path',
    'mongodb://localhost/db.*',
  ])
    expect(() => namedDatabase(uri)).toThrow();
  expect(
    namedDatabase('mongodb://user:secret@mongo:27017/vcard?replicaSet=rs0'),
  ).toBe('vcard');
});
it('loads a private runtime credential file without printing it and rejects ambiguous sources/symlinks', async () => {
  const dir = await root(),
    file = join(dir, 'uri');
  await writeFile(file, 'mongodb://example.invalid/release_fixture', {
    mode: 0o600,
  });
  const env: NodeJS.ProcessEnv = { ...process.env, MONGODB_URI_FILE: file };
  delete env.MONGODB_URI;
  const script = resolve('scripts/runtime-secrets.mjs');
  const good = spawnSync(
    process.execPath,
    ['--import', script, '-e', 'console.log(Boolean(process.env.MONGODB_URI))'],
    { env, encoding: 'utf8' },
  );
  expect(good.status).toBe(0);
  expect(good.stdout.trim()).toBe('true');
  expect(good.stderr).not.toContain('example.invalid');
  const bad = spawnSync(
    process.execPath,
    ['--import', script, '-e', 'process.exit(0)'],
    {
      env: { ...env, MONGODB_URI: 'mongodb://unused.invalid/unused' },
      encoding: 'utf8',
    },
  );
  expect(bad.status).not.toBe(0);
  await symlink(file, join(dir, 'alias'));
  await expect(privateFile(join(dir, 'alias'))).rejects.toThrow();
});
it('keeps an interrupted restore destination unready until explicitly resolved', async () => {
  const dir = await root(),
    media = join(dir, 'media');
  await mkdir(media);
  const storage = new LocalStorage(media);
  await storage.ready();
  await writeFile(join(media, '.vcard-restore-incomplete'), 'incomplete', {
    mode: 0o600,
  });
  await expect(storage.ready()).rejects.toThrow(
    'Restore destination is incomplete',
  );
  await rm(join(media, '.vcard-restore-incomplete'));
  await storage.ready();
});
