import { choose, reveal, choice } from './editor-controls.js';
import { expect, test, type Page } from '@playwright/test';
import { qrStateSchema, type QrState } from '@vcard/contracts';
import sharp from 'sharp';
import { readFile } from 'node:fs/promises';
import { verifyPng } from '@vcard/qr-engine';
test.use({ actionTimeout: 20000 });
async function state(page: Page, id: string) {
  return qrStateSchema.parse(
    await (await page.request.get(`/api/v1/cards/${id}/qr`)).json(),
  );
}
async function saved(page: Page, id: string, check?: (s: QrState) => boolean) {
  await expect
    .poll(async () => {
      const s = await state(page, id);
      return check ? check(s) : true;
    })
    .toBe(true);
  await expect(
    page.getByText('All QR changes saved', { exact: true }),
  ).toBeVisible();
}
async function verified(page: Page) {
  await expect(page.getByText('Decode verified', { exact: true })).toBeVisible({
    timeout: 10000,
  });
}
async function overflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
}
test('QR studio saves designs, verifies downloads and preserves the stable payload', async ({
  page,
}, info) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/login?next=%2Fdashboard%2Fcards');
  await (
    await reveal(page.getByLabel('Email address'))
  ).fill(process.env.VCARD_E2E_EMAIL!);
  await (
    await reveal(page.getByLabel('Password', { exact: true }))
  ).fill(process.env.VCARD_E2E_PASSWORD!);
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Sign in',
        exact: true,
      }),
    )
  ).click();
  await expect(page).toHaveURL('/dashboard/cards');
  await page.goto('/dashboard/cards/new');
  await (
    await reveal(page.getByLabel('Internal card name'))
  ).fill('QR studio fixture');
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Create card',
        exact: true,
      }),
    )
  ).click();
  await expect(page).toHaveURL(/\/edit$/);
  const id = new URL(page.url()).pathname.split('/')[3]!;
  await (
    await reveal(page.getByLabel('Display name', { exact: true }))
  ).fill('QR identity');
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: '2. QR design',
        exact: true,
      }),
    )
  ).click();
  await expect(page).toHaveURL(`/dashboard/cards/${id}/qr`);
  await verified(page);
  await expect(
    page.getByText('Draft QR · card is not public', { exact: true }),
  ).toBeVisible();
  const original = await state(page, id);
  const payload = original.payload;
  await choose(page, 'Module pattern', 'rounded');
  await choose(page, 'Foreground style', 'linear');
  await (
    await reveal(page.getByLabel('Foreground color', { exact: true }))
  ).fill('#163e5c');
  await (
    await reveal(page.getByLabel('Foreground end color', { exact: true }))
  ).fill('#224c38');
  await (
    await reveal(page.getByLabel('Foreground angle', { exact: true }))
  ).fill('45');
  await page.getByText('Finder corners', { exact: true }).click();
  await choose(page, 'Outer corner shape', 'rounded');
  await choose(page, 'Center eye shape', 'dot');
  await choose(page, 'Outer corner style', 'radial');
  await (
    await reveal(page.getByLabel('Outer corner end color', { exact: true }))
  ).fill('#264434');
  await choose(page, 'QR frame', 'banner');
  await (
    await reveal(page.getByLabel('Frame CTA text', { exact: true }))
  ).fill('Scan · কার্ড দেখুন');
  await choose(page, 'Logo', 'diamond');
  await saved(
    page,
    id,
    (s) =>
      s.design.frame.text === 'Scan · কার্ড দেখুন' &&
      s.design.module === 'rounded',
  );
  await verified(page);
  await page.reload();
  await expect(choice(page, 'QR frame', 'banner')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(choice(page, 'Module pattern', 'rounded')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await verified(page);
  expect((await state(page, id)).payload).toBe(payload);
  // A peer editor changes the real revision. The local draft stays intact on 409.
  const peer = await page.context().newPage();
  await peer.goto(`/dashboard/cards/${id}/qr`);
  await choose(peer, 'Module pattern', 'dots');
  await saved(peer, id, (s) => s.design.module === 'dots');
  await choose(page, 'Module pattern', 'mixed');
  await expect(
    page.getByText('QR revision conflict', { exact: true }),
  ).toBeVisible();
  await expect(choice(page, 'Module pattern', 'mixed')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  page.once('dialog', (d) => d.dismiss());
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Reload latest QR design',
        exact: true,
      }),
    )
  ).click();
  await expect(choice(page, 'Module pattern', 'mixed')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  page.once('dialog', (d) => d.accept());
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Reload latest QR design',
        exact: true,
      }),
    )
  ).click();
  await expect(choice(page, 'Module pattern', 'dots')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await peer.close();
  // Surface and logo changes use the actual media uploader and decoder.
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Use Classic',
        exact: true,
      }),
    )
  ).click();
  await choose(page, 'Logo', 'custom');
  const buffer = await sharp({
    create: { width: 96, height: 96, channels: 3, background: '#25685c' },
  })
    .png()
    .toBuffer();
  await (
    await reveal(page.getByLabel('QR logo', { exact: true }))
  ).setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer });
  await expect(page.getByAltText('QR logo preview')).toBeVisible();
  await saved(page, id, (s) => !!s.design.logo.assetId);
  await verified(page);
  const oldLogo = (await state(page, id)).design.logo.assetId;
  let releaseUpload: () => void = () => undefined;
  const heldUpload = new Promise<void>((resolve) => {
    releaseUpload = resolve;
  });
  await page.route('**/api/v1/assets?purpose=qr-logo', async (route) => {
    const posted = route.request().postDataBuffer();
    if (!posted?.equals(buffer))
      info.annotations.push({
        type: 'binary-interception',
        description:
          'Browser interception did not expose the original PNG bytes; replay the known fixture buffer explicitly.',
      });
    const headers = { ...route.request().headers() };
    delete headers['content-length'];
    const response = await route.fetch({ postData: buffer, headers });
    expect(response.status()).toBe(201);
    await heldUpload;
    await route.fulfill({ response });
  });
  await (
    await reveal(page.getByLabel('Replace qr logo', { exact: true }))
  ).setInputFiles({ name: 'replacement.png', mimeType: 'image/png', buffer });
  try {
    await expect(
      page.getByText('Uploading QR logo…', { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', {
        includeHidden: true,
        name: '3. Review & publish',
        exact: true,
      }),
    ).toBeDisabled();
    page.once('dialog', (dialog) => dialog.dismiss());
    await page.getByRole('link', { name: '← All cards', exact: true }).click();
    await expect(page).toHaveURL(`/dashboard/cards/${id}/qr`);
  } finally {
    releaseUpload();
  }
  await saved(page, id, (s) => s.design.logo.assetId !== oldLogo);
  await page.unroute('**/api/v1/assets?purpose=qr-logo');
  await verified(page);
  // A separate native replacement verifies the browser upload path without interception.
  const heldLogo = (await state(page, id)).design.logo.assetId;
  await (
    await reveal(page.getByLabel('Replace qr logo', { exact: true }))
  ).setInputFiles({
    name: 'native-replacement.png',
    mimeType: 'image/png',
    buffer,
  });
  await saved(page, id, (s) => s.design.logo.assetId !== heldLogo);
  await verified(page);

  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Remove qr logo',
        exact: true,
      }),
    )
  ).click();
  await expect(choice(page, 'Logo', 'none')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await saved(page, id, (s) => s.design.logo.kind === 'none');
  await verified(page);
  await choose(page, 'Logo', 'custom');
  await (
    await reveal(page.getByLabel('QR logo', { exact: true }))
  ).setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer });
  await expect(page.getByAltText('QR logo preview')).toBeVisible();
  await saved(page, id, (s) => !!s.design.logo.assetId);
  await verified(page);

  await (
    await reveal(page.getByLabel('Transparent background', { exact: true }))
  ).check();
  await saved(page, id, (s) => s.design.transparent);
  await verified(page);
  await expect(
    page.getByText(/Transparent background: readability/),
  ).toBeVisible();
  await (
    await reveal(page.getByLabel('Transparent background', { exact: true }))
  ).uncheck();
  await saved(page, id, (s) => !s.design.transparent);
  // Every format is a real attachment; PNG is independently decoded from downloaded bytes.
  for (const format of ['PNG', 'SVG', 'PDF']) {
    await verified(page);
    const event = page.waitForEvent('download');
    await page
      .getByRole('button', {
        includeHidden: true,
        name: `Download ${format}`,
        exact: true,
      })
      .click();
    const download = await event;
    expect(download.suggestedFilename()).toBe(
      `card-${original.publicId}-qr-draft.${format.toLowerCase()}`,
    );
    const path = await download.path();
    expect(path).not.toBeNull();
    const bytes = await readFile(path!);
    if (format === 'PNG')
      expect((await verifyPng(bytes, payload, false)).passed).toBe(true);
    if (format === 'SVG')
      expect(bytes.toString()).not.toMatch(
        /<script|foreignObject|href="https?:/,
      );
    if (format === 'PDF') expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  }
  // Deliberately unreadable settings report failure and cannot be downloaded.
  await choose(page, 'Logo', 'none');
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Use Classic',
        exact: true,
      }),
    )
  ).click();
  await (
    await reveal(page.getByLabel('Foreground color', { exact: true }))
  ).fill('#ffffff');
  if (
    !(await page.getByLabel('Outer corner color', { exact: true }).isVisible())
  )
    await page.getByText('Finder corners', { exact: true }).click();
  await (
    await reveal(page.getByLabel('Outer corner color', { exact: true }))
  ).fill('#ffffff');
  await (
    await reveal(page.getByLabel('Center eye color', { exact: true }))
  ).fill('#ffffff');
  await saved(page, id);
  await expect(page.getByText('Decode failed', { exact: true })).toBeVisible({
    timeout: 10000,
  });
  await expect(
    page.getByRole('button', {
      includeHidden: true,
      name: 'Download PNG',
      exact: true,
    }),
  ).toBeDisabled();
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Use Classic',
        exact: true,
      }),
    )
  ).click();
  await saved(page, id);
  await verified(page);
  // A failed save is retryable; unsaved navigation is guarded.
  await page.route(`**/api/v1/cards/${id}/qr`, async (route) => {
    if (route.request().method() === 'PATCH') await route.abort();
    else await route.continue();
  });
  await choose(page, 'Module pattern', 'rounded');
  await expect(page.getByText('QR save failed', { exact: true })).toBeVisible();
  page.once('dialog', (d) => d.dismiss());
  await page.getByRole('link', { name: '← All cards', exact: true }).click();
  await expect(page).toHaveURL(`/dashboard/cards/${id}/qr`);
  await page.unroute(`**/api/v1/cards/${id}/qr`);
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Retry QR save',
        exact: true,
      }),
    )
  ).click();
  await saved(page, id, (s) => s.design.module === 'rounded');
  await verified(page);
  // Responsive controls and preview are both checked; native buttons support keyboard use.
  for (const width of [320, 375, 390, 430, 768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await overflow(page);
    if (width <= 1100) {
      await (
        await reveal(
          page.getByRole('button', {
            includeHidden: true,
            name: 'QR preview',
            exact: true,
          }),
        )
      ).click();
      await overflow(page);
      await expect(
        page.getByAltText('Live QR code pointing to the stable card URL'),
      ).toBeVisible();
      if (width === 320)
        await page.screenshot({
          path: info.outputPath('qr-preview-320.png'),
          fullPage: true,
        });
      await (
        await reveal(
          page.getByRole('button', {
            includeHidden: true,
            name: 'Design settings',
            exact: true,
          }),
        )
      ).click();
      await overflow(page);
    }
    if (width === 1440) {
      await page
        .locator('.qr-preview-column')
        .evaluate((e) => (e.scrollTop = 0));
      await page.evaluate(() => scrollTo(0, 0));
      await page.screenshot({ path: info.outputPath('qr-studio-1440.png') });
    }
  }
  await (await reveal(choice(page, 'Module pattern', 'square'))).focus();
  await expect(choice(page, 'Module pattern', 'square')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(choice(page, 'Module pattern', 'rounded')).toBeFocused();
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: '3. Review & publish',
        exact: true,
      }),
    )
  ).click();
  await expect(page).toHaveURL(`/dashboard/cards/${id}/edit?step=review`);
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Publish card',
        exact: true,
      }),
    )
  ).click();
  await expect(
    page.getByText('Card published. Only this saved snapshot is public.', {
      exact: true,
    }),
  ).toBeVisible();
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: '2. QR design',
        exact: true,
      }),
    )
  ).click();
  await expect(page).toHaveURL(`/dashboard/cards/${id}/qr`);
  await choose(page, 'Module pattern', 'mixed');
  await saved(page, id, (s) => s.design.module === 'mixed');
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Published snapshot',
        exact: true,
      }),
    )
  ).click();
  await expect(choice(page, 'Module pattern', 'rounded')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(choice(page, 'Module pattern', 'rounded')).toBeDisabled();
  await verified(page);
  expect((await state(page, id)).payload).toBe(payload);
  await page.getByRole('link', { name: '← All cards', exact: true }).click();
  await expect(page).toHaveURL('/dashboard/cards');
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Show QR preview',
        exact: true,
      }),
    )
  ).click();
  await expect(page.getByAltText('Saved draft QR preview')).toBeVisible();
  expect(errors).toEqual([]);
});
