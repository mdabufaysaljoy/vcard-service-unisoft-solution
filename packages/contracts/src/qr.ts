import { z } from 'zod';
import { hexSchema } from './professional.js';
export const qrPaintSchema = z
  .object({
    kind: z.enum(['solid', 'linear', 'radial']),
    color: hexSchema,
    endColor: hexSchema,
    angle: z.number().int().min(0).max(360),
  })
  .strict();
export type QrPaint = z.infer<typeof qrPaintSchema>;
export const qrDesignSchema = z
  .object({
    version: z.literal(1),
    correction: z.enum(['L', 'M', 'Q', 'H']),
    module: z.enum([
      'square',
      'rounded',
      'dots',
      'mixed',
      'classy',
      'horizontal',
      'vertical',
      'diamond',
      'star',
    ]),
    quietZone: z.number().int().min(4).max(16),
    foreground: qrPaintSchema,
    background: qrPaintSchema,
    transparent: z.boolean(),
    inverted: z.boolean(),
    corners: z
      .object({
        outer: z.enum([
          'square',
          'rounded',
          'cushion',
          'circle',
          'leaf',
          'cut',
        ]),
        eye: z.enum([
          'square',
          'rounded',
          'dot',
          'diamond',
          'star',
          'plus',
          'leaf',
        ]),
        outerPaint: qrPaintSchema,
        eyePaint: qrPaintSchema,
      })
      .strict(),
    frame: z
      .object({
        kind: z.enum([
          'none',
          'outline',
          'ticket',
          'banner',
          'badge',
          'envelope',
          'phone',
          'ribbon',
          'speech',
          'card',
          'bag',
          'cup',
          'cloche',
        ]),
        text: z
          .string()
          .trim()
          .max(40)
          .refine(
            (v) =>
              !Array.from(v).some(
                (c) =>
                  c.codePointAt(0)! < 32 ||
                  c.codePointAt(0) === 127 ||
                  '<>'.includes(c),
              ),
            'Use plain, single-line CTA text',
          ),
        color: hexSchema,
        textColor: hexSchema,
      })
      .strict(),
    logo: z
      .object({
        kind: z.enum([
          'none',
          'whatsapp',
          'link',
          'location',
          'wifi',
          'vcard',
          'email',
          'scanme',
          'diamond',
          'plus',
          'person',
          'custom',
        ]),
        assetId: z.uuid().nullable(),
        size: z.number().min(0.08).max(0.2),
        padding: z.number().int().min(0).max(2),
      })
      .strict(),
  })
  .strict();
export type QrDesign = z.infer<typeof qrDesignSchema>;
export function solidPaint(color: string): QrPaint {
  return { kind: 'solid', color, endColor: color, angle: 0 };
}
export function emptyQrDesign(): QrDesign {
  return {
    version: 1,
    correction: 'Q',
    module: 'square',
    quietZone: 4,
    foreground: solidPaint('#142d3b'),
    background: solidPaint('#ffffff'),
    transparent: false,
    inverted: false,
    corners: {
      outer: 'square',
      eye: 'square',
      outerPaint: solidPaint('#142d3b'),
      eyePaint: solidPaint('#142d3b'),
    },
    frame: {
      kind: 'none',
      text: 'Scan my card',
      color: '#142d3b',
      textColor: '#ffffff',
    },
    logo: { kind: 'none', assetId: null, size: 0.14, padding: 1 },
  };
}
export const qrSourceSchema = z.enum(['draft', 'published']);
export const qrPixelsSchema = z.union([
  z.literal(256),
  z.literal(512),
  z.literal(1024),
  z.literal(2048),
]);
export const qrFormatSchema = z.enum(['png', 'svg', 'pdf']);
export const qrSaveSchema = z
  .object({ expectedRevision: z.number().int().min(1), design: qrDesignSchema })
  .strict();
export const qrPreviewSchema = z
  .object({ design: qrDesignSchema, pixels: qrPixelsSchema.default(512) })
  .strict();
export const qrExportSchema = z
  .object({
    expectedRevision: z.number().int().min(1),
    source: qrSourceSchema.default('draft'),
    format: qrFormatSchema,
    pixels: qrPixelsSchema.default(1024),
    printMm: z
      .union([z.literal(30), z.literal(50), z.literal(75), z.literal(100)])
      .default(50),
  })
  .strict();
export const qrVerificationSchema = z
  .object({
    passed: z.boolean(),
    decoder: z.literal('jsQR 1.4.0'),
    width: z.number().int(),
    height: z.number().int(),
    white: z.boolean().nullable(),
    black: z.boolean().nullable(),
    message: z.string(),
  })
  .strict();
export type QrVerification = z.infer<typeof qrVerificationSchema>;
export const qrPreviewResponseSchema = z
  .object({
    payload: z.string(),
    svg: z.string().max(2000000),
    verification: qrVerificationSchema,
    warnings: z.array(z.string()).max(20),
  })
  .strict();
export const qrStateSchema = z
  .object({
    id: z.uuid(),
    publicId: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
    label: z.string(),
    revision: z.number().int().min(1),
    status: z.enum(['draft', 'published', 'unpublished', 'archived']),
    payload: z.string(),
    design: qrDesignSchema,
    publishedDesign: qrDesignSchema.nullable(),
  })
  .strict();
export type QrState = z.infer<typeof qrStateSchema>;
