import { Router } from 'express';
import { z } from 'zod';
import sharp from 'sharp';
import {
  qrSaveSchema,
  qrPreviewSchema,
  qrExportSchema,
  type Environment,
  type QrDesign,
} from '@vcard/contracts';
import { renderQr, printPdf } from '@vcard/qr-engine';
import { authenticatedScope } from '../auth/router.js';
import { Limiter } from '../auth/limiter.js';
import { ApiFault } from '../errors.js';
import type { CardService, OwnerScope } from '../cards/service.js';
import type { createMediaService } from '../media/service.js';
export function createQrRouter(
  cards: CardService,
  media: ReturnType<typeof createMediaService>,
  env: Environment,
) {
  const router = Router(),
    limiter = new Limiter(() => Date.now());
  let active = 0;
  router.param('id', (_req, _res, next, id: string) => {
    if (!z.uuid().safeParse(id).success)
      next(new ApiFault(404, 'NOT_FOUND', 'Resource not found.'));
    else next();
  });
  async function bounded<T>(
    scope: OwnerScope,
    exporting: boolean,
    work: () => Promise<T>,
  ) {
    limiter.take(`qr:${scope.workspaceId}`, env.QR_REQUESTS_PER_MINUTE, 60000);
    if (exporting)
      limiter.take(
        `qr-export:${scope.workspaceId}`,
        env.QR_EXPORTS_PER_MINUTE,
        60000,
      );
    if (active >= 2)
      throw new ApiFault(
        429,
        'QR_BUSY',
        'QR rendering is busy. Retry shortly.',
      );
    active++;
    try {
      return await work();
    } finally {
      active--;
    }
  }
  async function render(
    scope: OwnerScope,
    payload: string,
    design: QrDesign,
    pixels: number,
  ) {
    let logo: Buffer | undefined;
    if (design.logo.kind === 'custom') {
      if (!design.logo.assetId)
        throw new ApiFault(
          400,
          'QR_LOGO_REQUIRED',
          'Upload a QR logo or choose no logo.',
        );
      const asset = await media.models.Asset.findOne({
        _id: design.logo.assetId,
        workspaceId: scope.workspaceId,
        state: 'ready',
      }).lean();
      if (!asset)
        throw new ApiFault(
          400,
          'INVALID_ASSET',
          'This QR logo is unavailable in your workspace.',
        );
      if (asset.originalSize > 2097152)
        throw new ApiFault(
          400,
          'QR_LOGO_TOO_LARGE',
          'QR logos must be at most 2 MB. Upload a smaller image.',
        );
      logo = await sharp(await media.read(scope, asset._id, 'thumb'), {
        limitInputPixels: 160000,
      })
        .resize({
          width: 256,
          height: 256,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .png({ compressionLevel: 9 })
        .toBuffer();
    }
    try {
      return await renderQr(payload, design, pixels, logo);
    } catch (error) {
      throw new ApiFault(
        400,
        'QR_RENDER_FAILED',
        error instanceof Error &&
          /CTA text|Upload an owned|canonical primary/.test(error.message)
          ? error.message
          : 'Could not render or verify this QR. Try square modules, a solid contrasting palette or a smaller logo.',
      );
    }
  }
  router.get('/cards/:id/qr', async (req, res) =>
    res.json(
      await cards.qrState(authenticatedScope(res), String(req.params.id)),
    ),
  );
  router.patch('/cards/:id/qr', async (req, res) => {
    const input = qrSaveSchema.parse(req.body);
    res.json(
      await cards.saveQr(
        authenticatedScope(res),
        String(req.params.id),
        input.expectedRevision,
        input.design,
      ),
    );
  });
  router.post('/cards/:id/qr/preview', async (req, res) => {
    const scope = authenticatedScope(res),
      input = qrPreviewSchema.parse(req.body);
    const state = await cards.qrState(scope, String(req.params.id));
    const result = await bounded(scope, false, () =>
      render(scope, state.payload, input.design, input.pixels),
    );
    res.json({
      payload: state.payload,
      svg: result.svg,
      verification: result.verification,
      warnings: result.warnings,
    });
  });
  async function exportOne(
    scope: OwnerScope,
    id: string,
    input: z.infer<typeof qrExportSchema>,
  ) {
    const state = await cards.qrState(scope, id);
    if (state.revision !== input.expectedRevision)
      throw new ApiFault(
        409,
        'REVISION_CONFLICT',
        'The card changed. Reload its saved QR design before exporting.',
      );
    const design =
      input.source === 'draft' ? state.design : state.publishedDesign;
    if (!design)
      throw new ApiFault(
        409,
        'QR_NOT_PUBLISHED',
        'This card has no published QR snapshot. Choose the saved draft.',
      );
    const result = await bounded(scope, true, async () => {
      const rendered = await render(scope, state.payload, design, input.pixels);
      if (!rendered.verification.passed)
        throw new ApiFault(422, 'QR_UNREADABLE', rendered.verification.message);
      if (
        input.format === 'pdf' &&
        design.transparent &&
        !rendered.verification.white
      )
        throw new ApiFault(
          422,
          'QR_PAPER_CONTRAST',
          'This transparent QR does not decode on white paper. Use dark modules or an opaque contrasting background before PDF export.',
        );
      const bytes =
        input.format === 'png'
          ? rendered.png
          : input.format === 'svg'
            ? Buffer.from(rendered.svg)
            : await printPdf(rendered.png, input.printMm);
      return { bytes, verification: rendered.verification };
    });
    const current = await cards.qrState(scope, id);
    if (current.revision !== state.revision)
      throw new ApiFault(
        409,
        'REVISION_CONFLICT',
        'The card changed during export. Reload and export the current saved design.',
      );
    return {
      ...result,
      publicId: state.publicId,
      source: input.source,
      format: input.format,
    };
  }
  router.post('/cards/:id/qr/export', async (req, res) => {
    const input = qrExportSchema.parse(req.body);
    const result = await exportOne(
      authenticatedScope(res),
      String(req.params.id),
      input,
    );
    res
      .type(
        { png: 'image/png', svg: 'image/svg+xml', pdf: 'application/pdf' }[
          input.format
        ],
      )
      .set({
        'Content-Disposition': `attachment; filename="card-${result.publicId}-qr-${input.source}.${input.format}"`,
        'X-QR-Verified': 'true',
        'X-QR-Source': input.source,
        'X-QR-Width': String(result.verification.width),
        'X-QR-Height': String(result.verification.height),
      })
      .send(result.bytes);
  });
  return {
    router,
    exportOne,
    preview: (scope: OwnerScope, payload: string, design: QrDesign) =>
      bounded(scope, false, () => render(scope, payload, design, 256)),
  };
}
