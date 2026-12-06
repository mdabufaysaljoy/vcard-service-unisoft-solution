import { randomBytes } from 'node:crypto';
import { mkdir, readdir, writeFile, readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { parseWebEnvironment, backupDatabaseName } from '@vcard/contracts';
/** Creates local configuration only; never starts services, changes DNS or requests certificates. */
export async function prepareRelease(input: {
  directory: string;
  origin: string;
  project: string;
  httpPort: number;
  database?: string;
}) {
  const env = parseWebEnvironment({
      NODE_ENV: 'production',
      PUBLIC_BASE_URL: input.origin,
      INTERNAL_API_URL: 'http://api:4000',
    }),
    origin = new URL(env.PUBLIC_BASE_URL);
  if (
    !/^[a-z0-9][a-z0-9-]{2,60}$/.test(input.project) ||
    !Number.isInteger(input.httpPort) ||
    input.httpPort < 1024 ||
    input.httpPort > 65535 ||
    !/^[A-Za-z0-9.-]+$/.test(origin.hostname)
  )
    throw new Error('Use a safe project/hostname and unprivileged HTTP port.');
  const httpsPort = Number(origin.port || 443);
  if (httpsPort === input.httpPort)
    throw new Error('HTTP and HTTPS ports must differ.');
  if (
    /[\r\n#$]/.test(input.directory) ||
    input.directory.includes(String.fromCharCode(0))
  )
    throw new Error('Use a simple local configuration path.');
  const directory = resolve(input.directory),
    database = backupDatabaseName.parse(input.database ?? 'vcard');
  // New directory only: existing secrets/configuration are never overwritten.
  await mkdir(directory, { mode: 0o700 });
  if ((await readdir(directory)).length)
    throw new Error('Release configuration directory is not empty.');
  for (const name of ['secrets', 'tls', 'backups'])
    await mkdir(join(directory, name), { mode: 0o700 });
  const appPassword = randomBytes(32).toString('base64url');
  const secrets = {
    mongo_admin_password: randomBytes(48).toString('base64url'),
    mongo_app_password: appPassword,
    mongo_replica_key: randomBytes(512).toString('base64'),
    mongo_app_uri: `mongodb://vcard_app:${appPassword}@mongo:27017/${database}?authSource=${database}&replicaSet=rs0&directConnection=true`,
    backup_key: randomBytes(48).toString('base64url'),
  };
  for (const [name, value] of Object.entries(secrets))
    await writeFile(join(directory, 'secrets', name), value, {
      flag: 'wx',
      mode: 0o600,
    });
  const template = await readFile(
    new URL('../infra/nginx/nginx.conf.template', import.meta.url),
    'utf8',
  );
  const proxy = template
    .replaceAll('__PRIMARY_HOST__', origin.hostname)
    .replaceAll('__PRIMARY_AUTHORITY__', origin.host)
    .replaceAll('__PUBLIC_ORIGIN__', origin.origin);
  await writeFile(join(directory, 'nginx.conf'), proxy, {
    flag: 'wx',
    mode: 0o644,
  });
  const config = `# Private local paths; no credentials. Keep outside the repository.\nRELEASE_PROJECT_NAME=${input.project}\nRELEASE_CONFIG_DIR=${directory}\nPUBLIC_BASE_URL=${origin.origin}\nHTTPS_PORT=${httpsPort}\nHTTP_PORT=${input.httpPort}\nRELEASE_BIND_ADDRESS=127.0.0.1\nMONGO_APP_DB=${database}\n`;
  await writeFile(join(directory, 'release.env'), config, {
    flag: 'wx',
    mode: 0o600,
  });
  return {
    directory,
    origin: origin.origin,
    project: input.project,
    certificatesRequired: true,
    deployed: false,
  };
}
async function main() {
  const { values } = parseArgs({
    options: {
      directory: { type: 'string' },
      origin: { type: 'string' },
      project: { type: 'string' },
      'http-port': { type: 'string' },
      database: { type: 'string' },
    },
    strict: true,
  });
  if (!values.directory || !values.origin || !values.project)
    throw new Error(
      'Specify --directory <new-path> --origin <original-https-origin> --project <dedicated-name> --http-port <port>.',
    );
  console.log(
    JSON.stringify(
      await prepareRelease({
        directory: values.directory,
        origin: values.origin,
        project: values.project,
        httpPort: Number(values['http-port'] ?? 8080),
        ...(values.database ? { database: values.database } : {}),
      }),
    ),
  );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  main().catch(() => {
    console.error(
      'Configuration preparation failed. Use a new directory and valid HTTPS origin/project/ports. Existing configuration is not overwritten; inspect any newly created partial directory privately.',
    );
    process.exitCode = 1;
  });
