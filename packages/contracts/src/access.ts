import { z } from 'zod';
const zone = z
  .string()
  .max(80)
  .refine((v) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: v });
      return true;
    } catch {
      return false;
    }
  }, 'Use an IANA timezone');
export const trackingSchema = z
  .object({
    ga4: z
      .object({
        enabled: z.boolean(),
        id: z.string().regex(/^(?:G-[A-Z0-9]{4,20})?$/),
      })
      .strict(),
    meta: z
      .object({
        enabled: z.boolean(),
        id: z.string().regex(/^(?:[0-9]{5,25})?$/),
      })
      .strict(),
    gtm: z
      .object({
        enabled: z.boolean(),
        id: z.string().regex(/^(?:GTM-[A-Z0-9]{4,20})?$/),
        trusted: z.boolean(),
      })
      .strict(),
    trackClicks: z.boolean(),
  })
  .strict()
  .superRefine((v, ctx) => {
    for (const k of ['ga4', 'meta', 'gtm'] as const)
      if (v[k].enabled && !v[k].id)
        ctx.addIssue({
          code: 'custom',
          path: [k, 'id'],
          message: 'Enabled integration needs an ID',
        });
    if (v.gtm.enabled && !v.gtm.trusted)
      ctx.addIssue({
        code: 'custom',
        path: ['gtm', 'trusted'],
        message: 'Confirm a trusted container',
      });
  });
export type Tracking = z.infer<typeof trackingSchema>;
export function emptyTracking(): Tracking {
  return {
    ga4: { enabled: false, id: '' },
    meta: { enabled: false, id: '' },
    gtm: { enabled: false, id: '', trusted: false },
    trackClicks: false,
  };
}
const local = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
  .nullable();
export const policyInputSchema = z
  .object({
    expectedRevision: z.number().int().positive(),
    enabled: z.boolean(),
    timezone: zone,
    startsLocal: local,
    endsLocal: local,
    scanLimit: z.number().int().min(1).max(1000000000).nullable(),
    confirmLimitChange: z.boolean(),
    passwordAction: z.enum(['keep', 'set', 'remove']),
    password: z
      .string()
      .min(12)
      .max(128)
      .refine((v) => new TextEncoder().encode(v).length <= 512)
      .optional(),
    tracking: trackingSchema,
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.passwordAction === 'set' && !v.password)
      ctx.addIssue({
        code: 'custom',
        path: ['password'],
        message: 'Enter a new password',
      });
    if (v.passwordAction !== 'set' && v.password !== undefined)
      ctx.addIssue({
        code: 'custom',
        path: ['password'],
        message: 'Password is only accepted when replacing it',
      });
  });
export const policySchema = z
  .object({
    id: z.uuid(),
    revision: z.number().int(),
    enabled: z.boolean(),
    hasPassword: z.boolean(),
    timezone: zone,
    startsAt: z.iso.datetime().nullable(),
    endsAt: z.iso.datetime().nullable(),
    startsLocal: local,
    endsLocal: local,
    scanLimit: z.number().int().nullable(),
    scanCount: z.number().int(),
    tracking: trackingSchema,
    gtmAllowed: z.boolean(),
  })
  .strict();
export type Policy = z.infer<typeof policySchema>;
export const accessStateSchema = z
  .object({
    publicId: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
    state: z.enum([
      'available',
      'pending',
      'expired',
      'exhausted',
      'locked',
      'activation_required',
    ]),
  })
  .strict();
export type AccessState = z.infer<typeof accessStateSchema>;

export const trackingStateSchema = z
  .object({
    config: trackingSchema,
    consent: z.enum(['unknown', 'allowed', 'denied']),
  })
  .strict();
export type TrackingState = z.infer<typeof trackingStateSchema>;
