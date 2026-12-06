import { afterAll, beforeAll, expect, it } from 'vitest';
import { MongoMemoryServer, MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { pino } from 'pino';
import { createMongoDatabase, type Database } from '../src/database.js';
import { createApp } from '../src/app.js';
import { readySchema } from '@vcard/contracts';
import { checkDevelopmentDatabase } from '../../../scripts/dev-check.js';
let mongo: MongoMemoryServer;
let database: Database;
beforeAll(async () => {
  mongo = await MongoMemoryServer.create({ binary: { version: '8.0.17' } });
  database = createMongoDatabase(mongo.getUri('vcard_disposable_test'));
});
afterAll(async () => {
  await database?.close();
  await mongo?.stop();
});
it('reports a real MongoDB ping, then reports not-ready after database loss', async () => {
  const app = createApp(database, pino({ level: 'silent' }));
  await expect.poll(() => database.isReady(), { timeout: 10000 }).toBe(true);
  const ready = await request(app).get('/api/v1/ready');
  expect(ready.status).toBe(200);
  expect(readySchema.safeParse(ready.body).success).toBe(true);
  await mongo.stop();
  const unavailable = await request(app).get('/api/v1/ready');
  expect(unavailable.status).toBe(503);
  expect(unavailable.body.error.code).toBe('DEPENDENCY_UNAVAILABLE');
  expect((await request(app).get('/api/v1/health')).status).toBe(200);
});
it('handles an initially unavailable DB without leaking connection details', async () => {
  const unavailable = createMongoDatabase(
    'mongodb://127.0.0.1:1/vcard_disposable_test',
  );
  try {
    const response = await request(
      createApp(unavailable, pino({ level: 'silent' })),
    ).get('/api/v1/ready');
    expect(response.status).toBe(503);
    expect(JSON.stringify(response.body)).not.toContain('mongodb');
  } finally {
    await unavailable.close();
  }
});
it('development startup rejects a standalone database without modifying it', async () => {
  const standalone = await MongoMemoryServer.create({
    binary: { version: '8.0.17' },
  });
  const uri = standalone.getUri('vcard_dev_check_disposable');
  const probe = createMongoDatabase(uri);
  try {
    await probe.connection.asPromise();
    await expect(checkDevelopmentDatabase(uri)).rejects.toThrow('replica set');
    expect(await probe.connection.db!.listCollections().toArray()).toEqual([]);
  } finally {
    await probe.close();
    await standalone.stop();
  }
});
it('development startup fails promptly when Mongo is unavailable', async () => {
  await expect(
    checkDevelopmentDatabase('mongodb://127.0.0.1:1/vcard_disposable_test'),
  ).rejects.toThrow();
});
it('development startup accepts a writable replica set without bootstrapping an owner', async () => {
  const replica = await MongoMemoryReplSet.create({
    binary: { version: '8.0.17' },
    replSet: { count: 1 },
  });
  try {
    const uri = replica.getUri('vcard_dev_check_disposable');
    await expect(checkDevelopmentDatabase(uri)).resolves.toBeUndefined();
    const probe = createMongoDatabase(uri);
    try {
      await probe.connection.asPromise();
      expect(await probe.connection.db!.listCollections().toArray()).toEqual(
        [],
      );
    } finally {
      await probe.close();
    }
  } finally {
    await replica.stop();
  }
});
