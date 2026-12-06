import { opaqueCookie } from './cookies.js';
import { z } from 'zod';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import type { Connection } from 'mongoose';
import {
  accountUpdateSchema,
  loginSchema,
  registrationSchema,
  passwordUpdateSchema,
  workspaceUpdateSchema,
  paginationSchema,
  type Environment,
  type Owner,
  type auditActions,
} from '@vcard/contracts';
import {
  authModels,
  migrateAuth,
  type UserRecord,
  type SessionRecord,
} from './models.js';
import {
  digest,
  hashPassword,
  opaqueToken,
  verifyPassword,
} from './password.js';
import { Limiter } from './limiter.js';
import { ApiFault } from '../errors.js';

export interface Clock {
  now(): Date;
}
export interface AuthModule {
  router: Router;
  isReady(): Promise<boolean>;
}
interface Actor {
  user: UserRecord;
  session: SessionRecord;
}
export function authenticatedScope(res: Response): {
  userId: string;
  workspaceId: string;
} {
  const actor = res.locals.actor as Actor | undefined;
  if (!actor)
    throw new ApiFault(401, 'UNAUTHENTICATED', 'Sign in to continue.');
  return { userId: actor.user._id, workspaceId: actor.user.workspace.id };
}
export function cookieName(env: Pick<Environment, 'NODE_ENV'>) {
  return env.NODE_ENV === 'production'
    ? '__Host-vcard_session'
    : 'vcard_session';
}
function csrfCookieName(env: Environment) {
  return env.NODE_ENV === 'production' ? '__Host-vcard_csrf' : 'vcard_csrf';
}
function readCookie(req: Request, name: string): string | undefined {
  return opaqueCookie(req.headers.cookie, name) ?? undefined;
}
function sameSecret(a: string, b: string): boolean {
  return (
    a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
  );
}
export function createAuthModule(
  connection: Connection,
  env: Environment,
  clock: Clock = { now: () => new Date() },
  cards?: Router,
): AuthModule {
  const models = authModels(connection);
  let initialized = false;
  void connection
    .asPromise()
    .then(() => migrateAuth(connection, models))
    .then(() => {
      initialized = true;
    })
    .catch(() => undefined);
  const isReady = async () => initialized && connection.readyState === 1;
  const router = Router();
  const limiter = new Limiter(() => clock.now().getTime());
  const sessionCookie = cookieName(env);
  const csrfCookie = csrfCookieName(env);
  const cookieOptions = {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
  };
  const dummyHash = hashPassword(opaqueToken());
  let passwordJobs = 0;
  async function checkPassword(
    password: string,
    encoded: string,
  ): Promise<boolean> {
    if (passwordJobs >= 2)
      throw new ApiFault(
        429,
        'RATE_LIMITED',
        'Too many requests. Try again later.',
      );
    passwordJobs++;
    try {
      return await verifyPassword(password, encoded);
    } finally {
      passwordJobs--;
    }
  }
  function tokenHash(req: Request): string {
    const token = readCookie(req, sessionCookie);
    return token ? digest(token) : 'anonymous';
  }
  function unauthorized(): never {
    throw new ApiFault(401, 'UNAUTHENTICATED', 'Sign in to continue.');
  }
  async function actor(req: Request): Promise<Actor> {
    const now = clock.now();
    const session = await models.Session.findOneAndUpdate(
      {
        _id: tokenHash(req),
        revokedAt: null,
        expiresAt: { $gt: now },
        lastSeenAt: {
          $gt: new Date(now.getTime() - env.SESSION_IDLE_TTL * 1000),
        },
      },
      { $set: { lastSeenAt: now } },
      { returnDocument: 'after' },
    ).lean();
    if (!session) unauthorized();
    const user = await models.User.findOne({
      _id: session.userId,
      status: 'active',
      sessionVersion: session.sessionVersion,
      'workspace.id': session.workspaceId,
      'workspace.ownerUserId': session.userId,
      'workspace.role': 'owner',
    }).lean();
    if (!user) unauthorized();
    return { user, session };
  }
  function ownerDto(user: UserRecord): Owner {
    return {
      account: { email: user.normalizedEmail, displayName: user.displayName },
      workspace: {
        id: user.workspace.id,
        name: user.workspace.name,
        appName: user.workspace.appName,
        locale: user.workspace.locale,
        timezone: user.workspace.timezone,
      },
      baseUrl: env.PUBLIC_BASE_URL,
    };
  }
  async function audit(
    user: UserRecord,
    action: (typeof auditActions)[number],
  ) {
    await models.Audit.create({
      _id: randomUUID(),
      schemaVersion: 1,
      workspaceId: user.workspace.id,
      userId: user._id,
      action,
      occurredAt: clock.now(),
    });
  }
  async function failureAudit(knownUser?: UserRecord | null) {
    // An unknown account must never create history in a different workspace.
    if (knownUser) await audit(knownUser, 'auth.login.failure');
  }
  async function clearChallenge(
    req: Request,
    res: Response,
    clearCookie = true,
  ) {
    const token = readCookie(req, csrfCookie);
    if (token) await models.Csrf.deleteOne({ _id: digest(token) });
    if (clearCookie) res.clearCookie(csrfCookie, cookieOptions);
  }
  async function issueSession(req: Request, res: Response, user: UserRecord) {
    const now = clock.now();
    await models.Session.updateOne(
      { _id: tokenHash(req), userId: user._id, workspaceId: user.workspace.id },
      { $set: { revokedAt: now } },
    );
    const token = opaqueToken();
    await models.Session.create({
      _id: digest(token),
      id: randomUUID(),
      schemaVersion: 1,
      userId: user._id,
      workspaceId: user.workspace.id,
      sessionVersion: user.sessionVersion,
      createdAt: now,
      lastSeenAt: now,
      expiresAt: new Date(now.getTime() + env.SESSION_TTL * 1000),
      revokedAt: null,
    });
    res.cookie(sessionCookie, token, {
      ...cookieOptions,
      maxAge: env.SESSION_TTL * 1000,
    });
    await clearChallenge(req, res);
  }
  router.use(async (req, _res, next) => {
    const allowedHosts = [
      new URL(env.PUBLIC_BASE_URL).host,
      new URL(env.INTERNAL_API_URL).host,
    ];
    if (!req.headers.host || !allowedHosts.includes(req.headers.host))
      throw new ApiFault(403, 'INVALID_HOST', 'Request host is not permitted.');
    if (!(await isReady()))
      throw new ApiFault(
        503,
        'DEPENDENCY_UNAVAILABLE',
        'Service is not ready.',
      );
    limiter.take(`general:${req.ip}`, 360, 60000);
    next();
  });
  router.get('/auth/csrf', async (req, res) => {
    if (
      req.get('X-Requested-With') !== 'vcard' ||
      req.get('Sec-Fetch-Site') === 'cross-site' ||
      (req.get('Origin') &&
        req.get('Origin') !== new URL(env.PUBLIC_BASE_URL).origin)
    )
      throw new ApiFault(
        403,
        'CSRF_REJECTED',
        'Refresh the page and try again.',
      );
    limiter.take(`csrf:${req.ip}`, 120, 60000);
    // Reuse a valid challenge so another tab/autosave cannot invalidate an
    // upload that already received its token. Rotation still follows sessions.
    const existing = readCookie(req, csrfCookie);
    if (
      existing &&
      /^[A-Za-z0-9_-]{43}$/.test(existing) &&
      (await models.Csrf.exists({
        _id: digest(existing),
        sessionHash: tokenHash(req),
        expiresAt: { $gt: clock.now() },
      }))
    ) {
      res.json({ token: existing });
      return;
    }
    await clearChallenge(req, res, false);
    const token = opaqueToken();
    await models.Csrf.create({
      _id: digest(token),
      sessionHash: tokenHash(req),
      expiresAt: new Date(clock.now().getTime() + 20 * 60000),
    });
    res.cookie(csrfCookie, token, { ...cookieOptions, maxAge: 20 * 60000 });
    res.json({ token });
  });
  router.use(async (req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      next();
      return;
    }
    const token = readCookie(req, csrfCookie);
    const supplied = req.get('X-CSRF-Token');
    if (
      req.get('Origin') !== new URL(env.PUBLIC_BASE_URL).origin ||
      req.get('Sec-Fetch-Site') === 'cross-site' ||
      !(
        req.is('application/json') ||
        (req.method === 'POST' && req.path === '/assets')
      ) ||
      !token ||
      !supplied ||
      !/^[A-Za-z0-9_-]{43}$/.test(supplied) ||
      !sameSecret(token, supplied)
    )
      throw new ApiFault(
        403,
        'CSRF_REJECTED',
        'Refresh the page and try again.',
      );
    if (
      !(await models.Csrf.exists({
        _id: digest(token),
        sessionHash: tokenHash(req),
        expiresAt: { $gt: clock.now() },
      }))
    )
      throw new ApiFault(
        403,
        'CSRF_REJECTED',
        'Refresh the page and try again.',
      );
    next();
  });
  router.post('/auth/register', async (req, res) => {
    limiter.take(`register-ip:${req.ip}`, 20, 60 * 60000);
    const input = registrationSchema.parse(req.body);
    limiter.take(`register-email:${digest(input.email)}`, 5, 60 * 60000);
    const now = clock.now();
    let signedIn = false;
    if (readCookie(req, sessionCookie)) {
      try {
        await actor(req);
        signedIn = true;
      } catch (error) {
        if (!(error instanceof ApiFault && error.status === 401)) throw error;
      }
    }
    if (signedIn)
      throw new ApiFault(
        409,
        'ALREADY_SIGNED_IN',
        'Sign out before creating another account.',
      );
    const hello = await connection.db!.admin().command({ hello: 1 });
    if (typeof hello.setName !== 'string' || hello.isWritablePrimary !== true)
      throw new ApiFault(
        503,
        'DEPENDENCY_UNAVAILABLE',
        'Service is not ready.',
      );
    if (passwordJobs >= 2)
      throw new ApiFault(
        429,
        'RATE_LIMITED',
        'Too many requests. Try again later.',
      );
    passwordJobs++;
    try {
      const id = randomUUID(),
        token = opaqueToken();
      const user: UserRecord = {
        _id: id,
        schemaVersion: 1,
        normalizedEmail: input.email,
        passwordHash: await hashPassword(input.password),
        displayName: input.displayName,
        status: 'active',
        sessionVersion: 0,
        workspace: {
          id: randomUUID(),
          ownerUserId: id,
          role: 'owner',
          name: input.workspaceName,
          appName: env.APP_NAME,
          locale: 'en',
          timezone: env.DEFAULT_TIMEZONE,
        },
        createdAt: now,
        updatedAt: now,
      };
      // Do not grant the singleton administrative instanceKey to public accounts.
      // Publish cookies only after the complete transaction commits.
      const session = await connection.startSession();
      try {
        await session
          .withTransaction(async () => {
            const challenge = readCookie(req, csrfCookie);
            const consumed =
              challenge &&
              (await models.Csrf.deleteOne(
                {
                  _id: digest(challenge),
                  sessionHash: tokenHash(req),
                  expiresAt: { $gt: clock.now() },
                },
                { session },
              ));
            if (!consumed || consumed.deletedCount !== 1)
              throw new ApiFault(
                403,
                'CSRF_REJECTED',
                'Refresh the page and try again.',
              );
            await models.User.create([user], { session });
            await models.Session.create(
              [
                {
                  _id: digest(token),
                  id: randomUUID(),
                  schemaVersion: 1,
                  userId: id,
                  workspaceId: user.workspace.id,
                  sessionVersion: 0,
                  createdAt: now,
                  lastSeenAt: now,
                  expiresAt: new Date(now.getTime() + env.SESSION_TTL * 1000),
                  revokedAt: null,
                },
              ],
              { session },
            );
            await models.Audit.create(
              (['auth.register', 'auth.login.success'] as const).map(
                (action) => ({
                  _id: randomUUID(),
                  schemaVersion: 1,
                  userId: id,
                  workspaceId: user.workspace.id,
                  action,
                  occurredAt: now,
                }),
              ),
              { session, ordered: true },
            );
          })
          .catch((error: unknown) => {
            if (
              error &&
              typeof error === 'object' &&
              'code' in error &&
              error.code === 11000
            )
              throw new ApiFault(
                409,
                'ACCOUNT_UNAVAILABLE',
                'Unable to create this account. Try signing in or use another email address.',
              );
            throw error;
          });
      } finally {
        await session.endSession();
      }
      res.cookie(sessionCookie, token, {
        ...cookieOptions,
        maxAge: env.SESSION_TTL * 1000,
      });
      res.clearCookie(csrfCookie, cookieOptions);
      res.status(201).json(ownerDto(user));
    } finally {
      passwordJobs--;
    }
  });
  router.post('/auth/login', async (req, res) => {
    limiter.take(`login-ip:${req.ip}`, 25, 15 * 60000);
    const result = loginSchema.safeParse(req.body);
    if (!result.success) {
      await failureAudit();
      throw new ApiFault(
        401,
        'INVALID_LOGIN',
        'Email or password is incorrect.',
      );
    }
    const { email, password } = result.data;
    limiter.take(`login-email:${digest(email)}`, 10, 15 * 60000);
    const user = await models.User.findOne({
      normalizedEmail: email,
      status: 'active',
    }).lean();
    const valid = await checkPassword(
      password,
      user?.passwordHash ?? (await dummyHash),
    );
    if (!user || !valid) {
      await failureAudit(user);
      throw new ApiFault(
        401,
        'INVALID_LOGIN',
        'Email or password is incorrect.',
      );
    }
    const current = await models.User.findOne({
      _id: user._id,
      sessionVersion: user.sessionVersion,
      'workspace.ownerUserId': user._id,
      'workspace.role': 'owner',
      status: 'active',
    }).lean();
    if (!current)
      throw new ApiFault(
        401,
        'INVALID_LOGIN',
        'Email or password is incorrect.',
      );
    await issueSession(req, res, current);
    await audit(current, 'auth.login.success');
    res.json(ownerDto(current));
  });
  // Every remaining API route independently authenticates, including unknown management paths.
  router.use(async (req, res, next) => {
    res.locals.actor = await actor(req);
    next();
  });
  function current(res: Response): Actor {
    return res.locals.actor as Actor;
  }
  function scope(user: UserRecord) {
    return {
      _id: user._id,
      'workspace.id': user.workspace.id,
      'workspace.ownerUserId': user._id,
      sessionVersion: user.sessionVersion,
    };
  }
  if (cards) router.use(cards);
  router.get('/auth/me', (_req, res) => res.json(ownerDto(current(res).user)));
  router.post('/auth/logout', async (req, res) => {
    const { user, session } = current(res);
    await models.Session.updateOne(
      { _id: session._id, userId: user._id, workspaceId: user.workspace.id },
      { $set: { revokedAt: clock.now() } },
    );
    res.clearCookie(sessionCookie, cookieOptions);
    await clearChallenge(req, res);
    await audit(user, 'auth.logout');
    res.status(204).end();
  });
  router.patch('/account', async (req, res) => {
    const input = accountUpdateSchema.parse(req.body);
    const { user } = current(res);
    limiter.take(`sensitive:${user._id}`, 10, 15 * 60000);
    if (!(await checkPassword(input.currentPassword, user.passwordHash)))
      throw new ApiFault(
        400,
        'INVALID_PASSWORD',
        'Current password is incorrect.',
      );
    const updated = await models.User.findOneAndUpdate(
      scope(user),
      {
        $set: {
          normalizedEmail: input.email,
          displayName: input.displayName,
          updatedAt: clock.now(),
        },
      },
      { returnDocument: 'after', runValidators: true },
    ).lean();
    if (!updated) unauthorized();
    await audit(updated, 'account.update');
    res.json(ownerDto(updated));
  });
  router.patch('/workspace', async (req, res) => {
    const input = workspaceUpdateSchema.parse(req.body);
    const { user } = current(res);
    const updated = await models.User.findOneAndUpdate(
      scope(user),
      {
        $set: {
          'workspace.name': input.name,
          'workspace.appName': input.appName,
          'workspace.locale': input.locale,
          'workspace.timezone': input.timezone,
          updatedAt: clock.now(),
        },
      },
      { returnDocument: 'after', runValidators: true },
    ).lean();
    if (!updated) unauthorized();
    await audit(updated, 'workspace.update');
    res.json(ownerDto(updated));
  });
  router.get(['/workspace', '/workspace/:workspaceId'], (req, res) => {
    const { user } = current(res);
    if (req.params.workspaceId && req.params.workspaceId !== user.workspace.id)
      throw new ApiFault(404, 'NOT_FOUND', 'Resource not found.');
    res.json(ownerDto(user));
  });
  router.post('/account/password', async (req, res) => {
    const input = passwordUpdateSchema.parse(req.body);
    const { user } = current(res);
    limiter.take(`sensitive:${user._id}`, 10, 15 * 60000);
    if (!(await checkPassword(input.currentPassword, user.passwordHash)))
      throw new ApiFault(
        400,
        'INVALID_PASSWORD',
        'Current password is incorrect.',
      );
    const passwordHash = await hashPassword(input.newPassword);
    const updated = await models.User.findOneAndUpdate(
      scope(user),
      {
        $set: { passwordHash, updatedAt: clock.now() },
        $inc: { sessionVersion: 1 },
      },
      { returnDocument: 'after', runValidators: true },
    ).lean();
    if (!updated) unauthorized();
    await models.Session.updateMany(
      { userId: user._id, workspaceId: user.workspace.id, revokedAt: null },
      { $set: { revokedAt: clock.now() } },
    );
    await issueSession(req, res, updated);
    await audit(updated, 'auth.password.change');
    res.status(204).end();
  });
  router.post('/auth/revoke-sessions', async (req, res) => {
    const { user } = current(res);
    const updated = await models.User.findOneAndUpdate(
      scope(user),
      { $inc: { sessionVersion: 1 }, $set: { updatedAt: clock.now() } },
      { returnDocument: 'after' },
    ).lean();
    if (!updated) unauthorized();
    await models.Session.updateMany(
      { userId: user._id, workspaceId: user.workspace.id, revokedAt: null },
      { $set: { revokedAt: clock.now() } },
    );
    await audit(user, 'auth.sessions.revoke');
    res.clearCookie(sessionCookie, cookieOptions);
    await clearChallenge(req, res);
    res.status(204).end();
  });
  router.get('/auth/sessions', async (_req, res) => {
    const { user, session } = current(res);
    const now = clock.now();
    const items = await models.Session.find({
      userId: user._id,
      workspaceId: user.workspace.id,
      sessionVersion: user.sessionVersion,
      revokedAt: null,
      expiresAt: { $gt: now },
      lastSeenAt: {
        $gt: new Date(now.getTime() - env.SESSION_IDLE_TTL * 1000),
      },
    })
      .sort({ createdAt: -1, id: -1 })
      .limit(100)
      .lean();
    res.json({
      items: items.map((item) => ({
        id: item.id,
        current: item._id === session._id,
        createdAt: item.createdAt.toISOString(),
        lastSeenAt: item.lastSeenAt.toISOString(),
        expiresAt: item.expiresAt.toISOString(),
      })),
    });
  });
  router.get('/audit-events', async (req, res) => {
    const { page, pageSize, cursor } = paginationSchema
      .extend({
        cursor: z
          .string()
          .max(200)
          .regex(/^[A-Za-z0-9_-]+$/)
          .optional(),
      })
      .strict()
      .parse(req.query);
    let before: { time: string; id: string } | null = null;
    if (cursor) {
      try {
        before = z
          .object({ time: z.iso.datetime(), id: z.uuid() })
          .strict()
          .parse(JSON.parse(Buffer.from(cursor, 'base64url').toString()));
      } catch {
        throw new ApiFault(400, 'INVALID_CURSOR', 'Invalid history cursor.');
      }
    }
    const { user } = current(res);
    const scope = {
      workspaceId: user.workspace.id,
      occurredAt: { $gt: new Date(clock.now().getTime() - 365 * 86400000) },
      ...(before
        ? {
            $or: [
              { occurredAt: { $lt: new Date(before.time) } },
              { occurredAt: new Date(before.time), _id: { $lt: before.id } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      models.Audit.find(scope)
        .sort({ occurredAt: -1, _id: -1 })
        .skip(cursor ? 0 : (page - 1) * pageSize)
        .limit(pageSize)
        .lean(),
      models.Audit.countDocuments(scope),
    ]);
    res.json({
      items: items.map((event) => ({
        id: event._id,
        action: event.action,
        ...(event.resourceId ? { resourceId: event.resourceId } : {}),
        occurredAt: event.occurredAt.toISOString(),
      })),
      page,
      pageSize,
      total,
      nextCursor:
        items.length === pageSize &&
        (cursor ? total > pageSize : page * pageSize < total)
          ? Buffer.from(
              JSON.stringify({
                time: items.at(-1)!.occurredAt.toISOString(),
                id: items.at(-1)!._id,
              }),
            ).toString('base64url')
          : null,
    });
  });
  return { router, isReady };
}
