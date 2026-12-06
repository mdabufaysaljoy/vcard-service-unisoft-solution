import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import {
  analyticsQuerySchema,
  landingInputSchema,
  clickInputSchema,
  emptyDraft,
  projectPublicContent,
  safeReturnPath,
  parseEnvironment,
} from '@vcard/contracts';
import { analyticsRange, buckets, csvCell } from '../src/analytics/time.js';
import { coarseAgent, mappedAction } from '../src/analytics/service.js';
const now = new Date('2026-12-02T00:00:00Z');
describe('native analytics contracts and pure rules', () => {
  it('bounds and strictly validates reports, dates, timezone, events and action mappings', () => {
    expect(
      analyticsQuerySchema.safeParse({ from: '2026-12-03', to: '2026-12-02' })
        .success,
    ).toBe(false);
    expect(
      analyticsQuerySchema.safeParse({ timezone: 'Mars/Olympus' }).success,
    ).toBe(false);
    expect(analyticsQuerySchema.safeParse({ from: '2026-02-30' }).success).toBe(
      false,
    );
    expect(
      analyticsQuerySchema.safeParse({ from: '2024-01-01', to: '2026-01-01' })
        .success,
    ).toBe(false);
    expect(analyticsQuerySchema.safeParse({ pageSize: 101 }).success).toBe(
      false,
    );
    expect(
      landingInputSchema.safeParse({
        eventId: randomUUID(),
        path: '/q/abcdefghijklmnopqrstuv',
        count: 1000,
      }).success,
    ).toBe(false);
    expect(
      clickInputSchema.safeParse({
        eventId: randomUUID(),
        visitId: randomUUID(),
        action: 'landing',
        type: 'landing',
      }).success,
    ).toBe(false);
    expect(
      landingInputSchema.safeParse({
        eventId: randomUUID(),
        path: '/q/abcdefghijklmnopqrstuv?secret=x',
      }).success,
    ).toBe(false);
  });
  it('converts local date boundaries across DST and quarter-hour offsets without using host timezone', () => {
    const q = analyticsQuerySchema.parse({
      from: '2026-03-08',
      to: '2026-03-08',
      timezone: 'America/New_York',
    });
    const r = analyticsRange(q, 'UTC', now);
    expect(r.start.toISOString()).toBe('2026-03-08T05:00:00.000Z');
    expect(r.end.toISOString()).toBe('2026-03-09T04:00:00.000Z');
    const k = analyticsRange(
      analyticsQuerySchema.parse({
        from: '2026-12-01',
        to: '2026-12-01',
        timezone: 'Asia/Kathmandu',
      }),
      'UTC',
      now,
    );
    expect(k.start.toISOString()).toBe('2026-11-30T18:15:00.000Z');
    const b = analyticsRange(
      analyticsQuerySchema.parse({ from: '2026-12-01', to: '2026-12-02' }),
      'Asia/Dhaka',
      now,
    );
    expect(b.previousFrom).toBe('2026-11-29');
    expect(b.previousTo).toBe('2026-11-30');
  });
  it('fills daily/weekly/monthly zero buckets on calendar boundaries', () => {
    expect(buckets('2026-12-01', '2026-12-03', 'day')).toEqual([
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
    ]);
    expect(buckets('2026-12-01', '2026-12-09', 'week')).toEqual([
      '2026-11-30',
      '2026-12-07',
    ]);
    expect(buckets('2026-11-22', '2027-01-03', 'month')).toEqual([
      '2026-11-01',
      '2026-12-01',
      '2027-01-01',
    ]);
  });
  it('escapes formulas including whitespace, quotes, commas and line breaks in downloadable CSV', () => {
    for (const value of [
      '=HYPERLINK("x")',
      ' +SUM(1)',
      '-1+2',
      '@x',
      '\t=cmd',
      '\r\n=cmd',
    ])
      expect(csvCell(value)).toMatch(/^"'/);
    expect(csvCell('a,"b"\nc')).toBe('"a,""b""\nc"');
    expect(csvCell(42)).toBe('"42"');
  });
  it('persists only coarse UA categories and maps only allowed current public actions', () => {
    expect(
      coarseAgent('Mozilla/5.0 (iPhone) Version/17.0 Mobile Safari/605.1'),
    ).toEqual({ device: 'Mobile', browser: 'Safari', os: 'iOS' });
    const d = emptyDraft(),
      id = randomUUID();
    d.contacts = [
      {
        id,
        kind: 'email',
        value: 'hello@example.test',
        label: 'Email',
        visible: true,
      },
    ];
    const c = projectPublicContent(d);
    expect(mappedAction(c, `contact:${id}`)?.type).toBe('email_click');
    expect(mappedAction(c, `contact:${randomUUID()}`)).toBeNull();
    d.sections = d.sections.map((s) => ({ ...s, visible: false }));
    expect(mappedAction(projectPublicContent(d), `contact:${id}`)).toBeNull();
    expect(mappedAction(c, 'directions')).toBeNull();
  });
  it('retains safe analytics return paths and validates retention bounds', () => {
    const id = randomUUID();
    expect(safeReturnPath(`/dashboard/cards/${id}/analytics`)).toBe(
      `/dashboard/cards/${id}/analytics`,
    );
    expect(safeReturnPath('/dashboard/analytics')).toBe('/dashboard/analytics');
    expect(() =>
      parseEnvironment({
        MONGODB_URI: 'mongodb://127.0.0.1/test',
        PUBLIC_BASE_URL: 'http://localhost:3000',
        INTERNAL_API_URL: 'http://localhost:4000',
        ANALYTICS_RAW_DAYS: '0',
      }),
    ).toThrow();
  });
});
