import { createManagementModule } from '../management/router.js';
import { migrateManagement } from '../management/models.js';
import { migrateDomains } from '../domains/service.js';
import type { DomainProbe } from '../domains/probe.js';
import { accessRouters, accessToken } from '../access/router.js';
import { createAnalyticsService } from '../analytics/service.js';
import { createAnalyticsRouters } from '../analytics/router.js';
import sharp from 'sharp';
import { vcard3 } from '../contact/vcard.js';
import express, { Router } from 'express';
import type { Connection } from 'mongoose';
import { z } from 'zod';
import {
  cardQuerySchema,
  changeSlugSchema,
  createCardSchema,
  revisionSchema,
  saveDraftSchema,
  projectPublicContent,
  type Environment,
} from '@vcard/contracts';
import { authenticatedScope } from '../auth/router.js';
import { Limiter } from '../auth/limiter.js';
import { ApiFault } from '../errors.js';
import { migrateCards, migrateQr } from './models.js';
import { createMediaService } from '../media/service.js';
import { migrateMedia } from '../media/models.js';
import { createQrRouter } from '../qr/router.js';
import { createCardService } from './service.js';
export function createCardsModule(
  connection: Connection,
  env: Environment,
  options: { domainProbe?: DomainProbe; now?: () => Date } = {},
) {
  const media = createMediaService(connection, env);
  const service = createCardService(
    connection,
    env.PUBLIC_BASE_URL,
    undefined,
    env.MEDIA_GALLERY_LIMIT,
    env.DEFAULT_TIMEZONE,
    env.TRACKING_GTM_ALLOWED,
  );
  const qr = createQrRouter(service, media, env);
  const management = createManagementModule(
    connection,
    env,
    service,
    media,
    qr,
    options.domainProbe,
    options.now,
  );
  const accessRoutes = accessRouters(service.access, env);
  const analytics = createAnalyticsService(connection, env, service);
  const analyticsRoutes = createAnalyticsRouters(analytics, env);
  let initialized = false;
  void connection
    .asPromise()
    .then(async () => {
      await migrateCards(connection, service.models);
      await migrateMedia(connection);
      await migrateQr(connection);
      await service.access.migrate();
      await migrateManagement(connection);
      await migrateDomains(connection);
      await media.storage.ready();
      const hello = (await connection.db?.admin().command({ hello: 1 })) as
        { setName?: unknown; isWritablePrimary?: unknown } | undefined;
      initialized =
        typeof hello?.setName === 'string' && hello.isWritablePrimary === true;
    })
    .catch(() => undefined);
  const isReady = async () => {
    if (!initialized || connection.readyState !== 1 || !connection.db)
      return false;
    try {
      await media.storage.ready();
      const hello = (await connection.db
        .admin()
        .command({ hello: 1 }, { timeoutMS: 1500 })) as {
        setName?: unknown;
        isWritablePrimary?: unknown;
      };
      return (
        typeof hello.setName === 'string' && hello.isWritablePrimary === true
      );
    } catch {
      return false;
    }
  };
  const privateRouter = Router();
  const publicRouter = Router();
  const limiter = new Limiter(() => Date.now());
  async function ready() {
    if (!(await isReady()))
      throw new ApiFault(
        503,
        'DEPENDENCY_UNAVAILABLE',
        'Cards require an available MongoDB replica set.',
      );
  }
  privateRouter.use('/cards', async (_req, _res, next) => {
    await ready();
    next();
  });
  privateRouter.param('id', (_req, _res, next, value: string) => {
    if (!z.uuid().safeParse(value).success)
      next(new ApiFault(404, 'NOT_FOUND', 'Resource not found.'));
    else next();
  });
  let inFlightUploads = 0;
  privateRouter.post(
    '/assets',
    (req, res, next) => {
      limiter.take(`upload:${authenticatedScope(res).workspaceId}`, 30, 60000);
      if (inFlightUploads >= 2)
        throw new ApiFault(
          429,
          'UPLOAD_BUSY',
          'Image upload is busy. Retry shortly.',
        );
      inFlightUploads++;
      let released = false;
      const release = () => {
        if (!released) {
          released = true;
          inFlightUploads--;
        }
      };
      res.once('finish', release);
      res.once('close', release);
      next();
    },
    express.raw({ type: () => true, limit: env.MEDIA_MAX_BYTES }),
    async (req, res) => {
      await ready();
      if (!Buffer.isBuffer(req.body))
        throw new ApiFault(
          400,
          'INVALID_IMAGE',
          'Send image bytes with the correct image Content-Type.',
        );
      res
        .status(201)
        .json(
          await media.upload(
            authenticatedScope(res),
            req.body,
            req.get('Content-Type') ?? '',
            req.query.purpose,
          ),
        );
    },
  );
  privateRouter.get('/assets/:assetId', async (req, res) => {
    await ready();
    res
      .type('image/webp')
      .set('Content-Disposition', 'inline')
      .send(
        await media.read(
          authenticatedScope(res),
          String(req.params.assetId),
          req.query.variant,
        ),
      );
  });
  privateRouter.use(qr.router);
  privateRouter.use(
    ['/folders', '/templates', '/imports', '/domains', '/assets'],
    async (_req, _res, next) => {
      await ready();
      next();
    },
  );
  privateRouter.use(management.router);
  privateRouter.use(analyticsRoutes.privateRouter);
  privateRouter.use(accessRoutes.privateRouter);
  privateRouter.get('/cards', async (req, res) => {
    const scope = authenticatedScope(res);
    const list = await service.list(scope, cardQuerySchema.parse(req.query));
    try {
      const metrics = await analytics.metrics(
        scope,
        list.items.map((v) => v.id),
      );
      res.json({
        ...list,
        items: list.items.map((item) => ({
          ...item,
          metrics: metrics.get(item.id) ?? {
            pageViews: 0,
            qrVisits: 0,
            downloads: 0,
          },
        })),
      });
    } catch {
      res.json({
        ...list,
        items: list.items.map((item) => ({ ...item, metrics: null })),
      });
    }
  });
  privateRouter.post('/cards', async (req, res) => {
    const input = createCardSchema.parse(req.body);
    res
      .status(201)
      .json(
        await service.create(
          authenticatedScope(res),
          input.label,
          input.entityType,
        ),
      );
  });
  privateRouter.get('/cards/:id', async (req, res) =>
    res.json(await service.get(authenticatedScope(res), String(req.params.id))),
  );
  privateRouter.get('/cards/:id/preview', async (req, res) => {
    const card = await service.get(
      authenticatedScope(res),
      String(req.params.id),
    );
    res.json({
      publicId: card.publicId,
      content: projectPublicContent(card.draft),
    });
  });
  privateRouter.patch('/cards/:id/draft', async (req, res) => {
    const input = saveDraftSchema.parse(req.body);
    res.json(
      await service.save(
        authenticatedScope(res),
        String(req.params.id),
        input.expectedRevision,
        input.label,
        input.draft,
      ),
    );
  });
  privateRouter.patch('/cards/:id/slug', async (req, res) => {
    const input = changeSlugSchema.parse(req.body);
    res.json(
      await service.setSlug(
        authenticatedScope(res),
        String(req.params.id),
        input.expectedRevision,
        input.slug,
      ),
    );
  });
  for (const action of [
    'publish',
    'unpublish',
    'archive',
    'restore',
    'clone',
  ] as const)
    privateRouter.post(`/cards/:id/${action}`, async (req, res) => {
      const input = revisionSchema.parse(req.body);
      const result = await service.lifecycle(
        authenticatedScope(res),
        String(req.params.id),
        input.expectedRevision,
        action,
      );
      res.status(action === 'clone' ? 201 : 200).json(result);
    });
  publicRouter.use(async (req, _res, next) => {
    if (
      ![
        new URL(env.PUBLIC_BASE_URL).host,
        new URL(env.INTERNAL_API_URL).host,
      ].includes(req.get('Host') ?? '')
    )
      throw new ApiFault(404, 'NOT_FOUND', 'Resource not found.');
    limiter.take(`public:${req.ip}`, 360, 60000);
    await ready();
    next();
  });
  publicRouter.use(management.publicRouter);
  publicRouter.use(accessRoutes.publicRouter);
  publicRouter.use(analyticsRoutes.publicRouter);
  async function contact(publicId: string, token: string | null) {
    const card = await service.byPublicId(publicId, token);
    let photo: Buffer | undefined;
    const avatar = card.content.professional.media.avatar;
    if (card.content.professional.download.includePhoto && avatar) {
      const scope = await service.publicAsset(publicId, avatar, token);
      const image = await media.read(scope, avatar, 'thumb');
      photo = await sharp(image, { limitInputPixels: 16000000 })
        .timeout({ seconds: 5 })
        .resize(256, 256, { fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 75 })
        .toBuffer();
      if (photo.length > 65536)
        photo = await sharp(photo)
          .resize(128, 128, { fit: 'inside' })
          .jpeg({ quality: 50 })
          .toBuffer();
    }
    // Recheck status/publication after optional image I/O; never mix publication versions.
    const current = await service.byPublicId(publicId, token);
    if (JSON.stringify(current) !== JSON.stringify(card))
      throw new ApiFault(
        409,
        'PUBLICATION_CHANGED',
        'Card changed. Retry the download.',
      );
    return vcard3(
      card.content,
      `${new URL(env.PUBLIC_BASE_URL).origin}/q/${card.publicId}`,
      photo,
    );
  }
  let contactRenders = 0;
  for (const kind of ['cards', 'aliases'] as const)
    publicRouter.get(`/${kind}/:identifier/contact.vcf`, async (req, res) => {
      limiter.take(`contact:${req.ip}`, 30, 60000);
      if (contactRenders >= 2)
        throw new ApiFault(
          429,
          'CONTACT_BUSY',
          'Contact download is busy. Retry shortly.',
        );
      contactRenders++;
      try {
        const identifier = String(req.params.identifier);
        const card =
          kind === 'cards'
            ? await service.byPublicId(identifier, accessToken(req))
            : await service.bySlug(identifier.toLowerCase(), accessToken(req));
        const bytes = await contact(card.publicId, accessToken(req));
        await analyticsRoutes.recordDownload(req, res, card.publicId);
        res
          .set({
            'Content-Type': 'text/vcard; charset=utf-8',
            'Content-Disposition': `attachment; filename="contact-${card.publicId}.vcf"`,
            'X-Robots-Tag': 'noindex, nofollow',
            'Cache-Control': 'private, no-store, max-age=0',
          })
          .send(bytes);
      } finally {
        contactRenders--;
      }
    });
  publicRouter.get('/cards/:publicId/assets/:assetId', async (req, res) => {
    const scope = await service.publicAsset(
      String(req.params.publicId),
      String(req.params.assetId),
      accessToken(req),
    );
    const bytes = await media.read(
      scope,
      String(req.params.assetId),
      req.query.variant,
    );
    await service.publicAsset(
      String(req.params.publicId),
      String(req.params.assetId),
      accessToken(req),
    );
    res.type('image/webp').set('Content-Disposition', 'inline').send(bytes);
  });
  publicRouter.get('/cards/:publicId', async (req, res) => {
    if (!/^[A-Za-z0-9_-]{22}$/.test(String(req.params.publicId)))
      throw new ApiFault(404, 'NOT_FOUND', 'Resource not found.');
    res.json(
      await service.byPublicId(String(req.params.publicId), accessToken(req)),
    );
  });
  publicRouter.get('/aliases/:slug', async (req, res) => {
    const slug = String(req.params.slug).toLowerCase();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 64)
      throw new ApiFault(404, 'NOT_FOUND', 'Resource not found.');
    res.json(await service.bySlug(slug, accessToken(req)));
  });
  publicRouter.use((_req, _res, next) =>
    next(new ApiFault(404, 'NOT_FOUND', 'Resource not found.')),
  );
  return {
    privateRouter,
    publicRouter,
    isReady,
    service,
    media,
    analytics,
    management,
  };
}
export type CardsModule = ReturnType<typeof createCardsModule>;
