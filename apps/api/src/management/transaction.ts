import { randomUUID } from 'node:crypto';
import type { Connection, ClientSession } from 'mongoose';
import type { auditActions } from '@vcard/contracts';
import type { OwnerScope } from '../cards/service.js';
import { authModels } from '../auth/models.js';
export async function resourceTransaction<T>(
  c: Connection,
  scope: OwnerScope,
  work: (session: ClientSession) => Promise<T>,
): Promise<T> {
  const locks = c.collection<{ _id: string; fence: string }>('resource_locks');
  try {
    await locks.updateOne(
      { _id: scope.workspaceId },
      { $setOnInsert: { fence: randomUUID() } },
      { upsert: true },
    );
  } catch (e) {
    if (!(e && typeof e === 'object' && 'code' in e && e.code === 11000))
      throw e;
  }
  const session = await c.startSession();
  try {
    return await session.withTransaction(async () => {
      await locks.updateOne(
        { _id: scope.workspaceId },
        { $set: { fence: randomUUID() } },
        { session },
      );
      return work(session);
    });
  } finally {
    await session.endSession();
  }
}
export async function resourceAudit(
  c: Connection,
  scope: OwnerScope,
  action: (typeof auditActions)[number],
  resourceId: string,
  session: ClientSession,
  now: Date = new Date(),
) {
  await authModels(c).Audit.create(
    [
      {
        _id: randomUUID(),
        schemaVersion: 1,
        ...scope,
        action,
        resourceId,
        occurredAt: now,
      },
    ],
    { session },
  );
}
