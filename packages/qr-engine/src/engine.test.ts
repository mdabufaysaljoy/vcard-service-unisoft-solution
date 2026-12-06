import { it, expect, describe } from 'vitest';
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import { execFileSync } from 'node:child_process';
import { mkdtemp, writeFile, readFile, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { emptyQrDesign, solidPaint } from '@vcard/contracts';
import {
  renderQr,
  printPdf,
  verifyPng,
  canonicalPayload,
  designWarnings,
} from '@vcard/qr-engine';
const payload = 'https://example.test/q/abcdefghijklmnopqrstuv';
describe('local QR encoder, vector adapter and independent decoder', () => {
  it.each(['L', 'M', 'Q', 'H'] as const)(
    'decodes correction %s to the exact immutable URL',
    async (correction) => {
      const d = { ...emptyQrDesign(), correction };
      expect((await renderQr(payload, d)).verification.passed).toBe(true);
    },
  );
  it('decodes all module patterns and controlled corner combinations', async () => {
    for (const modulePattern of ['square', 'rounded', 'dots', 'mixed'] as const)
      for (const outer of ['square', 'rounded', 'cushion'] as const)
        for (const eye of ['square', 'rounded', 'dot'] as const) {
          const d = emptyQrDesign();
          d.module = modulePattern;
          d.corners.outer = outer;
          d.corners.eye = eye;
          expect(
            (await renderQr(payload, d)).verification.passed,
            `${modulePattern}/${outer}/${eye}`,
          ).toBe(true);
        }
  }, 20000);
  it('decodes original frames with portable Latin/Bengali CTA paths outside the quiet zone', async () => {
    for (const kind of [
      'none',
      'outline',
      'ticket',
      'banner',
      'badge',
    ] as const) {
      const d = emptyQrDesign();
      d.frame.kind = kind;
      d.frame.text = 'Scan · কার্ড দেখুন';
      const out = await renderQr(payload, d);
      expect(out.verification.passed, kind).toBe(true);
      expect(out.svg).not.toContain('<text');
      expect(out.svg).not.toMatch(
        /<script|foreignObject|onload=|href="https?:/,
      );
    }
  }, 15000);
  it('decodes independent gradients, transparent surfaces and inverted representative designs', async () => {
    const d = emptyQrDesign();
    d.foreground = {
      kind: 'linear',
      color: '#123955',
      endColor: '#374620',
      angle: 70,
    };
    d.background = {
      kind: 'radial',
      color: '#ffffff',
      endColor: '#f5f8ee',
      angle: 0,
    };
    d.corners.outerPaint = {
      kind: 'radial',
      color: '#142d3b',
      endColor: '#27434b',
      angle: 0,
    };
    d.corners.eyePaint = {
      kind: 'linear',
      color: '#000000',
      endColor: '#163e5c',
      angle: 90,
    };
    expect((await renderQr(payload, d)).verification.passed).toBe(true);
    const transparent = emptyQrDesign();
    transparent.transparent = true;
    const t = await renderQr(payload, transparent);
    expect(t.verification.white).toBe(true);
    expect(typeof t.verification.black).toBe('boolean');
    expect((await sharp(t.png).metadata()).hasAlpha).toBe(true);
    transparent.inverted = true;
    expect((await renderQr(payload, transparent)).verification.black).toBe(
      true,
    );
    const inverted = emptyQrDesign();
    inverted.inverted = true;
    expect((await renderQr(payload, inverted)).verification.passed).toBe(true);
  }, 20000);
  it('keeps function cells visible through built-in/custom logos and decodes bounded center coverage', async () => {
    const png = await sharp({
      create: { width: 64, height: 64, channels: 3, background: '#227766' },
    })
      .png()
      .toBuffer();
    for (const kind of ['diamond', 'plus', 'person', 'custom'] as const) {
      const d = emptyQrDesign();
      d.correction = 'H';
      d.logo = {
        kind,
        assetId:
          kind === 'custom' ? '871c9ec3-963d-41ef-bf76-3135361fd3bc' : null,
        size: 0.14,
        padding: 1,
      };
      const out = await renderQr(
        payload,
        d,
        512,
        kind === 'custom' ? png : undefined,
      );
      expect(out.verification.passed, kind).toBe(true);
      expect(out.svg).toContain('mask="url(#logo-safe)"');
      if (kind === 'custom')
        expect(out.svg).toContain('href="data:image/png;base64,');
    }
  }, 15000);
  it('reports actual failure for unreadable designs and actionable warnings', async () => {
    const d = emptyQrDesign();
    d.foreground = solidPaint('#ffffff');
    d.corners.outerPaint = solidPaint('#ffffff');
    d.corners.eyePaint = solidPaint('#ffffff');
    const out = await renderQr(payload, d);
    expect(out.verification.passed).toBe(false);
    expect(out.verification.message).toMatch(/Increase contrast/);
    expect(out.warnings.join(' ')).toContain('Low contrast');
  });
  it('rejects noncanonical/foreign-format payloads and missing custom logo bytes', async () => {
    for (const bad of [
      'javascript:alert(1)',
      'https://example.test/v/alias',
      payload + '?token=private',
      'https://user:pass@example.test/q/abcdefghijklmnopqrstuv',
    ])
      expect(() => canonicalPayload(bad)).toThrow();
    const d = emptyQrDesign();
    d.logo.kind = 'custom';
    await expect(renderQr(payload, d)).rejects.toThrow(/Upload an owned/);
  });
  it('emits deterministic SVG/PNG/PDF and measures every supported output size including largest framed export', async () => {
    const d = emptyQrDesign();
    d.frame.kind = 'banner';
    d.frame.text = 'Scan my card';
    const first = await renderQr(payload, d),
      second = await renderQr(payload, d);
    expect(first.svg).toBe(second.svg);
    expect(first.png.equals(second.png)).toBe(true);
    expect(
      (await printPdf(first.png, 50)).equals(await printPdf(second.png, 50)),
    ).toBe(true);
    for (const pixels of [256, 512, 1024, 2048]) {
      const result = await renderQr(payload, d, pixels);
      expect(result.verification.passed, String(pixels)).toBe(true);
      expect((await sharp(result.png).metadata()).width).toBe(pixels);
      const pdf = await printPdf(result.png, 75);
      const document = await PDFDocument.load(pdf);
      const page = document.getPage(0);
      expect(page.getWidth()).toBeCloseTo((75 * 72) / 25.4, 5);
      expect(page.getHeight() / page.getWidth()).toBeCloseTo(
        result.verification.height / result.verification.width,
        5,
      );
    }
  }, 30000);
  it('rasterizes and independently decodes the actual print PDF, retaining representative artifacts', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'vcard-qr-pdf-'));
    try {
      const d = emptyQrDesign();
      d.module = 'rounded';
      d.frame.kind = 'outline';
      d.frame.text = 'আমার কার্ড';
      const result = await renderQr(payload, d, 1024);
      const pdf = await printPdf(result.png, 50);
      await writeFile(join(dir, 'qr.pdf'), pdf);
      execFileSync(
        'pdftoppm',
        [
          '-r',
          '300',
          '-singlefile',
          '-png',
          join(dir, 'qr.pdf'),
          join(dir, 'printed'),
        ],
        { stdio: 'pipe', timeout: 10000 },
      );
      const printed = await readFile(join(dir, 'printed.png'));
      expect((await verifyPng(printed, payload, false)).passed).toBe(true);
      const artifacts = resolve('test-results/qr-engine');
      await mkdir(artifacts, { recursive: true });
      await writeFile(join(artifacts, 'representative.pdf'), pdf);
      await writeFile(join(artifacts, 'representative-print.png'), printed);
      await writeFile(join(artifacts, 'representative.svg'), result.svg);
      await writeFile(join(artifacts, 'representative.png'), result.png);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 20000);
});

