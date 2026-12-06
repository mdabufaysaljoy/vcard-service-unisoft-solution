import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseEnvironment } from '@vcard/contracts';
import { createMongoDatabase } from '../apps/api/src/database.js';

/** Read-only startup probe: never starts, initializes or replaces a database. */
export async function checkDevelopmentDatabase(uri: string) {
  const database = createMongoDatabase(uri);
  try {
    await database.connection.asPromise();
    const hello = await database.connection.db!.admin().command({ hello: 1 });
    if (typeof hello.setName !== 'string' || hello.isWritablePrimary !== true)
      throw new Error('A writable MongoDB replica set is required.');
  } finally {
    await database.close();
  }
}

async function main() {
  const env = parseEnvironment(process.env);
  if (env.NODE_ENV !== 'development')
    throw new Error('Use npm run dev only with development configuration.');
  await checkDevelopmentDatabase(env.MONGODB_URI);
  console.log('Development database is ready. Starting API and web.');
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  main().catch(() => {
    console.error(
      'Development startup stopped: check .env and the writable MongoDB replica set. For the documented local Docker setup, run:\n' +
        '  docker compose up -d --wait mongo\n' +
        '  docker compose exec -T mongo mongosh --quiet /init-rs.js\n' +
        'Use the replicaSet=rs0&directConnection=true connection options from .env.example, then rerun npm run dev. Existing data is never reset. See README.md for first-owner bootstrap.',
    );
    process.exitCode = 1;
  });
