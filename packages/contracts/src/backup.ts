import { z } from 'zod';
export const backupMediaName = /^[a-f0-9]{48}(?:-thumb)?\.webp$/;
export const backupDatabaseName = z.string().regex(/^[A-Za-z0-9_-]{1,63}$/);
const checksum = z.string().regex(/^[a-f0-9]{64}$/);
export const backupManifestSchema = z
  .object({
    version: z.literal(1),
    createdAt: z.iso.datetime(),
    primaryOrigin: z.url().refine((v) => {
      const u = new URL(v);
      return (
        ['http:', 'https:'].includes(u.protocol) &&
        !u.username &&
        !u.password &&
        u.pathname === '/' &&
        !u.search &&
        !u.hash
      );
    }),
    databaseSha256: checksum,
    databaseName: backupDatabaseName.optional(),
    media: z
      .array(
        z
          .object({
            name: z.string().regex(backupMediaName),
            bytes: z.number().int().min(0).max(67108864),
            sha256: checksum,
          })
          .strict(),
      )
      .max(100000),
    configuration: z.string().max(3000),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (new Set(v.media.map((x) => x.name)).size !== v.media.length)
      ctx.addIssue({
        code: 'custom',
        path: ['media'],
        message: 'Duplicate media inventory entry.',
      });
  });
export type BackupManifest = z.infer<typeof backupManifestSchema>;
