import { choose, reveal } from './editor-controls.js';
import { expect, test, type Page } from '@playwright/test';
import { cardSchema, type Card, type CardDraft } from '@vcard/contracts';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { readFile } from 'node:fs/promises';
import { verifyPng } from '@vcard/qr-engine';
const origin = 'http://127.0.0.1:3100';
test.use({ actionTimeout: 20000 });
async function mutation(
  page: Page,
  path: string,
  body: object,
  method: 'post' | 'patch' = 'post',
) {
  const csrf = await (
    await page.request.get('/api/v1/auth/csrf', {
      headers: { 'X-Requested-With': 'vcard' },
    })
  ).json();
  const result = await page.request[method](`/api/v1${path}`, {
    headers: { Origin: origin, 'X-CSRF-Token': csrf.token },
    data: body,
  });
  expect(result.ok()).toBe(true);
  return result;
}
async function current(page: Page, id: string) {
  return cardSchema.parse(
    await (await page.request.get(`/api/v1/cards/${id}`)).json(),
  );
}
async function save(page: Page, card: Card, draft: CardDraft) {
  return cardSchema.parse(
    await (
      await mutation(
        page,
        `/cards/${card.id}/draft`,
        { label: card.label, expectedRevision: card.revision, draft },
        'patch',
      )
    ).json(),
  );
}
async function publish(page: Page, card: Card) {
  return cardSchema.parse(
    await (
      await mutation(page, `/cards/${card.id}/publish`, {
        expectedRevision: card.revision,
      })
    ).json(),
  );
}
test('personal MVP publishes, welcomes, shares and downloads current contacts through permanent QR and historical aliases', async ({
  page,
  browser,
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
  ).fill('Private MVP canary');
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
  ).fill('রহিম উদ্দিন');
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Save changes',
        exact: true,
      }),
    )
  ).click();
  await expect(
    page.getByText('All changes saved', { exact: true }),
  ).toBeVisible();
  let card = await current(page, id);
  const csrf = await (
    await page.request.get('/api/v1/auth/csrf', {
      headers: { 'X-Requested-With': 'vcard' },
    })
  ).json();
  const upload = await page.request.post('/api/v1/assets?purpose=welcome', {
    headers: {
      Origin: origin,
      'X-CSRF-Token': csrf.token,
      'Content-Type': 'image/png',
    },
    data: await sharp({
      create: { width: 400, height: 240, channels: 3, background: '#167264' },
    })
      .png()
      .toBuffer(),
  });
  expect(upload.status()).toBe(201);
  const assetId = (await upload.json()).id as string;
  const draft = card.draft;
  draft.professional.firstName = 'রহিম';
  draft.professional.lastName = 'উদ্দিন';
  draft.profile.organization = 'Example, Inc;';
  draft.profile.title = 'Designer';
  draft.summary = 'বাংলা summary, semicolon; slash\\\nSecond line';
  draft.contacts = [
    {
      id: randomUUID(),
      kind: 'phone',
      value: '1712345678',
      countryCode: '+880',
      label: 'Call me',
      type: 'mobile',
      primary: true,
      visible: true,
    },
    {
      id: randomUUID(),
      kind: 'email',
      value: 'hello@example.test',
      label: 'Email me',
      visible: true,
    },
    {
      id: randomUUID(),
      kind: 'website',
      value: 'https://example.test',
      label: 'My website',
      visible: true,
    },
    {
      id: randomUUID(),
      kind: 'email',
      value: 'hidden-canary@example.test',
      label: 'Hidden',
      visible: false,
    },
  ];
  draft.professional.social.links = [
    {
      id: randomUUID(),
      platform: 'GitHub',
      value: 'example',
      label: 'Code',
      visible: true,
    },
  ];
  Object.assign(draft.professional.location, {
    mode: 'full',
    street: 'Road 1',
    city: 'ঢাকা',
    country: 'Bangladesh',
    showMap: true,
  });
  draft.professional.welcome = {
    enabled: true,
    assetId,
    alt: 'Original welcome fixture',
    seconds: 2.5,
    policy: 'session',
  };
  draft.professional.download = {
    include: 'both',
    label: 'Save my contact',
    top: true,
    footer: true,
    floating: true,
    includePhoto: false,
  };
  card = await save(page, card, draft);
  await page.goto(`/dashboard/cards/${id}/preview`);
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Preview welcome screen',
      }),
    )
  ).click();
  await expect(
    page.getByRole('dialog', { name: 'Welcome', exact: true }),
  ).toBeVisible();
  await (
    await reveal(
      page.getByRole('button', { includeHidden: true, name: 'Skip welcome' }),
    )
  ).click();
  await page.goto(`/dashboard/cards/${id}/qr`);
  await expect(
    page.getByText('Decode verified', { exact: true }),
  ).toBeVisible();
  await choose(page, 'Module pattern', 'rounded');
  await expect(
    page.getByText('All QR changes saved', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText('Decode verified', { exact: true }),
  ).toBeVisible();
  const downloaded = page.waitForEvent('download');
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Download PNG',
        exact: true,
      }),
    )
  ).click();
  const qr = await downloaded;
  const qrBytes = await readFile((await qr.path())!);
  card = await current(page, id);
  const stable = card.stableUrl;
  expect((await verifyPng(qrBytes, stable, false)).passed).toBe(true);
  const printSignal = page.waitForFunction(
    () => document.documentElement.dataset.printed === 'yes',
  );
  await page.evaluate(() => {
    window.print = () => {
      document.documentElement.dataset.printed = 'yes';
    };
  });
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Print QR',
        exact: true,
      }),
    )
  ).click();
  await printSignal;
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: '3. Review & publish',
      }),
    )
  ).click();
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
  card = await current(page, id);
  card = cardSchema.parse(
    await (
      await mutation(
        page,
        `/cards/${id}/slug`,
        { expectedRevision: card.revision, slug: 'mvp-original' },
        'patch',
      )
    ).json(),
  );
  const visitorContext = await browser.newContext();
  const visitor = await visitorContext.newPage();
  visitor.on('pageerror', (e) => errors.push(e.message));
  await visitor.addInitScript(() => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          sessionStorage.setItem('fixture-copy', text);
        },
      },
    });
  });
  await visitor.goto(stable);
  const dialog = visitor.getByRole('dialog', { name: 'Welcome', exact: true });
  await expect(dialog).toBeVisible();
  await expect(
    visitor.getByRole('button', { includeHidden: true, name: 'Skip welcome' }),
  ).toBeFocused();
  await visitor.keyboard.press('Enter');
  await expect(dialog).not.toBeVisible();
  await expect(
    visitor.getByRole('heading', { name: 'রহিম উদ্দিন', exact: true }),
  ).toBeVisible();
  await expect(visitor.locator('a[href="tel:+8801712345678"]')).toBeVisible();
  await expect(
    visitor.locator('a[href="mailto:hello%40example.test"]'),
  ).toBeVisible();
  await expect(
    visitor.getByRole('link', { name: 'Get directions' }),
  ).toHaveAttribute('href', /google\.com\/maps/);
  expect(
    await visitor
      .locator('meta[name="robots"]')
      .first()
      .getAttribute('content'),
  ).toContain('noindex');
  await expect(visitor.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    stable,
  );
  await expect(visitor).toHaveTitle('রহিম উদ্দিন');
  const json = await (
    await visitor.request.get(`/api/v1/public/cards/${card.publicId}`)
  ).text();
  for (const canary of [
    id,
    card.label,
    'hidden-canary',
    'sessionHash',
    'passwordHash',
    'workspaceId',
    'expectedRevision',
  ])
    expect(json).not.toContain(canary);
  const deniedPreview = await visitorContext.newPage();
  await deniedPreview.goto(`${origin}/dashboard/cards/${id}/preview`);
  await expect(deniedPreview).toHaveURL(/\/login\?next=/);
  await deniedPreview.close();
  const publicHtml = await visitor.content();
  expect(
    [id, card.label, process.env.VCARD_E2E_EMAIL!].some((value) =>
      publicHtml.includes(value),
    ),
  ).toBe(false);
  const links = visitor.getByRole('link', {
    name: 'Save my contact',
    exact: true,
  });
  await expect(links).toHaveCount(3);
  const vcfEvent = visitor.waitForEvent('download');
  await links.first().click();
  const vcf = await vcfEvent;
  expect(vcf.suggestedFilename()).toBe(`contact-${card.publicId}.vcf`);
  const bytes = await readFile((await vcf.path())!);
  const text = bytes.toString('utf8').replace(/\r\n[ \t]/g, '');
  expect(text).toContain('N:উদ্দিন;রহিম;;;');
  expect(text).toContain('ORG:Example\\, Inc\\;');
  expect(text).toContain('+8801712345678');
  expect(text).not.toContain('hidden-canary');
  await visitor
    .getByRole('button', {
      includeHidden: true,
      name: 'Share card',
      exact: true,
    })
    .click();
  await expect(
    visitor.getByText('Link copied.', { exact: true }),
  ).toBeVisible();
  expect(
    await visitor.evaluate(() => sessionStorage.getItem('fixture-copy')),
  ).toBe(stable);
  await visitor.evaluate(() => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async ({ url }: { url: string }) => {
        sessionStorage.setItem('fixture-native', url);
      },
    });
  });
  await visitor
    .getByRole('button', {
      includeHidden: true,
      name: 'Share card',
      exact: true,
    })
    .click();
  expect(
    await visitor.evaluate(() => sessionStorage.getItem('fixture-native')),
  ).toBe(stable);
  await visitor.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async () => {
          throw new Error('Unavailable fixture clipboard');
        },
      },
    });
  });
  await visitor
    .getByRole('button', {
      includeHidden: true,
      name: 'Copy link',
      exact: true,
    })
    .click();
  await expect(visitor.getByLabel('Shareable URL')).toHaveValue(stable);
  await visitor.reload();
  await expect(
    visitor.getByRole('heading', { name: 'রহিম উদ্দিন', exact: true }),
  ).toBeVisible();
  await expect(dialog).not.toBeVisible();
  for (const width of [320, 375, 390, 430, 768, 1280, 1440]) {
    await visitor.setViewportSize({ width, height: 900 });
    expect(
      await visitor.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    if (width === 320 || width === 1440)
      await visitor.screenshot({
        path: info.outputPath(`public-mvp-${width}.png`),
        fullPage: true,
      });
  }
  // A maximum-length unbroken custom label must fit the narrow floating CTA.
  card = await current(page, id);
  card.draft.professional.download.label = 'W'.repeat(80);
  card = await publish(page, await save(page, card, card.draft));
  await visitor.setViewportSize({ width: 320, height: 900 });
  await visitor.reload();
  await expect(
    visitor.getByRole('link', { name: 'W'.repeat(80), exact: true }),
  ).toHaveCount(3);
  expect(
    await visitor.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
  card.draft.professional.download.label = 'Save my contact';
  card = await publish(page, await save(page, card, card.draft));
  // Draft content never changes page/VCF/metadata until explicit publication.
  card = await current(page, id);
  card.draft.profile.displayName = 'Latest published নাম';
  card.draft.professional.welcome.policy = 'visit';
  card = await save(page, card, card.draft);
  await visitor.reload();
  await expect(
    visitor.getByRole('heading', { name: 'রহিম উদ্দিন', exact: true }),
  ).toBeVisible();
  card = await publish(page, card);
  await visitor.goto(stable);
  await expect(dialog).toBeVisible();
  await expect(dialog).not.toBeVisible({ timeout: 5000 });
  await expect(
    visitor.getByRole('heading', { name: 'Latest published নাম', exact: true }),
  ).toBeVisible();
  expect((await verifyPng(qrBytes, stable, false)).passed).toBe(true);
  expect(
    await (await visitor.request.get(`/q/${card.publicId}/contact.vcf`)).text(),
  ).toContain('FN:Latest published নাম');
  const noJsContext = await browser.newContext({ javaScriptEnabled: false });
  const noJs = await noJsContext.newPage();
  await noJs.goto(stable);
  await expect(
    noJs.getByRole('heading', { name: 'Latest published নাম', exact: true }),
  ).toBeVisible();
  await expect(noJs.getByRole('dialog')).not.toBeVisible();
  await expect(
    noJs.getByRole('link', { name: 'Save my contact', exact: true }),
  ).toHaveCount(3);
  expect((await noJs.request.get(`${stable}/contact.vcf`)).status()).toBe(200);
  await noJsContext.close();
  await visitor.reload();
  await expect(dialog).toBeVisible();
  await visitor.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  card.draft.professional.download.top = false;
  card.draft.professional.download.footer = false;
  card = await publish(page, await save(page, card, card.draft));
  card = cardSchema.parse(
    await (
      await mutation(
        page,
        `/cards/${id}/slug`,
        { expectedRevision: card.revision, slug: 'mvp-new' },
        'patch',
      )
    ).json(),
  );
  await visitor.emulateMedia({ reducedMotion: 'reduce' });
  await visitor.goto(`${origin}/v/mvp-original`);
  await expect(
    visitor.getByRole('heading', { name: 'Latest published নাম', exact: true }),
  ).toBeVisible();
  await expect(dialog).not.toBeVisible();
  await expect(
    visitor.getByRole('link', { name: 'Save my contact', exact: true }),
  ).toHaveCount(1);
  expect(
    (
      await visitor.request.get(`${origin}/v/mvp-original/contact.vcf`)
    ).status(),
  ).toBe(200);
  await visitor.emulateMedia({ reducedMotion: 'no-preference' });
  // Use a fresh referenced asset so an in-memory decoded image cannot mask
  // the real failure path in WebKit. Observe the actual failed image state.
  const imageCsrf = await (
    await page.request.get('/api/v1/auth/csrf', {
      headers: { 'X-Requested-With': 'vcard' },
    })
  ).json();
  const freshUpload = await page.request.post(
    '/api/v1/assets?purpose=welcome',
    {
      headers: {
        Origin: origin,
        'X-CSRF-Token': imageCsrf.token,
        'Content-Type': 'image/png',
      },
      data: await sharp({
        create: { width: 360, height: 220, channels: 3, background: '#226677' },
      })
        .png()
        .toBuffer(),
    },
  );
  expect(freshUpload.status()).toBe(201);
  const brokenAsset = (await freshUpload.json()).id as string;
  card.draft.professional.welcome.assetId = brokenAsset;
  card = await publish(page, await save(page, card, card.draft));
  let failedImageRequested = false;
  await visitor.route(
    `**/public/cards/${card.publicId}/assets/${brokenAsset}`,
    (route) => {
      failedImageRequested = true;
      return route.fulfill({
        status: 404,
        contentType: 'text/plain',
        body: 'Missing fixture image',
      });
    },
  );
  await visitor.goto(stable);
  await expect.poll(() => failedImageRequested).toBe(true);
  await expect
    .poll(() =>
      visitor
        .locator('.welcome-dialog img')
        .evaluate(
          (image: HTMLImageElement) =>
            image.complete && image.naturalWidth === 0,
        ),
    )
    .toBe(true);
  await expect(dialog).not.toBeVisible();
  await expect(
    visitor.getByRole('heading', { name: 'Latest published নাম', exact: true }),
  ).toBeVisible();
  card = cardSchema.parse(
    await (
      await mutation(page, `/cards/${id}/unpublish`, {
        expectedRevision: card.revision,
      })
    ).json(),
  );
  for (const path of [`/q/${card.publicId}`, '/v/mvp-original', '/v/mvp-new']) {
    await visitor.goto(origin + path);
    await expect(
      visitor.getByRole('heading', { name: 'Card unavailable', exact: true }),
    ).toBeVisible();
    expect(await visitor.content()).not.toContain('Latest published নাম');
    expect(
      (await visitor.request.get(origin + path + '/contact.vcf')).status(),
    ).toBe(404);
  }
  expect(
    (
      await visitor.request.get(
        `/api/v1/public/cards/${card.publicId}/assets/${assetId}`,
      )
    ).status(),
  ).toBe(404);
  expect(errors).toEqual([]);
  await visitorContext.close();
});
