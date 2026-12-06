import { describe, expect, it } from 'vitest';
import {
  safeReturnPath,
  passwordSchema,
  workspaceUpdateSchema,
  parseEnvironment,
} from './index.js';
describe('authentication contracts', () => {
  it('allows only implemented internal return paths', () => {
    expect(safeReturnPath('/dashboard/settings')).toBe('/dashboard/settings');
    expect(safeReturnPath('/dashboard/cards')).toBe('/dashboard/cards');
    for (const path of [
      'https://evil.example',
      '//evil.example',
      '/\\evil.example',
      '/dashboard%2f%2fevil',
      '/dashboard?next=https://evil.example',
      '\n/dashboard',
      '/dashboard/cards/invalid/edit',
      undefined,
    ])
      expect(safeReturnPath(path)).toBe('/dashboard');
  });
  it('bounds passwords without trimming or changing meaningful characters', () => {
    expect(passwordSchema.parse('  unicode password বাংলা  ')).toBe(
      '  unicode password বাংলা  ',
    );
    expect(passwordSchema.safeParse('short').success).toBe(false);
    expect(passwordSchema.safeParse('x'.repeat(129)).success).toBe(false);
  });
  it('rejects ownership injection and invalid locale/timezone configuration', () => {
    const valid = {
      name: 'Workspace',
      appName: 'Cards',
      locale: 'bn',
      timezone: 'Asia/Dhaka',
    };
    expect(workspaceUpdateSchema.safeParse(valid).success).toBe(true);
    expect(
      workspaceUpdateSchema.safeParse({
        ...valid,
        ownerUserId: 'another owner',
      }).success,
    ).toBe(false);
    expect(
      workspaceUpdateSchema.safeParse({
        ...valid,
        locale: 'not a language tag',
      }).success,
    ).toBe(false);
    expect(
      workspaceUpdateSchema.safeParse({ ...valid, timezone: 'not a zone' })
        .success,
    ).toBe(false);
  });
  it('requires idle expiry to fit within absolute expiry', () => {
    expect(() =>
      parseEnvironment({
        MONGODB_URI: 'mongodb://localhost/test',
        PUBLIC_BASE_URL: 'http://localhost',
        INTERNAL_API_URL: 'http://localhost:4000',
        SESSION_TTL: '300',
        SESSION_IDLE_TTL: '600',
      }),
    ).toThrow('SESSION_IDLE_TTL');
  });
});
