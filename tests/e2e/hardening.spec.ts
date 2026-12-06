import { mkdir, writeFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import axe from 'axe-core';
import sharp from 'sharp';
declare global {
  interface Window {
    axe: typeof axe;
    qualityMetrics: { lcp: number; cls: number };
  }
}
import { cardSchema } from '@vcard/contracts';
const origin = 'http://127.0.0.1:3100';
async function change(
  page: Page,
  path: string,
  data: object,
  method: 'post' | 'patch' = 'post',
) {
  const csrf = await (
    await page.request.get('/api/v1/auth/csrf', {
      headers: { 'X-Requested-With': 'vcard' },
    })
  ).json();
  const r = await page.request[method](`/api/v1${path}`, {
    headers: { Origin: origin, 'X-CSRF-Token': csrf.token },
    data,
  });
  expect(r.ok(), await r.text()).toBe(true);
  return r.json();
}
test('Phase 9 accessibility, professional icons, responsive navigation and recovery', async ({
  page,
  browser,
  browserName,
}, info) => {
  test.setTimeout(240000);
  const errors: string[] = [],
    reports: object[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const inspect = async (view: Page, label: string) => {
    await view.evaluate(axe.source);
    const report = await view.evaluate(async () => {
      const engine = window.axe;
      const r = await engine.run(
        { exclude: [['nextjs-portal']] },
        {
          runOnly: {
            type: 'tag',
            values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
          },
        },
      );
      return {
        violations: r.violations.map((v) => ({
          id: v.id,
          impact: v.impact,
          nodes: v.nodes.map((n) => ({
            target: n.target,
            summary: n.failureSummary,
          })),
        })),
        incomplete: r.incomplete.map((v) => ({
          id: v.id,
          nodes: v.nodes.length,
        })),
        passes: r.passes.length,
      };
    });
    reports.push({ label, ...report });
    await mkdir(info.outputDir, { recursive: true });
    await writeFile(
      info.outputPath('accessibility.json'),
      JSON.stringify(reports, null, 2),
    );
    await info.attach(`a11y-${label}`, {
      body: JSON.stringify(report, null, 2),
      contentType: 'application/json',
    });
    expect(report.violations, label).toEqual([]);
  };
  await page.goto('/login');
  await expect(
    page.getByRole('button', { name: 'Sign in', exact: true }),
  ).toBeEnabled();
  await inspect(page, 'login');
  expect(
    (await page.request.get('/icon.svg')).headers()['content-type'],
  ).toContain('image/svg+xml');
  await page.getByLabel('Email address').fill(process.env.VCARD_E2E_EMAIL!);
  await page
    .getByLabel('Password', { exact: true })
    .fill(process.env.VCARD_E2E_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL('/dashboard');
  let card = cardSchema.parse(
    await change(page, '/cards', { label: 'Quality fixture' }),
  );
  card.draft.profile.displayName = 'Professional quality card';
  card.draft.professional.firstName = 'ঢাকা';
  card.draft.summary =
    'A representative public card with optimized local images, contact actions and Unicode content.';
  const csrf = await (
    await page.request.get('/api/v1/auth/csrf', {
      headers: { 'X-Requested-With': 'vcard' },
    })
  ).json();
  const image = await sharp({
    create: { width: 1280, height: 720, channels: 3, background: '#285cbd' },
  })
    .composite([
      {
        input: Buffer.from(
          '<svg width="1280" height="720"><circle cx="950" cy="350" r="330" fill="#6642cc"/><path d="M0 500L1280 200V720H0" fill="#1469c5"/></svg>',
        ),
      },
    ])
    .png()
    .toBuffer();
  const upload = await page.request.post('/api/v1/assets?purpose=cover', {
    headers: {
      Origin: origin,
      'X-CSRF-Token': csrf.token,
      'Content-Type': 'image/png',
    },
    data: image,
  });
  expect(upload.status()).toBe(201);
  const asset = (await upload.json()).id as string;
  card.draft.professional.media.avatar = asset;
  card.draft.professional.media.cover = asset;

  card = cardSchema.parse(
    await change(
      page,
      `/cards/${card.id}/draft`,
      { expectedRevision: card.revision, label: card.label, draft: card.draft },
      'patch',
    ),
  );
  card = cardSchema.parse(
    await change(page, `/cards/${card.id}/publish`, {
      expectedRevision: card.revision,
    }),
  );
  const paths = [
    '/dashboard',
    '/dashboard/cards',
    '/dashboard/folders',
    '/dashboard/templates',
    '/dashboard/media',
    '/dashboard/import',
    '/dashboard/domains',
    '/dashboard/analytics',
    '/dashboard/settings',
    '/dashboard/security',
    `/dashboard/cards/${card.id}/edit`,
    `/dashboard/cards/${card.id}/qr`,
    `/dashboard/cards/${card.id}/access`,
  ];
  for (const path of paths) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    // The QR screen starts a debounced CSRF/preview request after hydration.
    // Inspect its loaded state before navigating away; WebKit can report a
    // document-teardown fetch cancellation as an access-control page error.
    if (path.endsWith('/qr'))
      await expect(
        page.getByText('Decode verified', { exact: true }),
      ).toBeVisible();
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      if (width === 390)
        await page
          .locator('.mobile-menu')
          .evaluate((e) => e.setAttribute('open', ''));
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        path,
      ).toBe(true);
      await inspect(page, `${path.split('/').at(-1)}-${width}`);
    }
  }
  await page.goto('/dashboard/folders');
  await expect(
    page.getByRole('button', { name: 'Create folder', exact: true }),
  ).toBeEnabled();
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let intercepted = false;
  await page.route('**/api/v1/folders?**', async (route) => {
    intercepted = true;
    await held;
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({
        error: {
          code: 'DEPENDENCY_UNAVAILABLE',
          message: 'Temporarily unavailable. Retry search.',
        },
        requestId: '12345678-1234-4234-8234-123456789abc',
      }),
    });
  });
  await page.getByLabel('Search folders', { exact: true }).fill('Retain query');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect.poll(() => intercepted).toBe(true);
  await expect(
    page.getByRole('button', { name: 'Search', exact: true }),
  ).toBeDisabled();
  await expect(page.getByRole('status')).toHaveText('Working…');
  release();
  await expect(page.getByRole('status')).toHaveText(
    'Temporarily unavailable. Retry search.',
  );
  await expect(page.getByLabel('Search folders', { exact: true })).toHaveValue(
    'Retain query',
  );
  await page.unroute('**/api/v1/folders?**');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Search', exact: true }),
  ).toBeEnabled();
  await page.goto('/dashboard');
  await expect(page.locator('.desktop-nav .nav-icon svg')).toHaveCount(10);
  await page.screenshot({
    path: info.outputPath('navigation-1440.png'),
    fullPage: true,
    caret: 'initial',
  });
  await page.setViewportSize({ width: 390, height: 900 });
  await page.locator('.mobile-menu summary').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.mobile-menu nav')).toBeVisible();
  await page.screenshot({
    path: info.outputPath('navigation-390.png'),
    fullPage: true,
    caret: 'initial',
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(
    await page
      .locator('.button-primary')
      .first()
      .evaluate((e) => getComputedStyle(e).transitionDuration),
  ).toBe('0s');
  const context = await browser.newContext({
    reducedMotion: 'reduce',
    viewport: { width: 390, height: 844 },
  });
  const visitor = await context.newPage();
  await visitor.addInitScript(() => {
    const metrics = { lcp: 0, cls: 0 };
    window.qualityMetrics = metrics;
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) metrics.lcp = entry.startTime;
      }).observe({ type: 'largest-contentful-paint', buffered: true });
    } catch {
      /* Unsupported engine: measurement is explicitly Chromium only. */
    }
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const item = entry as PerformanceEntry & {
            value: number;
            hadRecentInput: boolean;
          };
          if (!item.hadRecentInput) metrics.cls += item.value;
        }
      }).observe({ type: 'layout-shift', buffered: true });
    } catch {
      /* Unsupported engine. */
    }
  });
  const cdp =
    browserName === 'chromium' ? await context.newCDPSession(visitor) : null;
  if (cdp) {
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 150,
      downloadThroughput: 1600000 / 8,
      uploadThroughput: 750000 / 8,
    });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  }
  await visitor.goto(`/q/${card.publicId}`);
  await expect(
    visitor.getByRole('heading', {
      name: 'Professional quality card',
      exact: true,
    }),
  ).toBeVisible();
  await expect(visitor.locator('.vcard-cover')).toBeVisible();
  await expect
    .poll(() =>
      visitor
        .locator('.vcard-cover')
        .evaluate(
          (e) =>
            (e as HTMLImageElement).complete &&
            (e as HTMLImageElement).naturalWidth > 0,
        ),
    )
    .toBe(true);
  if (cdp) {
    await expect
      .poll(() =>
        visitor.evaluate(
          () =>
            (window as Window & { qualityMetrics: { lcp: number } })
              .qualityMetrics.lcp,
        ),
      )
      .toBeGreaterThan(0);
    const metrics = await visitor.evaluate(() => {
      const nav = performance.getEntriesByType(
        'navigation',
      )[0] as PerformanceNavigationTiming;
      return {
        ...(window as Window & { qualityMetrics: { lcp: number; cls: number } })
          .qualityMetrics,
        ttfb: nav.responseStart - nav.requestStart,
        transferredBytes: performance
          .getEntriesByType('resource')
          .reduce(
            (n, r) => n + (r as PerformanceResourceTiming).transferSize,
            0,
          ),
      };
    });
    await writeFile(
      info.outputPath('mobile-performance.json'),
      JSON.stringify(
        {
          profile:
            'development server, warm route compilation, cold browser cache, 390x844, 1.6Mbps down/750Kbps up/150ms latency/4x CPU, single sample',
          ...metrics,
          productionValidated: false,
        },
        null,
        2,
      ),
    );
    await info.attach('mobile-performance', {
      body: JSON.stringify(
        {
          profile:
            'Next development server, warm route compilation, cold browser cache, 390x844, 1.6 Mbps down/750 Kbps up/150ms latency/4x CPU; local disposable data; one sample',
          ...metrics,
          targets: { lcp: 2500, cls: 0.1, ttfb: 800 },
          productionValidated: false,
        },
        null,
        2,
      ),
      contentType: 'application/json',
    });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
  }
  await inspect(visitor, 'public-mobile');
  card = cardSchema.parse(
    await change(
      page,
      `/cards/${card.id}/slug`,
      { expectedRevision: card.revision, slug: 'quality-contacts' },
      'patch',
    ),
  );
  const downloads = async () =>
    (await (await page.request.get('/api/v1/analytics/overview')).json()).totals
      .downloads as number;
  const before = await downloads();
  const regularAgent =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36';
  for (const url of [
    `/q/${card.publicId}/contact.vcf`,
    '/v/quality-contacts/contact.vcf',
    `/api/v1/public/cards/${card.publicId}/contact.vcf`,
  ]) {
    const head = await visitor.request.head(url, {
      headers: { 'User-Agent': regularAgent },
    });
    expect(head.status()).toBe(200);
    expect((await head.body()).length).toBe(0);
  }
  expect(await downloads()).toBe(before);
  const file = await visitor.request.get(`/q/${card.publicId}/contact.vcf`, {
    headers: { 'User-Agent': regularAgent },
  });
  expect(file.status()).toBe(200);
  expect(await file.text()).toContain('BEGIN:VCARD');
  expect(await downloads()).toBe(before + 1);

  await visitor.goto('/privacy');
  await expect(visitor.getByRole('heading', { level: 1 })).toBeVisible();
  await inspect(visitor, 'privacy-mobile');
  await context.close();
  await info.attach('accessibility-summary', {
    body: JSON.stringify(reports, null, 2),
    contentType: 'application/json',
  });
  expect(errors).toEqual([]);
});
