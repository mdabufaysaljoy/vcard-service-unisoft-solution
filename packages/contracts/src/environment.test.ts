import { describe, expect, it } from 'vitest';
import { parseEnvironment } from './index.js';
const valid = {
  MONGODB_URI: 'mongodb://127.0.0.1:27018/test',
  PUBLIC_BASE_URL: 'http://localhost:3000',
  INTERNAL_API_URL: 'http://127.0.0.1:4000',
};
describe('startup configuration', () => {
  it('uses safe development defaults', () => {
    expect(parseEnvironment(valid).DEFAULT_TIMEZONE).toBe('Asia/Dhaka');
  });
  it.each([
    { API_PORT: '0' },
    { MONGODB_URI: 'https://invalid' },
    { DEFAULT_TIMEZONE: 'invalid' },
    { PUBLIC_BASE_URL: 'http://name:secret@localhost/' },
    { INTERNAL_API_URL: 'http://localhost/path' },
    { NODE_ENV: 'production' },
  ])('rejects invalid configuration %j without exposing values', (override) => {
    expect(() => parseEnvironment({ ...valid, ...override })).toThrow(
      'Invalid environment fields:',
    );
  });
  it('does not leak credentials in errors', () => {
    expect(() =>
      parseEnvironment({ ...valid, MONGODB_URI: 'secret-value' }),
    ).toThrow(/^Invalid environment fields: MONGODB_URI$/);
  });
  it('requires explicit connection configuration', () => {
    expect(() => parseEnvironment({})).toThrow();
  });
});
