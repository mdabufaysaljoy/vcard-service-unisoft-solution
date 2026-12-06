/** Disposable E2E composition root. Production server never imports this adapter. */
import { pino } from 'pino';
import { parseEnvironment } from '@vcard/contracts';
import { createMongoDatabase } from '../apps/api/src/database.js';
import { createCardsModule } from '../apps/api/src/cards/router.js';
import { createAuthModule } from '../apps/api/src/auth/router.js';
import { createApp } from '../apps/api/src/app.js';
import type { DomainRecord } from '../apps/api/src/domains/service.js';
if (
  process.env.NODE_ENV !== 'test' ||
  !/^mongodb:\/\/127\.0\.0\.1:\d+\/vcard_e2e_/.test(
    process.env.MONGODB_URI ?? '',
  )
)
  throw new Error('Disposable E2E database required');
const env = parseEnvironment(process.env),
  database = createMongoDatabase(env.MONGODB_URI);
async function challenge(host: string) {
  const d = await database.connection
    .collection<DomainRecord>('domains')
    .findOne({ host });
  return d?.challenge ?? 'missing';
}
const cards = createCardsModule(database.connection, env, {
  domainProbe: {
    txt: async (host) => [await challenge(host)],
    addresses: async () => ['8.8.8.8'],
    https: async (host) => challenge(host),
  },
});
const auth = createAuthModule(
    database.connection,
    env,
    undefined,
    cards.privateRouter,
  ),
  server = createApp(database, pino({ level: 'silent' }), auth, cards).listen(
    env.API_PORT,
    env.API_HOST,
  );
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  const timer = setTimeout(() => process.exit(1), 5000);
  timer.unref();
  server.close(() => {
    void database.close().then(() => {
      clearTimeout(timer);
      process.exit(0);
    });
  });
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
