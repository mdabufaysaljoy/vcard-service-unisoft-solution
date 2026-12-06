import { pino } from 'pino';
import { parseEnvironment } from '@vcard/contracts';
import { createCardsModule } from './cards/router.js';
import { createAuthModule } from './auth/router.js';
import { createApp } from './app.js';
import { createMongoDatabase } from './database.js';

const env = parseEnvironment(process.env);
const logger = pino({
  level: env.LOG_LEVEL,
  redact: ['password', 'token', 'cookie', 'authorization', 'MONGODB_URI'],
});
const database = createMongoDatabase(env.MONGODB_URI);
const cards = createCardsModule(database.connection, env);
const auth = createAuthModule(
  database.connection,
  env,
  undefined,
  cards.privateRouter,
);
const server = createApp(database, logger, auth, cards).listen(
  env.API_PORT,
  env.API_HOST,
  () => logger.info({ port: env.API_PORT }, 'API listening'),
);
let stopping = false;
function shutdown() {
  if (stopping) return;
  stopping = true;
  const deadline = setTimeout(() => process.exit(1), 5000);
  deadline.unref();
  server.close(() => {
    void database.close().then(() => {
      clearTimeout(deadline);
      process.exit(0);
    });
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