it('decodes all starting designs across multiple immutable IDs and primary origins', async () => {
  for (const host of ['http://127.0.0.1:3100', 'https://cards.example.test'])
    for (let i = 0; i < 8; i++)
      for (const preset of ['classic', 'soft', 'orbit']) {
        const d = emptyQrDesign();
        if (preset === 'soft') {
          d.module = 'rounded';
          d.corners.outer = 'rounded';
          d.corners.eye = 'rounded';
        }
        if (preset === 'orbit') {
          d.module = 'dots';
          d.foreground = solidPaint('#163e5c');
          d.corners.outer = 'cushion';
          d.corners.eye = 'dot';
        }
        const payload =
          host + '/q/' + Buffer.alloc(16, i).toString('base64url');
        expect(
          (await renderQr(payload, d)).verification.passed,
          `${host}/${i}/${preset}`,
        ).toBe(true);
      }
}, 20000);

it('checks actual painted stops and inverted corner colors without warning about unused values', () => {
  const d = emptyQrDesign();
  d.foreground.endColor = '#ffffff';
  expect(designWarnings(d).join(' ')).not.toContain('Low contrast');
  d.inverted = true;
  expect(designWarnings(d).join(' ')).not.toContain('Low contrast');
  expect(designWarnings(d).join(' ')).toContain('Inverted');
  d.frame.kind = 'banner';
  d.frame.color = '#ffffff';
  d.frame.textColor = '#ffffff';
  expect(designWarnings(d).join(' ')).toContain('CTA text has low contrast');
});
