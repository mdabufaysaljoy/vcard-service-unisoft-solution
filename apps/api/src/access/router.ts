import { opaqueCookie } from '../auth/cookies.js';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { policyInputSchema, type Environment } from '@vcard/contracts';
import { opaqueToken } from '../auth/password.js';
import { authenticatedScope } from '../auth/router.js';
import { Limiter } from '../auth/limiter.js';
import { excludedAnalytics } from '../analytics/router.js';
import { ApiFault } from '../errors.js';
import type { AccessService } from './service.js';
export function accessToken(req: Request): string | null {
  const name =
    process.env.NODE_ENV === 'production'
      ? '__Host-vcard_access'
      : 'vcard_access';
  return opaqueCookie(req.get('Cookie'), name);
}
export function accessRouters(service: AccessService, env: Environment) {
  const privateRouter = Router(),
    publicRouter = Router(),
    limiter = new Limiter(() => Date.now());
  let jobs = 0;
  const origin = new URL(env.PUBLIC_BASE_URL).origin,
    host = new URL(origin).host;
  function session(req: Request, res: Response) {
    let token = accessToken(req);
    if (!token) {
      token = opaqueToken();
      res.cookie(
        env.NODE_ENV === 'production' ? '__Host-vcard_access' : 'vcard_access',
        token,
        {
          httpOnly: true,
          secure: env.NODE_ENV === 'production',
          sameSite: 'lax',
          path: '/',
          maxAge: 1800000,
        },
      );
    }
    return token;
  }
  async function bounded<T>(fn: () => Promise<T>) {
    if (jobs >= 2) throw new ApiFault(429, 'ACCESS_BUSY', 'Retry shortly.');
    jobs++;
    try {
      return await fn();
    } finally {
      jobs--;
    }
  }
  privateRouter.get('/cards/:id/policy', async (req, res) =>
    res.json(await service.get(authenticatedScope(res), String(req.params.id))),
  );
  privateRouter.patch('/cards/:id/policy', async (req, res) => {
    limiter.take(`policy:${authenticatedScope(res).workspaceId}`, 20, 60000);
    const input = policyInputSchema.parse(req.body);
    res.json(
      await bounded(() =>
        service.update(authenticatedScope(res), String(req.params.id), input),
      ),
    );
  });
  privateRouter.post('/cards/:id/reset-scans', async (req, res) => {
    const body = z
      .object({
        expectedRevision: z.number().int().positive(),
        confirmation: z.literal('RESET SCAN COUNT'),
      })
      .strict()
      .parse(req.body);
    res.json(
      await service.update(authenticatedScope(res), String(req.params.id), {
        expectedRevision: body.expectedRevision,
        reset: true,
      }),
    );
  });
  for (const kind of ['cards', 'aliases'] as const)
    publicRouter.get(`/${kind}/:identifier/state`, async (req, res) =>
      res.json(
        await service.state(
          await service.resolve(
            kind,
            kind === 'aliases'
              ? String(req.params.identifier).toLowerCase()
              : String(req.params.identifier),
            host,
          ),
          accessToken(req),
        ),
      ),
    );
  // Case-sensitive opaque IDs must never be normalized.
  publicRouter.use((req, _res, next) => {
    if (req.method !== 'POST') return next();
    if (
      req.get('Origin') !== origin ||
      !req.is('application/json') ||
      (req.get('Sec-Fetch-Site') && req.get('Sec-Fetch-Site') !== 'same-origin')
    )
      throw new ApiFault(
        403,
        'ACCESS_ORIGIN',
        'Use the same-origin card page.',
      );
    next();
  });
  publicRouter.post('/cards/:publicId/session', async (req, res) => {
    z.object({}).strict().parse(req.body);
    limiter.take(`session:${req.ip}`, 120, 60000);
    await service.resolve('cards', String(req.params.publicId), host);
    session(req, res);
    res.json({ ready: true });
  });
  publicRouter.post('/cards/:publicId/unlock', async (req, res) => {
    limiter.take(`unlock:${req.ip}`, 10, 60000);
    limiter.take(`unlock-card:${req.params.publicId}:${req.ip}`, 5, 60000);
    const body = z
      .object({ password: z.string().min(1).max(128) })
      .strict()
      .parse(req.body);
    const token = accessToken(req);
    if (!token)
      throw new ApiFault(409, 'SESSION_REQUIRED', 'Retry from the card page.');
    await bounded(() =>
      service.unlock(String(req.params.publicId), token, body.password),
    );
    res.json({ unlocked: true });
  });
  publicRouter.post('/cards/:publicId/activate', async (req, res) => {
    limiter.take(`activate:${req.ip}`, 120, 60000);
    if (
      excludedAnalytics(req) &&
      (excludedAnalytics(req, false) ||
        !(await service.isForeignVisitor(
          String(req.params.publicId),
          opaqueCookie(
            req.get('Cookie'),
            env.NODE_ENV === 'production'
              ? '__Host-vcard_session'
              : 'vcard_session',
          ),
          env.SESSION_IDLE_TTL,
        )))
    )
      throw new ApiFault(
        403,
        'VISIT_EXCLUDED',
        'Use the private owner preview or open this card in a regular browser.',
      );
    const body = z
        .object({ path: z.string().max(100) })
        .strict()
        .parse(req.body),
      token = accessToken(req);
    if (!token)
      throw new ApiFault(409, 'SESSION_REQUIRED', 'Retry from the card page.');
    await service.activate(String(req.params.publicId), token, body.path, host);
    res.json({ accepted: true });
  });
  publicRouter.get('/cards/:publicId/tracking', async (req, res) =>
    res.json(
      await service.tracking(String(req.params.publicId), accessToken(req)),
    ),
  );
  publicRouter.post('/cards/:publicId/consent', async (req, res) => {
    limiter.take(`consent:${req.ip}`, 120, 60000);
    const body = z
      .object({ choice: z.enum(['allowed', 'denied']) })
      .strict()
      .parse(req.body);
    await service.consent(
      String(req.params.publicId),
      session(req, res),
      body.choice,
    );
    res.json({ saved: true });
  });
  return { privateRouter, publicRouter };
}
