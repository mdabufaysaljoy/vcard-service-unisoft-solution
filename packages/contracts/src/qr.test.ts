import { it, expect } from 'vitest';
import {
  emptyQrDesign,
  qrDesignSchema,
  qrExportSchema,
  qrPreviewSchema,
  qrSaveSchema,
} from './qr.js';
import { emptyDraft, draftSchema, projectPublicContent } from './cards.js';
it('bounds quiet zone, logo geometry, correction and output dimensions', () => {
  const d = emptyQrDesign();
  expect(qrDesignSchema.safeParse(d).success).toBe(true);
  for (const bad of [
    { ...d, quietZone: 3 },
    { ...d, quietZone: 17 },
    { ...d, correction: 'INVALID' },
    { ...d, logo: { ...d.logo, size: 0.3 } },
    { ...d, logo: { ...d.logo, padding: 3 } },
  ])
    expect(qrDesignSchema.safeParse(bad).success).toBe(false);
  expect(
    qrExportSchema.safeParse({
      expectedRevision: 1,
      format: 'png',
      pixels: 4096,
    }).success,
  ).toBe(false);
});
it('rejects injected payloads, external logo URLs, unsafe colors, unknown keys and executable frame text', () => {
  const d = emptyQrDesign();
  for (const bad of [
    { ...d, payload: 'https://evil.test' },
    { ...d, foreground: { ...d.foreground, color: 'url(https://evil.test)' } },
    { ...d, logo: { ...d.logo, url: 'https://evil.test/logo.svg' } },
    { ...d, frame: { ...d.frame, text: '<script>bad</script>' } },
    { ...d, frame: { ...d.frame, text: 'line\nline' } },
  ])
    expect(qrDesignSchema.safeParse(bad).success).toBe(false);
  expect(
    qrPreviewSchema.safeParse({ design: d, payload: 'javascript:bad' }).success,
  ).toBe(false);
  expect(
    qrSaveSchema.safeParse({ design: d, expectedRevision: 0 }).success,
  ).toBe(false);
});
it('upgrades old drafts deterministically and excludes QR configuration/logo IDs from public card JSON', () => {
  const d = emptyDraft(),
    old = { ...d, qr: undefined };
  expect(draftSchema.parse(old).qr).toEqual(emptyQrDesign());
  d.qr.logo = {
    kind: 'custom',
    assetId: '871c9ec3-963d-41ef-bf76-3135361fd3bc',
    size: 0.14,
    padding: 1,
  };
  expect(JSON.stringify(projectPublicContent(d))).not.toContain(
    d.qr.logo.assetId,
  );
  expect(projectPublicContent(d)).not.toHaveProperty('qr');
});
