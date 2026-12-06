import { z } from 'zod';
export const analyticsTypes = [
  'landing',
  'download',
  'phone_click',
  'email_click',
  'website_click',
  'directions_click',
  'social_click',
  'custom_click',
] as const;
export const analyticsSourceSchema = z.enum(['qr', 'direct', 'unknown']);
export const analyticsQuerySchema = z
  .object({
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    timezone: z
      .string()
      .max(100)
      .refine((v) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: v });
          return true;
        } catch {
          return false;
        }
      }, 'Use a valid IANA timezone')
      .optional(),
    bucket: z.enum(['day', 'week', 'month']).default('day'),
    cardId: z.uuid().optional(),
    page: z.coerce.number().int().min(1).max(10000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict()
  .refine(
    (v) =>
      !v.from ||
      !v.to ||
      (v.from <= v.to &&
        (Date.parse(v.to) - Date.parse(v.from)) / 86400000 < 366),
    'Choose an ordered range of at most 366 days',
  );
export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;
export const landingInputSchema = z
  .object({
    eventId: z.uuid(),
    path: z
      .string()
      .max(100)
      .regex(/^\/(?:q\/[A-Za-z0-9_-]{22}|v\/[a-z0-9]+(?:-[a-z0-9]+)*)$/),
  })
  .strict();
export const clickInputSchema = z
  .object({
    eventId: z.uuid(),
    visitId: z.uuid(),
    action: z
      .string()
      .max(50)
      .regex(
        /^(?:directions|(?:contact|company|social|action):[0-9a-f-]{36})$/,
      ),
  })
  .strict();
export const resetAnalyticsSchema = z
  .object({
    confirmation: z.literal('RESET ANALYTICS'),
    cardId: z.uuid().optional(),
  })
  .strict();
export const analyticsTotalsSchema = z
  .object({
    pageViews: z.number().int().nonnegative(),
    qrVisits: z.number().int().nonnegative(),
    uniqueVisitors: z.number().int().nonnegative(),
    downloads: z.number().int().nonnegative(),
    clicks: z.number().int().nonnegative(),
  })
  .strict();
export type AnalyticsTotals = z.infer<typeof analyticsTotalsSchema>;
export const zeroAnalytics = (): AnalyticsTotals => ({
  pageViews: 0,
  qrVisits: 0,
  uniqueVisitors: 0,
  downloads: 0,
  clicks: 0,
});
const breakdown = z.array(
  z
    .object({ label: z.string(), count: z.number().int().nonnegative() })
    .strict(),
);
export const analyticsReportSchema = z
  .object({
    range: z
      .object({
        from: z.iso.date(),
        to: z.iso.date(),
        timezone: z.string(),
        bucket: z.enum(['day', 'week', 'month']),
        start: z.iso.datetime(),
        end: z.iso.datetime(),
        previousFrom: z.iso.date(),
        previousTo: z.iso.date(),
      })
      .strict(),
    totals: analyticsTotalsSchema,
    previous: analyticsTotalsSchema,
    series: z
      .array(
        z
          .object({ date: z.iso.date(), ...analyticsTotalsSchema.shape })
          .strict(),
      )
      .max(400),
    sources: breakdown,
    devices: breakdown,
    browsers: breakdown,
    systems: breakdown,
    actions: breakdown,
    retention: z
      .object({ rawDays: z.number(), aggregateDays: z.number() })
      .strict(),
  })
  .strict();
export type AnalyticsReport = z.infer<typeof analyticsReportSchema>;
export const analyticsEventsSchema = z
  .object({
    items: z.array(
      z
        .object({
          id: z.string(),
          cardId: z.uuid(),
          type: z.enum(analyticsTypes),
          occurredAt: z.iso.datetime(),
          source: analyticsSourceSchema,
          device: z.string(),
          browser: z.string(),
          os: z.string(),
          actionId: z.string().nullable(),
          platform: z.string().nullable(),
        })
        .strict(),
    ),
    total: z.number(),
    page: z.number(),
    pageSize: z.number(),
  })
  .strict();
