import { randomUUID } from 'node:crypto';
import express, { type ErrorRequestHandler } from 'express';
import helmet from 'helmet';
import { ZodError } from 'zod';
import { ApiFault } from './errors.js';
import type { AuthModule } from './auth/router.js';
import type { Logger } from 'pino';
import type { CardsModule } from './cards/router.js';
import type { Database } from './database.js';

export function createApp(
  database: Database,
  logger: Logger,
  auth?: AuthModule,
  cards?: CardsModule,
) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', false);
  app.use(helmet({ strictTransportSecurity: false }));
  app.use((req, res, next) => {
    const requestId = randomUUID();
    res.locals.requestId = requestId;
    res.set({ 'X-Request-ID': requestId, 'Cache-Control': 'no-store' });
    res.on('finish', () =>
      logger.info(
        { requestId, method: req.method, status: res.statusCode },
        'request completed',
      ),
    );
    next();
  });
  app.use('/api/v1/imports', express.json({ limit: '512kb', strict: true }));
  app.use('/api/v1/cards', express.json({ limit: '256kb', strict: true }));
  app.use(express.json({ limit: '16kb', strict: true }));
  app.get('/api/v1/health', (_req, res) =>
    res.json({ status: 'ok', requestId: res.locals.requestId }),
  );
  app.get('/api/v1/ready', async (_req, res) => {
    if (
      (await database.isReady()) &&
      (!auth || (await auth.isReady())) &&
      (!cards || (await cards.isReady()))
    ) {
      res.json({ status: 'ready', requestId: res.locals.requestId });
      return;
    }
    res.status(503).json({
      error: {
        code: 'DEPENDENCY_UNAVAILABLE',
        message: 'Service is not ready.',
      },
      requestId: res.locals.requestId,
    });
  });
  if (cards) app.use('/api/v1/public', cards.publicRouter);
  if (auth) app.use('/api/v1', auth.router);
  app.use((_req, res) => {
    res.status(404).json({
      error: { code: 'NOT_FOUND', message: 'Resource not found.' },
      requestId: res.locals.requestId,
    });
  });
  const errors: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
    if (error instanceof ApiFault) {
      if (error.status === 429) res.set('Retry-After', '60');
      res.status(error.status).json({
        error: { code: error.code, message: error.message },
        requestId: res.locals.requestId,
      });
      return;
    }
    if (error instanceof ZodError) {
      const fieldErrors: Record<string, string[]> = {};
      for (const issue of error.issues) {
        const key = issue.path.join('.') || 'form';
        (fieldErrors[key] ??= []).push(issue.message);
      }
      res.status(400).json({
        error: {
          code: 'INVALID_INPUT',
          message: 'Check the highlighted fields.',
          fieldErrors,
        },
        requestId: res.locals.requestId,
      });
      return;
    }
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 11000
    ) {
      res.status(409).json({
        error: {
          code: 'CONFLICT',
          message: 'The update conflicts with existing data.',
        },
        requestId: res.locals.requestId,
      });
      return;
    }
    const status =
      typeof error === 'object' && error !== null && 'status' in error
        ? error.status
        : undefined;
    const code =
      status === 413
        ? 'PAYLOAD_TOO_LARGE'
        : status === 400
          ? 'INVALID_JSON'
          : 'INTERNAL_ERROR';
    const httpStatus = status === 413 || status === 400 ? status : 500;
    logger.error({ requestId: res.locals.requestId, code }, 'request failed');
    res.status(httpStatus).json({
      error: {
        code,
        message:
          httpStatus === 500
            ? 'An unexpected error occurred.'
            : 'Request body is invalid or too large.',
      },
      requestId: res.locals.requestId,
    });
  };
  app.use(errors);
  return app;
}
