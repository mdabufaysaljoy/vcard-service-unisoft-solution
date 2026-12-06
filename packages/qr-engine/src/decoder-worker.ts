import { parentPort, workerData } from 'node:worker_threads';
import jsQRModule from 'jsqr';
const jsQR = typeof jsQRModule === 'function' ? jsQRModule : jsQRModule.default;
const input = workerData as {
  pixels: Uint8ClampedArray;
  width: number;
  height: number;
  transparent: boolean;
  payload: string;
};
function read(backing: 255 | 0) {
  const pixels = new Uint8ClampedArray(input.pixels.length);
  for (let i = 0; i < pixels.length; i += 4) {
    const a = input.pixels[i + 3]! / 255;
    for (let c = 0; c < 3; c++)
      pixels[i + c] = Math.round(input.pixels[i + c]! * a + backing * (1 - a));
    pixels[i + 3] = 255;
  }
  return (
    jsQR(pixels, input.width, input.height, {
      inversionAttempts: 'attemptBoth',
    })?.data === input.payload
  );
}
const white = read(255),
  black = input.transparent ? read(0) : null;
parentPort?.postMessage({ white, black });
