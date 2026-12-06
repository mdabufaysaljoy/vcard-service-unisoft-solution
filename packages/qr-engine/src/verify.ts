import { Worker } from 'node:worker_threads';
import sharp from 'sharp';
import type { QrVerification } from '@vcard/contracts';
export async function verifyPng(
  png: Buffer,
  payload: string,
  transparent: boolean,
): Promise<QrVerification> {
  const { data, info } = await sharp(png, { limitInputPixels: 6000000 })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const pixels = new Uint8ClampedArray(data);
  const decoded = await new Promise<{ white: boolean; black: boolean | null }>(
    (resolve, reject) => {
      const worker = new Worker(
        new URL('./decoder-worker.js', import.meta.url),
        {
          execArgv: [],
          workerData: {
            pixels,
            width: info.width,
            height: info.height,
            payload,
            transparent,
          },
          transferList: [pixels.buffer],
        },
      );
      const timer = setTimeout(() => {
        void worker.terminate();
        reject(new Error('QR verification timed out. Try a simpler design.'));
      }, 10000);
      worker.once('message', (value: unknown) => {
        clearTimeout(timer);
        void worker.terminate();
        if (
          !value ||
          typeof value !== 'object' ||
          !('white' in value) ||
          typeof value.white !== 'boolean' ||
          !('black' in value) ||
          (value.black !== null && typeof value.black !== 'boolean')
        ) {
          reject(new Error('QR decoder returned an invalid result.'));
          return;
        }
        resolve({ white: value.white, black: value.black });
      });
      worker.once('error', (e) => {
        clearTimeout(timer);
        reject(e);
      });
      worker.once('exit', (code) => {
        if (code !== 0) {
          clearTimeout(timer);
          reject(new Error('QR decoder stopped before verification.'));
        }
      });
    },
  );
  const passed = decoded.white || decoded.black === true;
  return {
    passed,
    decoder: 'jsQR 1.4.0',
    width: info.width,
    height: info.height,
    white: decoded.white,
    black: decoded.black,
    message: passed
      ? transparent
        ? `Decoded on ${decoded.white && decoded.black ? 'white and black' : decoded.white ? 'white' : 'black'} backing. Other surfaces are unverified.`
        : 'Decoded the exported raster to the exact stable URL.'
      : 'Could not decode this design to the stable URL. Increase contrast, remove the logo, use square modules or raise error correction.',
  };
}
