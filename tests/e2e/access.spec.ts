import { expect, test, type Page } from '@playwright/test';
import {
  cardSchema,
  emptyTracking,
  policySchema,
  analyticsReportSchema,
} from '@vcard/contracts';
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
  return r;
}
async function settings(page: Page, id: string, extra: object = {}) {
  const p = policySchema.parse(
    await (await page.request.get(`/api/v1/cards/${id}/policy`)).json(),
  );
  return change(
    page,
    `/cards/${id}/policy`,
    {
      expectedRevision: p.revision,
      enabled: p.enabled,
      timezone: p.timezone,
      startsLocal: p.startsLocal,
      endsLocal: p.endsLocal,
      scanLimit: p.scanLimit,
      confirmLimitChange: true,
      passwordAction: 'keep',
      tracking: p.tracking,
      ...extra,
    },
    'patch',
  );
}
test('Phase 7 access gate, final QR grant, revocation and isolated consent tracking work across mobile widths', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/login');
  await page.getByLabel('Email address').fill(process.env.VCARD_E2E_EMAIL!);
  await page
    .getByLabel('Password', { exact: true })
    .fill(process.env.VCARD_E2E_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL('/dashboard');
  let card = cardSchema.parse(
    await (await change(page, '/cards', { label: 'Access fixture' })).json(),
  );
  card.draft.profile.displayName = 'Protected browser contact';
  card = cardSchema.parse(
    await (
      await change(
        page,
        `/cards/${card.id}/draft`,
        {
          expectedRevision: card.revision,
          label: card.label,
          draft: card.draft,
        },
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
  card = cardSchema.parse(
    await (
      await change(
        page,
        `/cards/${card.id}/slug`,
        { expectedRevision: card.revision, slug: 'access-fixture' },
        'patch',
      )
    ).json(),
  );
  await page.goto(`/dashboard/cards/${card.id}/access`);
  await expect(
    page.getByRole('heading', { name: 'Access & tracking' }),
  ).toBeVisible();
  for (const width of [320, 375, 390, 430, 768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    if (width === 320)
      await page.screenshot({
        caret: 'initial',
        path: info.outputPath('access-settings-320.png'),
        fullPage: true,
      });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.getByLabel('Password protection').selectOption('set');
  await page
    .getByLabel('New card password')
    .fill('browser access fixture password');
  await page.getByLabel('Total accepted QR visits').fill('1');
  await page.getByLabel('Confirm limit change').check();
  await page
    .getByRole('button', { name: 'Save access settings', exact: true })
    .click();
  await expect(page.getByRole('status')).toContainText('Access settings saved');
  await page.screenshot({
    caret: 'initial',
    path: info.outputPath('access-settings-1440.png'),
    fullPage: true,
  });
  const options = {
    userAgent:
      'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36',
    viewport: { width: 390, height: 844 },
  };
  const visitor = await browser.newContext(options),
    v = await visitor.newPage();
  v.on('pageerror', (e) => errors.push(e.message));
  let providerRequests: string[] = [];
  let failProviders = false;
  await visitor.route('https://**/*', async (route) => {
    providerRequests.push(route.request().url());
    if (failProviders) await route.abort();
    else
      await route.fulfill({
        contentType: 'text/javascript',
        body: 'window.mockProvider=true;try{parent.document.body.innerText;window.parentAccessible=true}catch{window.parentAccessible=false}',
      });
  });
  await v.goto(`/q/${card.publicId}`);
  await expect(
    v.getByRole('heading', { name: 'Protected card' }),
  ).toBeVisible();
  expect(await v.title()).not.toContain('Protected browser contact');
  expect(await v.content()).not.toContain('Protected browser contact');
  expect(
    (await v.request.get(`/q/${card.publicId}/contact.vcf`)).status(),
  ).toBe(401);
  expect(
    (await v.request.get(`/api/v1/public/aliases/access-fixture`)).status(),
  ).toBe(401);
  for (const width of [320, 375, 390, 430, 768, 1280, 1440]) {
    await v.setViewportSize({ width, height: 900 });
    if (width === 320)
      await v.screenshot({
        caret: 'initial',
        path: info.outputPath('access-gate-320.png'),
        fullPage: true,
      });
    expect(
      await v.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await v.setViewportSize({ width: 390, height: 844 });
  await v.getByLabel('Card password').fill('wrong');
  await v.getByLabel('Card password').press('Enter');
  await expect(
    v.getByText('Unable to unlock this card.', { exact: true }),
  ).toContainText('Unable to unlock');
  await v.getByLabel('Card password').fill('browser access fixture password');
  await v.getByRole('button', { name: 'Unlock card', exact: true }).click();
  await expect(
    v.getByRole('heading', { name: 'Protected browser contact', exact: true }),
  ).toBeVisible();
  expect(
    (await v.request.get(`/q/${card.publicId}/contact.vcf`)).status(),
  ).toBe(200);
  await v.reload();
  await expect(
    v.getByRole('heading', { name: 'Protected browser contact', exact: true }),
  ).toBeVisible();
  await v.goto('/v/access-fixture');
  await expect(
    v.getByRole('heading', { name: 'Protected browser contact', exact: true }),
  ).toBeVisible();
  const outsider = await browser.newContext(options),
    outside = await outsider.newPage();
  await outside.goto('/v/access-fixture');
  await expect(
    outside.getByText('This card’s visit allowance has been reached.'),
  ).toBeVisible();
  expect(await outside.content()).not.toContain('Protected browser contact');
  expect(
    policySchema.parse(
      await (await page.request.get(`/api/v1/cards/${card.id}/policy`)).json(),
    ).scanCount,
  ).toBe(1);
  await settings(page, card.id, {
    passwordAction: 'set',
    password: 'replacement browser password',
  });
  await v.reload();
  await expect(
    v.getByText('This card’s visit allowance has been reached.'),
  ).toBeVisible();
  await settings(page, card.id, {
    passwordAction: 'remove',
    scanLimit: null,
    tracking: {
      ...emptyTracking(),
      ga4: { enabled: true, id: 'G-TEST123' },
      meta: { enabled: true, id: '1234567890' },
      gtm: { enabled: true, id: 'GTM-TEST123', trusted: true },
      trackClicks: true,
    },
  });
  await v.goto(`/q/${card.publicId}`);
  await expect(
    v.getByRole('heading', { name: 'Protected browser contact', exact: true }),
  ).toBeVisible();
  await expect(
    v.getByRole('button', { name: 'Allow optional analytics' }),
  ).toBeVisible();
  expect(providerRequests).toHaveLength(0);
  expect(
    (await v.request.get(`/q/${card.publicId}/tracking-frame`)).status(),
  ).toBe(403);
  await v.getByRole('button', { name: 'Decline optional analytics' }).click();
  await expect(v.getByText('Optional analytics declined.')).toBeVisible();
  await v.reload();
  await expect(v.getByText('Optional analytics declined.')).toBeVisible();
  expect(providerRequests).toHaveLength(0);
  await v.getByRole('button', { name: 'Allow optional analytics' }).click();
  await expect(
    v.getByText('Optional analytics allowed for this card session.'),
  ).toBeVisible();
  await expect.poll(() => providerRequests.length).toBe(3);
  expect(providerRequests.sort()).toEqual(
    [
      'https://connect.facebook.net/en_US/fbevents.js',
      'https://www.googletagmanager.com/gtag/js?id=G-TEST123',
      'https://www.googletagmanager.com/gtm.js?id=GTM-TEST123',
    ].sort(),
  );
  const frame = v.frames().find((f) => f.url().endsWith('/tracking-frame'))!;
  await expect
    .poll(() =>
      frame.evaluate(
        () => !!(window as unknown as { mockProvider?: boolean }).mockProvider,
      ),
    )
    .toBe(true);
  expect(
    await frame.evaluate(
      () =>
        (window as unknown as { parentAccessible?: boolean }).parentAccessible,
    ),
  ).toBe(false);
  await expect(v.locator('iframe')).toHaveAttribute('sandbox', 'allow-scripts');
  const frameResponse = await v.request.get(
    `/q/${card.publicId}/tracking-frame`,
  );
  expect(frameResponse.headers()['x-frame-options']).toBe('SAMEORIGIN');
  expect(frameResponse.headers()['content-security-policy']).toContain(
    "frame-ancestors 'self'",
  );
  expect(await frameResponse.text()).not.toContain('Protected browser contact');
  expect(frameResponse.headers()['content-security-policy']).toContain(
    'sandbox allow-scripts',
  );
  const directFrame = await visitor.newPage();
  await directFrame.goto(`/q/${card.publicId}/tracking-frame`);
  expect(
    await directFrame.evaluate(() => {
      try {
        return document.cookie === '__impossible__';
      } catch {
        return true;
      }
    }),
  ).toBe(true);
  await directFrame.close();

  const before = analyticsReportSchema.parse(
    await (await page.request.get(`/api/v1/analytics/cards/${card.id}`)).json(),
  ).totals;
  await v.getByRole('button', { name: 'Withdraw analytics consent' }).click();
  await expect(v.locator('iframe')).toHaveCount(0);
  failProviders = true;
  providerRequests = [];
  await v.getByRole('button', { name: 'Allow optional analytics' }).click();
  await expect.poll(() => providerRequests.length).toBe(3);
  await expect(
    v.getByRole('heading', { name: 'Protected browser contact', exact: true }),
  ).toBeVisible();
  expect(
    (await v.request.get(`/q/${card.publicId}/contact.vcf`)).status(),
  ).toBe(200);
  const after = analyticsReportSchema.parse(
    await (await page.request.get(`/api/v1/analytics/cards/${card.id}`)).json(),
  ).totals;
  expect(after.pageViews).toBe(before.pageViews);
  await settings(page, card.id, {
    startsLocal: '2099-01-01T00:00',
    timezone: 'Asia/Dhaka',
  });
  await v.reload();
  await expect(v.getByText('This card is not available yet.')).toBeVisible();
  expect(
    (await v.request.get(`/q/${card.publicId}/contact.vcf`)).status(),
  ).toBe(403);
  await page.goto(`/dashboard/cards/${card.id}/preview`);
  await expect(
    page.getByRole('heading', {
      name: 'Protected browser contact',
      exact: true,
    }),
  ).toBeVisible();
  expect(errors).toEqual([]);
  await visitor.close();
  await outsider.close();
});
