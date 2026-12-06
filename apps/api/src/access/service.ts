import { randomUUID } from 'node:crypto';
import type { Connection, ClientSession } from 'mongoose';
import { Temporal } from '@js-temporal/polyfill';
import {
  policySchema,
  policyInputSchema,
  type AccessState,
} from '@vcard/contracts';
import type { z } from 'zod';
import { cardModels, type CardRecord } from '../cards/models.js';
import type { OwnerScope } from '../cards/service.js';
import { authModels } from '../auth/models.js';
import { digest, hashPassword, verifyPassword } from '../auth/password.js';
import { ApiFault } from '../errors.js';
import {
  defaultPolicy,
  storedPolicySchema,
  policyState,
  type Grant,
} from './schema.js';
export function createAccessService(
  c: Connection,
  now: () => Date = () => new Date(),
  timezone = 'UTC',
  gtmAllowed = false,
) {
  const { Card, Alias } = cardModels(c),
    grants = c.collection<Grant>('access_grants');
  const key = (id: string, token: string) => digest(`${id}:${token}`);
  const policy = (r: CardRecord) =>
    storedPolicySchema.parse(r.policy ?? defaultPolicy(timezone));
  /** Signed-in people may visit another workspace's card; owners use preview. */
  async function isForeignVisitor(
    publicId: string,
    token: string | null,
    idleTtl: number,
  ) {
    if (!token) return false;
    const models = authModels(c),
      time = now();
    const session = await models.Session.findOne({
      _id: digest(token),
      revokedAt: null,
      expiresAt: { $gt: time },
      lastSeenAt: { $gt: new Date(time.getTime() - idleTtl * 1000) },
    }).lean();
    if (!session) return false;
    const user = await models.User.exists({
      _id: session.userId,
      status: 'active',
      sessionVersion: session.sessionVersion,
      'workspace.id': session.workspaceId,
      'workspace.ownerUserId': session.userId,
      'workspace.role': 'owner',
    });
    return (
      !!user &&
      !!(await Card.exists({
        publicId,
        workspaceId: { $ne: session.workspaceId },
      }))
    );
  }
  function valid(r: CardRecord | null): asserts r is CardRecord {
    if (
      !r ||
      r.status !== 'published' ||
      !r.publishedVersionId ||
      !policy(r).enabled
    )
      throw new ApiFault(404, 'NOT_FOUND', 'Resource not found.');
  }
  async function grant(
    r: CardRecord,
    token?: string | null,
    session?: ClientSession,
  ) {
    if (!token) return null;
    return grants.findOne(
      {
        _id: key(r._id, token),
        version: policy(r).version,
        expiresAt: { $gt: now() },
      },
      session ? { session } : {},
    );
  }
  async function state(
    r: CardRecord | null,
    token?: string | null,
  ): Promise<AccessState> {
    valid(r);
    return {
      publicId: r.publicId,
      state: policyState(policy(r), await grant(r, token), now()),
    };
  }
  function requireState(s: AccessState['state']) {
    if (s !== 'available')
      throw new ApiFault(
        s === 'locked' ? 401 : s === 'activation_required' ? 409 : 403,
        `ACCESS_${s.toUpperCase()}`,
        'Card access is restricted.',
      );
  }
  async function assert(r: CardRecord | null, token?: string | null) {
    const s = await state(r, token);
    requireState(s.state);
  }
  async function resolve(
    kind: 'cards' | 'aliases',
    id: string,
    host: string,
    session?: ClientSession,
  ) {
    const alias =
      kind === 'aliases'
        ? await Alias.findOne({ host, slug: id })
            .session(session ?? null)
            .lean()
        : null;
    const r = await Card.findOne(
      kind === 'cards'
        ? { publicId: id }
        : { _id: alias?.cardId ?? '', workspaceId: alias?.workspaceId ?? '' },
    )
      .session(session ?? null)
      .lean();
    valid(r);
    return r;
  }
  async function revoke(id: string, session: ClientSession) {
    await grants.deleteMany({ cardId: id }, { session });
    await c
      .collection('analytics_visits')
      .deleteMany({ cardId: id }, { session });
  }
  async function audit(
    scope: OwnerScope,
    action:
      'access.policy.update' | 'access.scans.reset' | 'access.status.change',
    session: ClientSession,
  ) {
    await authModels(c).Audit.create(
      [
        {
          _id: randomUUID(),
          schemaVersion: 1,
          ...scope,
          action,
          occurredAt: now(),
        },
      ],
      { session },
    );
  }
  function local(value: string | null, zone: string) {
    return value
      ? Temporal.Instant.from(value)
          .toZonedDateTimeISO(zone)
          .toPlainDateTime()
          .toString({ smallestUnit: 'minute' })
      : null;
  }
  async function owned(scope: OwnerScope, id: string, session?: ClientSession) {
    const r = await Card.findOne({ _id: id, workspaceId: scope.workspaceId })
      .session(session ?? null)
      .lean();
    if (!r) throw new ApiFault(404, 'NOT_FOUND', 'Resource not found.');
    return r;
  }
  function dto(r: CardRecord) {
    const p = policy(r);
    return policySchema.parse({
      id: r._id,
      revision: r.revision,
      enabled: p.enabled,
      hasPassword: !!p.passwordHash,
      timezone: p.timezone,
      startsAt: p.startsAt,
      endsAt: p.endsAt,
      startsLocal: local(p.startsAt, p.timezone),
      endsLocal: local(p.endsAt, p.timezone),
      scanLimit: p.scanLimit,
      scanCount: p.scanCount,
      tracking: p.tracking,
      gtmAllowed,
    });
  }
  const get = async (scope: OwnerScope, id: string) =>
    dto(await owned(scope, id));
  async function update(
    scope: OwnerScope,
    id: string,
    input:
      | z.infer<typeof policyInputSchema>
      | { expectedRevision: number; reset: true },
  ) {
    const previous = await owned(scope, id);
    if (previous.revision !== input.expectedRevision)
      throw new ApiFault(
        409,
        'REVISION_CONFLICT',
        'Card changed. Reload before saving.',
      );
    const p = policy(previous);
    let next = { ...p, version: p.version + 1 };
    if ('reset' in input) next.scanCount = 0;
    else {
      const zone = input.timezone;
      function utc(value: string | null) {
        try {
          return value
            ? Temporal.PlainDateTime.from(value)
                .toZonedDateTime(zone, { disambiguation: 'reject' })
                .toInstant()
                .toString()
            : null;
        } catch {
          throw new ApiFault(
            400,
            'INVALID_SCHEDULE',
            'Use valid, unambiguous dates in the configured timezone.',
          );
        }
      }
      const startsAt = utc(input.startsLocal),
        endsAt = utc(input.endsLocal);
      if (startsAt && endsAt && Date.parse(startsAt) >= Date.parse(endsAt))
        throw new ApiFault(400, 'INVALID_SCHEDULE', 'End must be after start.');
      if (input.scanLimit !== p.scanLimit && !input.confirmLimitChange)
        throw new ApiFault(
          400,
          'CONFIRM_LIMIT',
          'Confirm the visit limit change.',
        );
      if (input.tracking.gtm.enabled && !gtmAllowed)
        throw new ApiFault(
          400,
          'GTM_DISABLED',
          'Deployment must explicitly enable trusted GTM containers first.',
        );
      next = {
        ...next,
        enabled: input.enabled,
        timezone: input.timezone,
        startsAt,
        endsAt,
        scanLimit: input.scanLimit,
        tracking: input.tracking,
        passwordHash:
          input.passwordAction === 'set'
            ? await hashPassword(input.password!)
            : input.passwordAction === 'remove'
              ? null
              : p.passwordHash,
      };
    }
    const session = await c.startSession();
    try {
      await session.withTransaction(async () => {
        const latest = await owned(scope, id, session);
        const savedPolicy = {
          ...next,
          scanCount: 'reset' in input ? 0 : policy(latest).scanCount,
        };
        const r = await Card.findOneAndUpdate(
          {
            _id: id,
            workspaceId: scope.workspaceId,
            revision: input.expectedRevision,
          },
          {
            $set: { policy: savedPolicy, updatedAt: now() },
            $inc: { revision: 1 },
          },
          { session, returnDocument: 'after' },
        ).lean();
        if (!r)
          throw new ApiFault(
            409,
            'REVISION_CONFLICT',
            'Card changed. Reload before saving.',
          );
        await revoke(id, session);
        await audit(
          scope,
          'reset' in input ? 'access.scans.reset' : 'access.policy.update',
          session,
        );
      });
    } finally {
      await session.endSession();
    }
    return get(scope, id);
  }
  function fresh(r: CardRecord, token: string): Grant {
    return {
      _id: key(r._id, token),
      cardId: r._id,
      workspaceId: r.workspaceId,
      version: policy(r).version,
      unlocked: false,
      accepted: false,
      source: 'direct',
      activationId: randomUUID(),
      consent: 'unknown',
      expiresAt: new Date(now().getTime() + 1800000),
    };
  }
  async function unlock(publicId: string, token: string, password: string) {
    const r = await Card.findOne({ publicId }).lean();
    valid(r);
    const p = policy(r),
      s = await state(r, token);
    if (!['locked', 'activation_required', 'available'].includes(s.state))
      requireState(s.state);
    if (!p.passwordHash || !(await verifyPassword(password, p.passwordHash)))
      throw new ApiFault(401, 'UNLOCK_FAILED', 'Unable to unlock this card.');
    // A policy rotation cannot resurrect a grant: version is checked on every delivery.
    const g = (await grant(r, token)) ?? fresh(r, token);
    await grants.replaceOne(
      { _id: g._id },
      { ...g, unlocked: true },
      { upsert: true },
    );
  }
  async function activate(
    publicId: string,
    token: string,
    path: string,
    host: string,
  ) {
    let result: Grant | undefined;
    const session = await c.startSession();
    try {
      await session.withTransaction(async () => {
        const r = await resolve('cards', publicId, host, session),
          p = policy(r);
        const linked = path.startsWith('/q/')
          ? await resolve('cards', path.slice(3), host, session)
          : path.startsWith('/v/')
            ? await resolve('aliases', path.slice(3), host, session)
            : null;
        if (!linked || linked._id !== r._id)
          throw new ApiFault(400, 'INVALID_LANDING', 'Open the card page.');
        let g = await grant(r, token, session);
        const s = policyState(p, g, now());
        if (s !== 'activation_required') requireState(s);
        if (g?.accepted) {
          result = g;
          return;
        }
        const source = path.startsWith('/q/') ? 'qr' : 'direct';
        // Write the card even for aliases/unlimited visits: serialize with policy/status changes.
        const count =
          p.scanCount + (source === 'qr' && p.scanLimit !== null ? 1 : 0);
        const changed = await Card.updateOne(
          { _id: r._id, revision: r.revision },
          { $set: { policy: { ...p, scanCount: count } } },
          { session },
        );
        if (changed.matchedCount !== 1)
          throw new ApiFault(409, 'POLICY_CHANGED', 'Retry this card.');
        g = { ...(g ?? fresh(r, token)), accepted: true, source };
        await grants.replaceOne({ _id: g._id }, g, { upsert: true, session });
        result = g;
      });
    } finally {
      await session.endSession();
    }
    return result!;
  }
  async function consent(
    publicId: string,
    token: string,
    choice: 'allowed' | 'denied',
  ) {
    const r = await Card.findOne({ publicId }).lean();
    await assert(r, token);
    valid(r);
    const g = (await grant(r, token)) ?? fresh(r, token);
    await grants.replaceOne(
      { _id: g._id },
      { ...g, consent: choice },
      { upsert: true },
    );
  }
  async function tracking(publicId: string, token?: string | null) {
    const r = await Card.findOne({ publicId }).lean();
    await assert(r, token);
    valid(r);
    const config = policy(r).tracking;
    return {
      config: {
        ...config,
        gtm: { ...config.gtm, enabled: config.gtm.enabled && gtmAllowed },
      },
      consent: (await grant(r, token))?.consent ?? 'unknown',
    };
  }
  async function migrate() {
    await grants.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await grants.createIndex({ cardId: 1 });
    await c
      .collection<{ _id: string; completedAt: Date }>('schema_migrations')
      .updateOne(
        { _id: '006-access-policy' },
        { $setOnInsert: { completedAt: now() } },
        { upsert: true },
      );
  }
  return {
    isForeignVisitor,
    policy,
    grant,
    state,
    assert,
    resolve,
    revoke,
    audit,
    get,
    update,
    unlock,
    activate,
    consent,
    tracking,
    migrate,
  };
}
export type AccessService = ReturnType<typeof createAccessService>;
