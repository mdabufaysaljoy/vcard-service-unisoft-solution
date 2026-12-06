import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { pino } from 'pino';
import { apiErrorSchema, healthSchema } from '@vcard/contracts';
import { createApp } from '../src/app.js';
const app = createApp(
  { isReady: async () => false, close: async () => {} },
  pino({ level: 'silent' }),
);
describe('HTTP boundaries', () => {
  it('is alive even when the database is unavailable', async () => {
    const response = await request(app)
      .get('/api/v1/health')
      .set('X-Request-ID', 'untrusted');
    expect(response.status).toBe(200);
    expect(healthSchema.safeParse(response.body).success).toBe(true);
    expect(response.headers['x-request-id']).toBe(response.body.requestId);
    expect(response.headers['cache-control']).toBe('no-store');
  });
  it('returns safe unavailable and missing errors', async () => {
    for (const [path, status] of [
      ['/api/v1/ready', 503],
      ['/api/v1/auth/login', 404],
    ] as const) {
      const response = await request(app).get(path);
      expect(response.status).toBe(status);
      expect(apiErrorSchema.safeParse(response.body).success).toBe(true);
    }
  });
  it('rejects malformed and oversized JSON centrally', async () => {
    for (const [body, status] of [
      ['{', 400],
      [JSON.stringify({ text: 'x'.repeat(17000) }), 413],
    ] as const) {
      const response = await request(app)
        .post('/missing')
        .set('Content-Type', 'application/json')
        .send(body);
      expect(response.status).toBe(status);
      expect(apiErrorSchema.safeParse(response.body).success).toBe(true);
      expect(JSON.stringify(response.body)).not.toContain('stack');
    }
  });
});
