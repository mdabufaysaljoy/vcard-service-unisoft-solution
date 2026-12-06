import { migrateManagement } from '../apps/api/src/management/models.js';
import { migrateDomains } from '../apps/api/src/domains/service.js';
import { createAccessService } from '../apps/api/src/access/service.js';
import { migrateAnalytics } from '../apps/api/src/analytics/models.js';
import { parseArgs } from 'node:util';
import { stdin, stdout } from 'node:process';
import { parseEnvironment, passwordSchema } from '@vcard/contracts';
import { createMongoDatabase } from '../apps/api/src/database.js';
import { authModels, migrateAuth } from '../apps/api/src/auth/models.js';
import {
  bootstrapOwner,
  recoverOwner,
  recoverAccount,
} from '../apps/api/src/auth/admin.js';
import { migrateMedia } from '../apps/api/src/media/models.js';
import { migrateCards, migrateQr } from '../apps/api/src/cards/models.js';
import { ApiFault } from '../apps/api/src/errors.js';

async function hiddenPassword(label: string): Promise<string> {
  if (!stdin.isTTY)
    throw new ApiFault(
      400,
      'STDIN_REQUIRED',
      'Use --password-stdin when input is not a terminal.',
    );
  stdout.write(label);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding('utf8');
  return new Promise((resolve, reject) => {
    let value = '';
    function finish() {
      stdin.off('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write('\n');
    }
    function onData(chunk: string) {
      for (const char of chunk) {
        if (char === '\u0003' || char === '\u0004') {
          finish();
          reject(new ApiFault(400, 'CANCELLED', 'Cancelled.'));
          return;
        }
        if (char === '\r' || char === '\n') {
          finish();
          resolve(value);
          return;
        }
        if (char === '\u007f' || char === '\b')
          value = Array.from(value).slice(0, -1).join('');
        else if (char >= ' ' && Buffer.byteLength(value + char) <= 512)
          value += char;
      }
    }
    stdin.on('data', onData);
  });
}
async function readPassword(fromStdin: boolean) {
  if (!fromStdin) {
    const password = await hiddenPassword(
      'Password (12–128 characters, hidden): ',
    );
    const confirmation = await hiddenPassword('Confirm password (hidden): ');
    if (password !== confirmation)
      throw new ApiFault(400, 'PASSWORD_MISMATCH', 'Passwords do not match.');
    return passwordSchema.parse(password);
  }
  let input = '';
  for await (const chunk of stdin) {
    input += String(chunk);
    if (Buffer.byteLength(input) > 1024)
      throw new ApiFault(400, 'INVALID_INPUT', 'Password input is too large.');
  }
  const password = input.replace(/\r?\n$/, '');
  if (/[\r\n]/.test(password))
    throw new ApiFault(
      400,
      'INVALID_INPUT',
      'Supply exactly one password line.',
    );
  return passwordSchema.parse(password);
}
async function main() {
  const { values, positionals } = parseArgs({
    options: {
      email: { type: 'string' },
      'display-name': { type: 'string' },
      'workspace-name': { type: 'string' },
      'password-stdin': { type: 'boolean', default: false },
    },
    allowPositionals: true,
    strict: true,
  });
  const action = positionals[0];
  if (
    positionals.length !== 1 ||
    ![
      'bootstrap',
      'reset-password',
      'reset-account-password',
      'migrate',
    ].includes(action ?? '')
  )
    throw new ApiFault(
      400,
      'USAGE',
      'Use bootstrap, reset-password, reset-account-password or migrate.',
    );
  const env = parseEnvironment(process.env);
  const password =
    action === 'migrate'
      ? undefined
      : await readPassword(values['password-stdin']);
  const database = createMongoDatabase(env.MONGODB_URI);
  try {
    await database.connection.asPromise();
    const models = authModels(database.connection);
    await migrateAuth(database.connection, models);
    await migrateCards(database.connection);
    await migrateQr(database.connection);
    await migrateAnalytics(database.connection);
    await createAccessService(database.connection).migrate();
    await migrateMedia(database.connection);
    await migrateManagement(database.connection);
    await migrateDomains(database.connection);
    if (action === 'migrate') {
      stdout.write(
        'Migrations 001-owner-auth and 002-cards applied (repeatable, additive indexes).\n',
      );
      return;
    }
    if (!values.email || !password)
      throw new ApiFault(400, 'USAGE', '--email is required.');
    if (action === 'bootstrap') {
      if (!values['display-name'] || !values['workspace-name'])
        throw new ApiFault(
          400,
          'USAGE',
          '--display-name and --workspace-name are required.',
        );
      const result = await bootstrapOwner(
        models,
        {
          email: values.email,
          password,
          displayName: values['display-name'],
          workspaceName: values['workspace-name'],
        },
        env,
      );
      stdout.write(
        result.created
          ? 'Owner and private workspace created.\n'
          : 'Owner already exists; credentials and workspace preserved.\n',
      );
    } else {
      await (
        action === 'reset-account-password' ? recoverAccount : recoverOwner
      )(models, values.email, password);
      stdout.write(
        'Account password reset. All existing sessions are invalidated.\n',
      );
    }
  } finally {
    await database.close();
  }
}
void main().catch((error: unknown) => {
  // Never print arbitrary driver/validation errors: they can contain credentials or input.
  process.stderr.write(
    error instanceof ApiFault
      ? `${error.message}\n`
      : 'Administrative command failed. Check input, password policy, configuration and database availability.\n',
  );
  process.exitCode = 1;
});
