import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { cardSchema, analyticsReportSchema, type Card } from '@vcard/contracts';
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
  const result = await page.request[method](`/api/v1${path}`, {
    headers: { Origin: origin, 'X-CSRF-Token': csrf.token },
    data,
  });
  expect(result.ok()).toBe(true);
  return result;
}
async function report(page: Page, id?: string) {
  return analyticsReportSchema.parse(
    await (
      await page.request.get(
        `/api/v1/analytics/${id ? `cards/${id}` : 'overview'}`,
      )
    ).json(),
  );
}
async function published(page: Page): Promise<Card> {
  let card = cardSchema.parse(
    await (await change(page, '/cards', { label: 'Analytics fixture' })).json(),
  );
  const d = card.draft;
  d.profile.displayName = 'Analytics fixture';
  d.contacts = [
    {
      id: randomUUID(),
      kind: 'website',
      label: 'Portfolio',
      value: 'https://example.test',
      visible: true,
    },
    {
      id: randomUUID(),
      kind: 'phone',
      label: 'Call',
      value: '+15550100200',
      visible: true,
    },
    {
      id: randomUUID(),
      kind: 'email',
      label: 'Email',
      value: 'hello@example.test',
      visible: true,
    },
  ];
  Object.assign(d.professional.location, {
    mode: 'full',
    street: 'Test road',
    city: 'ঢাকা',
    country: 'Bangladesh',
    showMap: true,
  });
  d.professional.social.links = [
    {
      id: randomUUID(),
      platform: 'GitHub',
      value: 'example',
      label: 'Code',
      visible: true,
    },
  ];
  d.professional.actions = [
    {
      id: randomUUID(),
      kind: 'custom',
      label: 'Book a meeting',
      url: 'https://example.test/book',
      contactId: null,
      visible: true,
    },
  ];
  card = cardSchema.parse(
    await (
      await change(
        page,
        `/cards/${card.id}/draft`,
        { label: card.label, draft: d, expectedRevision: card.revision },
        'patch',
      )
    ).json(),
  );
  card = cardSchema.parse(
    await (
      await change(page, `/cards/${card.id}/publish`, {
        expectedRevision: card.revision,
      })
    ).json(),
  );
  return cardSchema.parse(
    await (
      await change(
        page,
        `/cards/${card.id}/slug`,
        { expectedRevision: card.revision, slug: 'analytics-fixture' },
        'patch',
      )
    ).json(),
  );
}
test('native analytics reconciles visible visits and intent, excludes previews and stays responsive in the UniSoft theme', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/login?next=%2Fdashboard%2Fanalytics');
  await expect(page.getByLabel('Email address')).toBeEnabled();
  await page.setViewportSize({ width: 390, height: 900 });
  await page.screenshot({
    path: info.outputPath('unisoft-login-390.png'),
    fullPage: true,
  });
  await page.getByLabel('Email address').fill(process.env.VCARD_E2E_EMAIL!);
  await page
    .getByLabel('Password', { exact: true })
    .fill(process.env.VCARD_E2E_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL('/dashboard/analytics');
  await expect(
    page.getByRole('heading', { name: 'No activity in this period' }),
  ).toBeVisible();
  const card = await published(page);
  const context = await browser.newContext({
    userAgent:
      'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36',
    viewport: { width: 390, height: 844 },
  });
  // Keep intent clicks inside the fixture; no OS contact app or external provider is invoked.
  await context.addInitScript(() =>
    document.addEventListener(
      'click',
      (event) => {
        if (
          event.target instanceof Element &&
          event.target.closest('a[data-analytics-action]')
        )
          event.preventDefault();
      },
      { capture: true },
    ),
  );
  const visitor = await context.newPage();
  visitor.on('pageerror', (e) => errors.push(e.message));
  const bodies: string[] = [];
  visitor.on('request', (request) => {
    if (/\/(visit|events)$/.test(new URL(request.url()).pathname))
      bodies.push(request.postData() ?? '');
  });
  await visitor.goto(card.stableUrl);
  await expect.poll(async () => (await report(page)).totals.pageViews).toBe(1);
  await visitor.reload();
  await visitor.goto(`${origin}/v/analytics-fixture`);
  await expect(
    visitor.getByRole('heading', { name: 'Analytics fixture', exact: true }),
  ).toBeVisible();
  expect((await report(page)).totals.qrVisits).toBe(1);
  expect((await report(page)).totals.pageViews).toBe(1);
  for (const link of [
    'Portfolio',
    'Call',
    'Email',
    'Code',
    'Get directions',
    'Book a meeting',
  ]) {
    await visitor
      .getByRole('link', {
        name: link,
        exact: link === 'Code' || link === 'Book a meeting',
      })
      .click();
  }
  await expect.poll(async () => (await report(page)).totals.clicks).toBe(6);
  const downloaded = visitor.waitForEvent('download');
  await visitor
    .getByRole('link', { name: 'Save contact', exact: true })
    .first()
    .click();
  await downloaded;
  await expect.poll(async () => (await report(page)).totals.downloads).toBe(1);
  const anonymousCookie = (await context.cookies()).find(
    (v) => v.name === 'vcard_visitor',
  );
  expect(anonymousCookie?.httpOnly).toBe(true);
  expect(
    await visitor.evaluate(() => document.cookie.includes('vcard_visitor')),
  ).toBe(false);
  const directContext = await browser.newContext({
    userAgent: 'Mozilla/5.0 Firefox/140.0 (Windows NT 10.0)',
  });
  const direct = await directContext.newPage();
  await direct.goto(`${origin}/v/analytics-fixture`);
  await expect.poll(async () => (await report(page)).totals.pageViews).toBe(2);
  const measured = await report(page);
  expect(measured.totals).toEqual({
    pageViews: 2,
    qrVisits: 1,
    uniqueVisitors: 2,
    downloads: 1,
    clicks: 6,
  });
  expect(measured.devices.reduce((sum, item) => sum + item.count, 0)).toBe(
    measured.totals.pageViews,
  );
  expect(
    measured.devices.every((item) =>
      ['Mobile', 'Desktop', 'Tablet', 'Unknown'].includes(item.label),
    ),
  ).toBe(true);
  await page.goto(card.stableUrl);
  await expect.poll(async () => (await report(page)).totals.pageViews).toBe(3);
  await page.goto(`/dashboard/cards/${card.id}/preview`);
  await page.goto('/dashboard/analytics');
  expect((await report(page)).totals).toEqual({
    ...measured.totals,
    pageViews: 3,
    qrVisits: 2,
    uniqueVisitors: 3,
  });
  await page.getByLabel('Report timezone').fill('UTC');
  await page.getByLabel('Group by').selectOption('week');
  await page.getByRole('button', { name: 'Apply analytics filters' }).click();
  await expect(page).toHaveURL(/timezone=UTC/);
  await expect(
    page.getByRole('img', { name: 'Accepted page views by week' }),
  ).toBeVisible();
  await page.getByText('View accessible trend table', { exact: true }).click();
  for (const width of [320, 375, 390, 430, 768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    await page.getByRole('region', { name: 'Analytics trend data' }).focus();
    await page.keyboard.press('ArrowRight');
    if (width === 320 || width === 1440)
      await page.screenshot({
        path: info.outputPath(`unisoft-analytics-${width}.png`),
        fullPage: true,
      });
  }
  const csvEvent = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download analytics CSV' }).click();
  const csv = await csvEvent;
  expect(csv.suggestedFilename()).toBe('card-analytics.csv');
  const bytes = await readFile((await csv.path())!);
  expect(bytes.toString()).toContain('pageViews');
  expect(bytes.toString()).not.toContain('visitorKey');
  await page.goto(`/dashboard/cards/${card.id}/analytics`);
  await expect(
    page.getByRole('heading', {
      name: 'Analytics fixture · Analytics',
      exact: true,
    }),
  ).toBeVisible();
  await page.goto('/dashboard/cards');
  await expect(
    page.getByText('3 views · 2 QR landings · 1 contact requests', {
      exact: true,
    }),
  ).toBeVisible();
  await page.goto('/dashboard/analytics');
  page.once('dialog', (d) => d.dismiss());
  await page
    .getByRole('button', { name: 'Reset analytics', exact: true })
    .click();
  expect((await report(page)).totals.pageViews).toBe(2);
  page.once('dialog', (d) => d.accept());
  await page
    .getByRole('button', { name: 'Reset analytics', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'No activity in this period' }),
  ).toBeVisible();
  expect(
    (
      await visitor.request.get(
        `${origin}/api/v1/public/cards/${card.publicId}`,
      )
    ).status(),
  ).toBe(200);
  for (const body of bodies) {
    expect(
      body.includes('hello@example.test') ||
        body.includes('example.test/book') ||
        body.includes('+15550100200') ||
        body.includes('"count"'),
    ).toBe(false);
  }
  await visitor.goto(`${origin}/privacy`);
  await expect(
    visitor.getByRole('heading', { name: 'Privacy and your digital cards' }),
  ).toBeVisible();
  expect(errors).toEqual([]);
  await context.close();
  await directContext.close();
});
