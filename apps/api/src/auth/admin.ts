import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  emailSchema,
  passwordSchema,
  timezoneSchema,
  type Environment,
} from '@vcard/contracts';
import type { AuthModels } from './models.js';
import { hashPassword } from './password.js';
import { ApiFault } from '../errors.js';

const bootstrapSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    displayName: z.string().trim().min(1).max(100),
    workspaceName: z.string().trim().min(1).max(100),
  })
  .strict();
export async function bootstrapOwner(
  models: AuthModels,
  raw: z.input<typeof bootstrapSchema>,
  defaults: Pick<Environment, 'APP_NAME' | 'DEFAULT_TIMEZONE'>,
) {
  const input = bootstrapSchema.parse(raw);
  timezoneSchema.parse(defaults.DEFAULT_TIMEZONE);
  const existing = await models.User.findOne({ instanceKey: 'owner' }).lean();
  if (existing) {
    if (existing.normalizedEmail !== input.email)
      throw new ApiFault(
        409,
        'OWNER_EXISTS',
        'An owner already exists. Bootstrap does not replace it.',
      );
    await models.Audit.updateOne(
      { _id: `bootstrap:${existing._id}` },
      {
        $setOnInsert: {
          schemaVersion: 1,
          workspaceId: existing.workspace.id,
          userId: existing._id,
          action: 'owner.bootstrap',
          occurredAt: existing.createdAt,
        },
      },
      { upsert: true },
    );
    return { created: false };
  }
  const id = randomUUID();
  const now = new Date();
  const passwordHash = await hashPassword(input.password);
  // The user, personal workspace and owner membership are one atomic document.
  const owner = await models.User.findOneAndUpdate(
    { instanceKey: 'owner' },
    {
      $setOnInsert: {
        _id: id,
        schemaVersion: 1,
        normalizedEmail: input.email,
        passwordHash,
        displayName: input.displayName,
        status: 'active',
        sessionVersion: 0,
        workspace: {
          id: randomUUID(),
          ownerUserId: id,
          role: 'owner',
          name: input.workspaceName,
          appName: defaults.APP_NAME,
          locale: 'en',
          timezone: defaults.DEFAULT_TIMEZONE,
        },
        createdAt: now,
        updatedAt: now,
      },
    },
    { upsert: true, returnDocument: 'after', runValidators: true },
  )
    .lean()
    .catch(async (error: unknown) => {
      // A competing bootstrap can win either unique index before this upsert commits.
      if (
        typeof error !== 'object' ||
        error === null ||
        !('code' in error) ||
        error.code !== 11000
      )
        throw error;
      const winner = await models.User.findOne({ instanceKey: 'owner' }).lean();
      if (!winner)
        throw new ApiFault(
          409,
          'OWNER_CONFLICT',
          'Existing account data conflicts with owner bootstrap.',
        );
      return winner;
    });
  if (owner.normalizedEmail !== input.email)
    throw new ApiFault(
      409,
      'OWNER_EXISTS',
      'An owner already exists. Bootstrap does not replace it.',
    );
  await models.Audit.updateOne(
    { _id: `bootstrap:${owner._id}` },
    {
      $setOnInsert: {
        schemaVersion: 1,
        workspaceId: owner.workspace.id,
        userId: owner._id,
        action: 'owner.bootstrap',
        occurredAt: owner.createdAt,
      },
    },
    { upsert: true },
  );
  return { created: owner._id === id };
}
async function recover(
  models: AuthModels,
  email: string,
  password: string,
  singletonOnly: boolean,
) {
  const normalizedEmail = emailSchema.parse(email);
  const passwordHash = await hashPassword(passwordSchema.parse(password));
  const now = new Date();
  const owner = await models.User.findOneAndUpdate(
    { ...(singletonOnly ? { instanceKey: 'owner' } : {}), normalizedEmail },
    { $set: { passwordHash, updatedAt: now }, $inc: { sessionVersion: 1 } },
    { returnDocument: 'after', runValidators: true },
  ).lean();
  if (!owner)
    throw new ApiFault(404, 'OWNER_NOT_FOUND', 'Owner account not found.');
  // Epoch change is authoritative even if a process fails before session cleanup.
  await models.Session.updateMany(
    { userId: owner._id, workspaceId: owner.workspace.id, revokedAt: null },
    { $set: { revokedAt: now } },
  );
  await models.Audit.create({
    _id: randomUUID(),
    schemaVersion: 1,
    workspaceId: owner.workspace.id,
    userId: owner._id,
    action: singletonOnly ? 'owner.recovery' : 'account.recovery',
    occurredAt: now,
  });
}

/** Existing bootstrap-owner recovery keeps its original singleton restriction. */
export function recoverOwner(
  models: AuthModels,
  email: string,
  password: string,
) {
  return recover(models, email, password, true);
}
/** Local operator command only: no public reset endpoint or email ownership claim. */
export function recoverAccount(
  models: AuthModels,
  email: string,
  password: string,
) {
  return recover(models, email, password, false);
}
