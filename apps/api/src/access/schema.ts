import { z } from 'zod';
import {
  emptyTracking,
  trackingSchema,
  type AccessState,
} from '@vcard/contracts';
export const storedPolicySchema = z
  .object({
    version: z.number().int().positive(),
    enabled: z.boolean(),
    passwordHash: z.string().nullable(),
    timezone: z.string(),
    startsAt: z.iso.datetime().nullable(),
    endsAt: z.iso.datetime().nullable(),
    scanLimit: z.number().int().positive().nullable(),
    scanCount: z.number().int().nonnegative(),
    tracking: trackingSchema,
  })
  .strict();
export type StoredPolicy = z.infer<typeof storedPolicySchema>;
export function defaultPolicy(timezone = 'UTC'): StoredPolicy {
  return {
    version: 1,
    enabled: true,
    passwordHash: null,
    timezone,
    startsAt: null,
    endsAt: null,
    scanLimit: null,
    scanCount: 0,
    tracking: emptyTracking(),
  };
}
export interface Grant {
  _id: string;
  cardId: string;
  workspaceId: string;
  version: number;
  unlocked: boolean;
  accepted: boolean;
  source: 'qr' | 'direct';
  activationId: string;
  consent: 'unknown' | 'allowed' | 'denied';
  expiresAt: Date;
}
export function policyState(
  p: StoredPolicy,
  grant: Grant | null,
  now: Date,
): AccessState['state'] {
  if (p.startsAt && now.getTime() < Date.parse(p.startsAt)) return 'pending';
  if (p.endsAt && now.getTime() >= Date.parse(p.endsAt)) return 'expired';
  if (p.scanLimit !== null && p.scanCount >= p.scanLimit && !grant?.accepted)
    return 'exhausted';
  if (p.passwordHash && !grant?.unlocked) return 'locked';
  if (p.scanLimit !== null && !grant?.accepted) return 'activation_required';
  return 'available';
}
