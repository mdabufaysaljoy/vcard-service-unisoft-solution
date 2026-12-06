import { z } from 'zod';

export const healthSchema = z
  .object({ status: z.literal('ok'), requestId: z.uuid() })
  .strict();
export const readySchema = z
  .object({ status: z.literal('ready'), requestId: z.uuid() })
  .strict();
export const apiErrorSchema = z
  .object({
    error: z
      .object({
        code: z.string(),
        message: z.string(),
        fieldErrors: z.record(z.string(), z.array(z.string())).optional(),
      })
      .strict(),
    requestId: z.uuid(),
  })
  .strict();
export type ApiError = z.infer<typeof apiErrorSchema>;

const origin = z.url().refine((value) => {
  const url = new URL(value);
  return (
    ['http:', 'https:'].includes(url.protocol) &&
    !url.username &&
    !url.password &&
    url.pathname === '/' &&
    !url.search &&
    !url.hash
  );
}, 'Expected an HTTP(S) origin without credentials, path, query or fragment');
const environmentFieldsSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  API_HOST: z.string().default('127.0.0.1'),
  SESSION_TTL: z.coerce.number().int().min(300).max(604800).default(86400),
  SESSION_IDLE_TTL: z.coerce.number().int().min(60).max(86400).default(1800),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  MONGODB_URI: z.string().regex(/^mongodb(?:\+srv)?:\/\/\S+$/),
  PUBLIC_BASE_URL: origin,
  INTERNAL_API_URL: origin,
  APP_NAME: z.string().trim().min(1).max(80).default('Digital cards'),
  DEFAULT_TIMEZONE: z
    .string()
    .default('Asia/Dhaka')
    .refine((value) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: value });
        return true;
      } catch {
        return false;
      }
    }),
  DOMAIN_ROUTING_ADDRESSES: z.string().default(''),
  MEDIA_TRASH_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  TRACKING_GTM_ALLOWED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  ANALYTICS_RAW_DAYS: z.coerce.number().int().min(1).max(365).default(90),
  ANALYTICS_AGGREGATE_DAYS: z.coerce
    .number()
    .int()
    .min(1)
    .max(730)
    .default(365),
  QR_REQUESTS_PER_MINUTE: z.coerce.number().int().min(5).max(120).default(60),
  QR_EXPORTS_PER_MINUTE: z.coerce.number().int().min(1).max(30).default(10),
  STORAGE_DRIVER: z.literal('local').default('local'),
  UPLOAD_DIR: z.string().min(1).default('../../var/uploads'),
  MEDIA_MAX_BYTES: z.coerce
    .number()
    .int()
    .min(1024)
    .max(15728640)
    .default(15728640),
  MEDIA_MAX_PIXELS: z.coerce
    .number()
    .int()
    .min(1000)
    .max(40000000)
    .default(24000000),
  MEDIA_GALLERY_LIMIT: z.coerce.number().int().min(1).max(20).default(20),
  MEDIA_STORAGE_LIMIT: z.coerce
    .number()
    .int()
    .min(1048576)
    .max(1099511627776)
    .default(1073741824),
  LOG_LEVEL: z
    .enum(['silent', 'error', 'warn', 'info', 'debug'])
    .default('info'),
});
function checkEnvironment(
  value: {
    SESSION_IDLE_TTL: number;
    SESSION_TTL: number;
    NODE_ENV: string;
    PUBLIC_BASE_URL: string;
  },
  ctx: z.RefinementCtx,
) {
  if (value.SESSION_IDLE_TTL > value.SESSION_TTL)
    ctx.addIssue({
      code: 'custom',
      path: ['SESSION_IDLE_TTL'],
      message: 'Idle expiry must not exceed absolute expiry',
    });
  if (
    value.NODE_ENV === 'production' &&
    !value.PUBLIC_BASE_URL.startsWith('https://')
  )
    ctx.addIssue({
      code: 'custom',
      path: ['PUBLIC_BASE_URL'],
      message: 'Production requires HTTPS',
    });
}
export const environmentSchema =
  environmentFieldsSchema.superRefine(checkEnvironment);
/** The web process never connects to Mongo and must not need its credential. */
export const webEnvironmentSchema = environmentFieldsSchema
  .omit({ MONGODB_URI: true })
  .superRefine(checkEnvironment);
