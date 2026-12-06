import { resourceTransaction, resourceAudit } from './transaction.js';
import { Router } from 'express';
import { z } from 'zod';
import { zipSync } from 'fflate';
import {
  resourceName,
  resourcePage,
  capturePresetSchema,
  resourceEditSchema,
  moveCardSchema,
  bulkSchema,
  zipInputSchema,
  mediaQuerySchema,
  importInputSchema,
  domainHostSchema,
  type Environment,
} from '@vcard/contracts';
import type { Connection } from 'mongoose';
import type { CardService } from '../cards/service.js';
import type { createMediaService } from '../media/service.js';
import type { createQrRouter } from '../qr/router.js';
import { authenticatedScope } from '../auth/router.js';
import { Limiter } from '../auth/limiter.js';
import { ApiFault } from '../errors.js';
import { createManagementService } from './service.js';
import { createMediaLibrary } from './media.js';
import { createDomainService } from '../domains/service.js';
import type { DomainProbe } from '../domains/probe.js';
const expected = z.number().int().positive();
export function createManagementModule(
  c: Connection,
  env: Environment,
  cards: CardService,
  media: ReturnType<typeof createMediaService>,
  qr: ReturnType<typeof createQrRouter>,
  probe?: DomainProbe,
  now?: () => Date,
) {
  const service = createManagementService(c, cards, now),
    library = createMediaLibrary(c, env, media, service, now),
    domains = createDomainService(c, env, cards, probe, now),
    router = Router(),
    publicRouter = Router(),
    limiter = new Limiter(() => Date.now());
  let zipActive = false;
  router.use((req, res, next) => {
    if (req.method !== 'GET')
      limiter.take(
        `management:${authenticatedScope(res).workspaceId}`,
        120,
        60000,
      );
    next();
  });
  router.get('/folders', async (req, res) =>
    res.json(
      await service.listFolders(
        authenticatedScope(res),
        resourcePage.parse(req.query),
      ),
    ),
  );
  router.post('/folders', async (req, res) =>
    res
      .status(201)
      .json(
        await service.createFolder(
          authenticatedScope(res),
          z.object({ name: resourceName }).strict().parse(req.body).name,
        ),
      ),
  );
  router.patch('/folders/:id', async (req, res) => {
    const b = resourceEditSchema.parse(req.body);
    res.json(
      await service.editFolder(
        authenticatedScope(res),
        String(req.params.id),
        b.name,
        b.expectedRevision,
      ),
    );
  });
  router.delete('/folders/:id', async (req, res) => {
    const b = z
      .object({
        expectedRevision: expected,
        targetFolderId: z.uuid().nullable(),
        confirmation: z.literal('DELETE FOLDER'),
      })
      .strict()
      .parse(req.body);
    await service.deleteFolder(
      authenticatedScope(res),
      String(req.params.id),
      b.expectedRevision,
      b.targetFolderId,
    );
    res.json({ deleted: true, cardsPreserved: true });
  });
  router.patch('/cards/:id/folder', async (req, res) => {
    const b = moveCardSchema.parse(req.body);
    res.json(
      await service.move(
        authenticatedScope(res),
        String(req.params.id),
        b.expectedRevision,
        b.folderId,
      ),
    );
  });
  router.get('/templates', async (req, res) =>
    res.json(
      await service.listPresets(
        authenticatedScope(res),
        resourcePage
          .extend({ kind: z.enum(['card', 'qr']).optional() })
          .strict()
          .parse(req.query),
      ),
    ),
  );
  router.post('/templates', async (req, res) => {
    const b = capturePresetSchema.parse(req.body);
    res
      .status(201)
      .json(
        await service.capture(
          authenticatedScope(res),
          b.name,
          b.kind,
          b.cardId,
          b.expectedRevision,
        ),
      );
  });
  for (const duplicate of [false, true])
    router[duplicate ? 'post' : 'patch'](
      `/templates/:id${duplicate ? '/duplicate' : ''}`,
      async (req, res) => {
        const b = resourceEditSchema.parse(req.body);
        res.json(
          await service.editPreset(
            authenticatedScope(res),
            String(req.params.id),
            b.name,
            b.expectedRevision,
            duplicate,
          ),
        );
      },
    );
  router.delete('/templates/:id', async (req, res) => {
    const b = z
      .object({
        expectedRevision: expected,
        confirmation: z.literal('DELETE PRESET'),
      })
      .strict()
      .parse(req.body);
    await service.deletePreset(
      authenticatedScope(res),
      String(req.params.id),
      b.expectedRevision,
    );
    res.json({ deleted: true, cardDesignsPreserved: true });
  });
  router.post('/templates/:id/apply', async (req, res) => {
    const b = z
      .object({
        cardId: z.uuid(),
        expectedRevision: expected,
        presetRevision: expected,
      })
      .strict()
      .parse(req.body);
    res.json(
      await service.apply(
        authenticatedScope(res),
        String(req.params.id),
        b.presetRevision,
        b.cardId,
        b.expectedRevision,
      ),
    );
  });
  router.post('/templates/:id/preview', async (req, res) => {
    z.object({}).strict().parse(req.body);
    const scope = authenticatedScope(res),
      p = service.presetDto(await service.preset(scope, String(req.params.id)));
    if (p.kind !== 'qr')
      throw new ApiFault(400, 'QR_PRESET_REQUIRED', 'Choose a QR preset.');
    const preview = await qr.preview(
      scope,
      `${new URL(env.PUBLIC_BASE_URL).origin}/q/AAAAAAAAAAAAAAAAAAAAAA`,
      p.data,
    );
    res.json({
      svg: preview.svg,
      verification: preview.verification,
      warnings: preview.warnings,
      label:
        'Example pattern only; apply to a card to export its actual stable QR.',
    });
  });
  router.get('/assets', async (req, res) =>
    res.json(
      await library.list(
        authenticatedScope(res),
        mediaQuerySchema.parse(req.query),
      ),
    ),
  );
  router.patch('/assets/:assetId', async (req, res) => {
    const b = resourceEditSchema.parse(req.body);
    res.json(
      await library.edit(
        authenticatedScope(res),
        String(req.params.assetId),
        b.expectedRevision,
        'rename',
        b.name,
      ),
    );
  });
  for (const action of ['trash', 'restore', 'purge'] as const)
    router.post(`/assets/:assetId/${action}`, async (req, res) => {
      const b = z
        .object({
          expectedRevision: expected,
          confirmation: z.literal(
            action === 'purge'
              ? 'PERMANENTLY DELETE IMAGE'
              : action === 'trash'
                ? 'TRASH IMAGE'
                : 'RESTORE IMAGE',
          ),
          backupAcknowledged: z.boolean().optional(),
        })
        .strict()
        .parse(req.body);
      if (action === 'purge' && !b.backupAcknowledged)
        throw new ApiFault(
          400,
          'BACKUP_REQUIRED',
          'Acknowledge a backup before permanent cleanup.',
        );
      res.json(
        await library.edit(
          authenticatedScope(res),
          String(req.params.assetId),
          b.expectedRevision,
          action,
        ),
      );
    });
  router.get('/imports/sample', (_req, res) =>
    res
      .type('text/csv')
      .set(
        'Content-Disposition',
        'attachment; filename="card-import-sample.csv"',
      )
      .send(
        'label,displayName,organization,title,email,phone,website,company,folder,preset\r\nExample draft,Example identity,Example organization,Example role,person@example.test,+15550100200,https://example.test,,,minimal\r\n',
      ),
  );
  router.post('/imports/validate', async (req, res) => {
    limiter.take(`import:${authenticatedScope(res).workspaceId}`, 10, 60000);
    res.json(
      await service.previewImport(
        authenticatedScope(res),
        importInputSchema.parse(req.body),
      ),
    );
  });
  router.post('/imports', async (req, res) => {
    const b = z
      .object({ planId: z.uuid(), confirmation: z.literal('CREATE DRAFTS') })
      .strict()
      .parse(req.body);
    res.json(await service.commitImport(authenticatedScope(res), b.planId));
  });
  router.get('/imports/:id', async (req, res) =>
    res.json(
      await service.getImport(authenticatedScope(res), String(req.params.id)),
    ),
  );
  router.post('/cards/bulk', async (req, res) =>
    res.json(
      await service.bulk(
        authenticatedScope(res),
        bulkSchema.parse(req.body),
        () => req.destroyed && res.destroyed,
      ),
    ),
  );
  router.post('/cards/qr-export', async (req, res) => {
    const b = zipInputSchema.parse(req.body),
      scope = authenticatedScope(res);
    limiter.take(`zip:${scope.workspaceId}`, 3, 60000);
    if (zipActive)
      throw new ApiFault(
        429,
        'ZIP_BUSY',
        'Another archive is rendering. Retry shortly.',
      );
    zipActive = true;
    try {
      const files: Record<string, Uint8Array> = Object.create(null) as Record<
          string,
          Uint8Array
        >,
        results: {
          id: string;
          status: string;
          file?: string;
          message?: string;
        }[] = [];
      let bytes = 0;
      for (const item of b.items) {
        if (res.destroyed) break;
        try {
          const r = await qr.exportOne(scope, item.id, {
            expectedRevision: item.expectedRevision,
            source: b.source,
            format: b.format,
            pixels: b.pixels,
            printMm: b.printMm,
          });
          bytes += r.bytes.length;
          if (bytes > 32 * 1024 * 1024)
            throw new ApiFault(
              413,
              'ZIP_SIZE',
              'Archive reached its 32 MiB safety limit.',
            );
          const file = `card-${r.publicId}-qr.${b.format}`;
          files[file] = r.bytes;
          await resourceTransaction(c, scope, (s) =>
            resourceAudit(c, scope, 'bulk.export', item.id, s),
          );
          results.push({ id: item.id, status: 'success', file });
        } catch (e) {
          results.push({
            id: item.id,
            status: 'error',
            message:
              e instanceof ApiFault ? e.message : 'QR export unavailable.',
          });
        }
      }
      if (res.destroyed) return;
      files['results.json'] = Buffer.from(
        JSON.stringify({ items: results }, null, 2),
      );
      res
        .type('application/zip')
        .set({
          'Content-Disposition': 'attachment; filename="card-qr-export.zip"',
          'X-Export-Items': String(results.length),
        })
        .send(Buffer.from(zipSync(files, { level: 0 })));
    } finally {
      zipActive = false;
    }
  });
  router.get('/domains', async (req, res) =>
    res.json(
      await domains.list(
        authenticatedScope(res),
        resourcePage.parse(req.query),
      ),
    ),
  );
  router.post('/domains', async (req, res) =>
    res
      .status(201)
      .json(
        await domains.create(
          authenticatedScope(res),
          z.object({ host: domainHostSchema }).strict().parse(req.body).host,
        ),
      ),
  );
  for (const action of ['verify', 'activate', 'suspend', 'detach'] as const)
    router.post(`/domains/:id/${action}`, async (req, res) => {
      limiter.take(`domain:${authenticatedScope(res).workspaceId}`, 10, 60000);
      const b = z
        .object({
          expectedRevision: expected,
          confirmation: z.literal(
            action === 'detach'
              ? 'DETACH DOMAIN'
              : action === 'suspend'
                ? 'SUSPEND DOMAIN'
                : action === 'activate'
                  ? 'ACTIVATE DOMAIN'
                  : 'VERIFY DOMAIN',
          ),
        })
        .strict()
        .parse(req.body);
      res.json(
        await domains.change(
          authenticatedScope(res),
          String(req.params.id),
          b.expectedRevision,
          action,
        ),
      );
    });
  publicRouter.get('/domain-route', async (req, res) => {
    const b = z
      .object({ host: domainHostSchema, path: z.string().max(150) })
      .strict()
      .parse(req.query);
    res.json(await domains.route(b.host, b.path));
  });
  return { router, publicRouter, service, library, domains };
}
