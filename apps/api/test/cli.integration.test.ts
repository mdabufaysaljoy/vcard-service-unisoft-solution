import { afterAll, beforeAll, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createMongoDatabase } from '../src/database.js';
import { authModels } from '../src/auth/models.js';
import { verifyPassword } from '../src/auth/password.js';
let mongo: MongoMemoryServer;
let database: ReturnType<typeof createMongoDatabase>;
beforeAll(async () => {
  mongo = await MongoMemoryServer.create({ binary: { version: '8.0.17' } });
  database = createMongoDatabase(mongo.getUri('vcard_cli_disposable'));
  await database.connection.asPromise();
});
afterAll(async () => {
  await database?.close();
  await mongo?.stop();
});
async function cli(command: string, args: string[], password?: string) {
  const child = spawn('npm', ['run', command, '--', ...args], {
    env: {
      ...process.env,
      NODE_ENV: 'test',
      MONGODB_URI: mongo.getUri('vcard_cli_disposable'),
      PUBLIC_BASE_URL: 'http://localhost:3000',
      INTERNAL_API_URL: 'http://127.0.0.1:4000',
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk: Buffer) => {
    output += chunk.toString();
  });
  child.stderr.on('data', (chunk: Buffer) => {
    output += chunk.toString();
  });
  child.stdin.end(password === undefined ? '' : `${password}\n`);
  const code = await new Promise<number | null>((resolve, reject) => {
    child.on('error', reject);
    child.on('exit', resolve);
  });
  return { code, output };
}
it('runs documented bootstrap, recovery and migration commands with secret stdin on a disposable DB', async () => {
  const email = 'cli-owner@example.test';
  const password = randomBytes(24).toString('base64url');
  const replacement = randomBytes(24).toString('base64url');
  const args = [
    '--email',
    email,
    '--display-name',
    'CLI test owner',
    '--workspace-name',
    'CLI test workspace',
    '--password-stdin',
  ];
  const created = await cli('owner:bootstrap', args, password);
  expect(created.code).toBe(0);
  expect(created.output).toContain('Owner and private workspace created.');
  expect(created.output).not.toContain(password);
  const models = authModels(database.connection);
  const first = await models.User.findOne().lean();
  expect(first).toBeTruthy();
  const repeated = await cli('owner:bootstrap', args, replacement);
  expect(repeated.code).toBe(0);
  expect(repeated.output).toContain('credentials and workspace preserved');
  expect((await models.User.findOne().lean())!._id).toBe(first!._id);
  expect(
    await verifyPassword(
      password,
      (await models.User.findOne().lean())!.passwordHash,
    ),
  ).toBe(true);
  const failed = await cli(
    'owner:reset-password',
    ['--email', email, '--password-stdin'],
    'short',
  );
  expect(failed.code).toBe(1);
  expect(failed.output).not.toContain('short');
  const reset = await cli(
    'owner:reset-password',
    ['--email', email, '--password-stdin'],
    replacement,
  );
  expect(reset.code).toBe(0);
  expect(reset.output).not.toContain(replacement);
  expect(
    await verifyPassword(
      replacement,
      (await models.User.findOne().lean())!.passwordHash,
    ),
  ).toBe(true);
  expect((await models.User.findOne().lean())!.sessionVersion).toBe(1);
  for (let index = 0; index < 2; index++)
    expect((await cli('migrate', [])).code).toBe(0);
  expect(await models.User.countDocuments()).toBe(1);
  expect((await models.User.findOne().lean())!.workspace.id).toBe(
    first!.workspace.id,
  );
  expect(await models.Audit.countDocuments({ action: 'owner.bootstrap' })).toBe(
    1,
  );
  expect(await models.Audit.countDocuments({ action: 'owner.recovery' })).toBe(
    1,
  );
});
