import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import {
  qrDesignSchema,
  qrPixelsSchema,
  type QrDesign,
} from '@vcard/contracts';
import { renderSvg } from './svg.js';
import { verifyPng } from './verify.js';
export { canonicalPayload, designWarnings, renderSvg } from './svg.js';
export { verifyPng } from './verify.js';
export async function renderQr(
  payload: string,
  design: QrDesign,
  pixels = 512,
  logoPng?: Buffer,
) {
  const d = qrDesignSchema.parse(design),
    size = qrPixelsSchema.parse(pixels);
  const result = renderSvg(payload, d, size, logoPng);
  const png = await sharp(Buffer.from(result.svg), {
    limitInputPixels: 6000000,
  })
    .timeout({ seconds: 10 })
    .png({ compressionLevel: 9, adaptiveFiltering: false })
    .toBuffer();
  const verification = await verifyPng(png, payload, d.transparent);
  return { ...result, png, verification };
}
export async function printPdf(png: Buffer, printMm: number) {
  const meta = await sharp(png).metadata();
  if (!meta.width || !meta.height) throw new Error('Invalid QR raster');
  const document = await PDFDocument.create({ updateMetadata: false });
  document.setTitle('Dynamic QR code');
  document.setProducer('Digital card QR engine v1');
  document.setCreator('Digital card QR engine v1');
  document.setCreationDate(new Date('2000-01-01T00:00:00Z'));
  document.setModificationDate(new Date('2000-01-01T00:00:00Z'));
  const width = (printMm * 72) / 25.4,
    height = (width * meta.height) / meta.width;
  const page = document.addPage([width, height]);
  const image = await document.embedPng(png);
  page.drawImage(image, { x: 0, y: 0, width, height });
  return Buffer.from(await document.save({ useObjectStreams: false }));
}