export type WebEnvironment = z.infer<typeof webEnvironmentSchema>;
export function parseWebEnvironment(
  input: Record<string, string | undefined>,
): WebEnvironment {
  const result = webEnvironmentSchema.safeParse(input);
  if (!result.success)
    throw new Error(
      `Invalid environment fields: ${[...new Set(result.error.issues.map((i) => i.path.join('.')))].join(', ')}`,
    );
  return result.data;
}
export type Environment = z.infer<typeof environmentSchema>;
export function parseEnvironment(
  input: Record<string, string | undefined>,
): Environment {
  const result = environmentSchema.safeParse(input);
  if (!result.success)
    throw new Error(
      `Invalid environment fields: ${[...new Set(result.error.issues.map((issue) => issue.path.join('.')))].join(', ')}`,
    );
  return result.data;
}

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email());
export const passwordSchema = z
  .string()
  .min(12)
  .max(128)
  .refine(
    (value) => new TextEncoder().encode(value).length <= 512,
    'Password is too long',
  );
export const loginSchema = z
  .object({ email: emailSchema, password: z.string().min(1).max(128) })
  .strict();
export const registrationSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    displayName: z.string().trim().min(1).max(100),
    workspaceName: z.string().trim().min(1).max(100),
  })
  .strict();
export const accountUpdateSchema = z
  .object({
    email: emailSchema,
    displayName: z.string().trim().min(1).max(100),
    currentPassword: z.string().min(1).max(128),
  })
  .strict();
export const passwordUpdateSchema = z
  .object({
    currentPassword: z.string().min(1).max(128),
    newPassword: passwordSchema,
  })
  .strict();
export const timezoneSchema = z
  .string()
  .min(1)
  .max(80)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, 'Use a valid IANA timezone');
export const workspaceUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    appName: z.string().trim().min(1).max(80),
    locale: z
      .string()
      .min(2)
      .max(35)
      .refine((value) => {
        try {
          new Intl.Locale(value);
          return true;
        } catch {
          return false;
        }
      }, 'Use a valid locale'),
    timezone: timezoneSchema,
  })
  .strict();
export const ownerSchema = z
  .object({
    account: z.object({ email: emailSchema, displayName: z.string() }).strict(),
    workspace: workspaceUpdateSchema.extend({ id: z.uuid() }).strict(),
    baseUrl: z.url(),
  })
  .strict();
export type Owner = z.infer<typeof ownerSchema>;
export const csrfResponseSchema = z
  .object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) })
  .strict();
export const auditActions = [
  'auth.register',
  'account.recovery',
  'system.restore',
  'folder.create',
  'folder.update',
  'folder.delete',
  'preset.create',
  'preset.update',
  'preset.duplicate',
  'preset.apply',
  'preset.delete',
  'media.rename',
  'media.trash',
  'media.restore',
  'media.purge',
  'bulk.move',
  'bulk.archive',
  'bulk.export',
  'import.create',
  'domain.create',
  'domain.verify',
  'domain.activate',
  'domain.suspend',
  'domain.detach',
  'analytics.reset',
  'access.policy.update',
  'access.scans.reset',
  'access.status.change',
  'owner.bootstrap',
  'owner.recovery',
  'auth.login.success',
  'auth.login.failure',
  'auth.logout',
  'auth.password.change',
  'auth.sessions.revoke',
  'account.update',
  'workspace.update',
] as const;
export const auditResponseSchema = z
  .object({
    items: z.array(
      z
        .object({
          id: z.string(),
          resourceId: z.uuid().optional(),
          action: z.enum(auditActions),
          occurredAt: z.iso.datetime(),
        })
        .strict(),
    ),
    page: z.number().int(),
    pageSize: z.number().int(),
    total: z.number().int(),
    nextCursor: z.string().nullable().optional(),
  })
  .strict();
export const sessionsResponseSchema = z
  .object({
    items: z.array(
      z
        .object({
          id: z.uuid(),
          current: z.boolean(),
          createdAt: z.iso.datetime(),
          lastSeenAt: z.iso.datetime(),
          expiresAt: z.iso.datetime(),
        })
        .strict(),
    ),
  })
  .strict();
export const paginationSchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
export function safeReturnPath(value: unknown): string {
  if (typeof value !== 'string') return '/dashboard';
  if (
    [
      '/dashboard',
      '/dashboard/settings',
      '/dashboard/security',
      '/dashboard/analytics',
      '/dashboard/cards',
      '/dashboard/cards/new',
      '/dashboard/folders',
      '/dashboard/templates',
      '/dashboard/media',
      '/dashboard/import',
      '/dashboard/domains',
    ].includes(value)
  )
    return value;
  const match =
    /^\/dashboard\/cards\/([^/]+)\/(edit|preview|qr|analytics|access)$/.exec(
      value,
    );
  return match && z.uuid().safeParse(match[1]).success ? value : '/dashboard';
}

export * from './cards.js';

export * from './professional.js';

export * from './qr.js';

export * from './analytics.js';

export * from './access.js';

export * from './management.js';

export * from './backup.js';
