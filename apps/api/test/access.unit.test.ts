import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import {
  defaultPolicy,
  policyState,
  type Grant,
} from '../src/access/schema.js';
import {
  emptyTracking,
  policyInputSchema,
  trackingSchema,
} from '@vcard/contracts';
const now = new Date('2026-12-02T06:00:00Z');
const grant: Grant = {
  _id: 'hash',
  cardId: randomUUID(),
  workspaceId: randomUUID(),
  version: 1,
  accepted: true,
  unlocked: true,
  source: 'qr',
  activationId: randomUUID(),
  consent: 'unknown',
  expiresAt: new Date(now.getTime() + 1800000),
};
describe('access priority and contracts', () => {
  it('uses inclusive UTC start and exclusive end before quota and password', () => {
    const p = {
      ...defaultPolicy('Asia/Dhaka'),
      startsAt: '2026-12-02T06:00:00Z',
      endsAt: '2026-12-02T07:00:00Z',
      scanLimit: 1,
      scanCount: 1,
      passwordHash: 'hash',
    };
    expect(policyState(p, null, new Date(now.getTime() - 1))).toBe('pending');
    expect(policyState(p, null, now)).toBe('exhausted');
    expect(policyState(p, grant, now)).toBe('available');
    expect(policyState(p, grant, new Date(p.endsAt))).toBe('expired');
  });
  it('requires password before accepting a visit and retains final-visitor grant', () => {
    const p = { ...defaultPolicy(), passwordHash: 'hash', scanLimit: 1 };
    expect(policyState(p, null, now)).toBe('locked');
    expect(policyState(p, { ...grant, accepted: false }, now)).toBe(
      'activation_required',
    );
    expect(policyState({ ...p, scanCount: 1 }, grant, now)).toBe('available');
  });
  it('defaults all integrations off and rejects arbitrary scripts/IDs/trust omissions', () => {
    expect(
      Object.values(emptyTracking()).some(
        (v) => typeof v === 'object' && v.enabled,
      ),
    ).toBe(false);
    for (const id of ['<script>', 'https://evil.test', 'G-ABC?x=1'])
      expect(
        trackingSchema.safeParse({
          ...emptyTracking(),
          ga4: { enabled: true, id },
        }).success,
      ).toBe(false);
    expect(
      trackingSchema.safeParse({
        ...emptyTracking(),
        gtm: { enabled: true, id: 'GTM-TEST123', trusted: false },
      }).success,
    ).toBe(false);
    expect(
      trackingSchema.safeParse({ ...emptyTracking(), script: 'alert(1)' })
        .success,
    ).toBe(false);
  });
  it('requires valid zones, bounded quotas and explicit strong password replacement', () => {
    const input = {
      expectedRevision: 1,
      enabled: true,
      timezone: 'Asia/Dhaka',
      startsLocal: null,
      endsLocal: null,
      scanLimit: null,
      confirmLimitChange: false,
      passwordAction: 'keep',
      tracking: emptyTracking(),
    };
    expect(policyInputSchema.safeParse(input).success).toBe(true);
    for (const change of [
      { timezone: 'bad/zone' },
      { scanLimit: 0 },
      { passwordAction: 'set', password: 'short' },
      { passwordAction: 'set' },
      { password: 'unexpected secret' },
    ])
      expect(policyInputSchema.safeParse({ ...input, ...change }).success).toBe(
        false,
      );
  });
});
