import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import axe from 'axe-core';
const origin = 'http://127.0.0.1:3100';
test('public storefront, extension-decorated hydration, signup and separate customer workspaces', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const consoleErrors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });
  await page.addInitScript(() => {
    const decorate = () => {
      if (!document.documentElement) return false;
      document.documentElement.setAttribute('crxlauncher', '');
      document.documentElement.setAttribute('crxlauncher-bridged', '');
      return true;
    };
    if (!decorate()) {
      const observer = new MutationObserver(() => {
        if (decorate()) observer.disconnect();
      });
      observer.observe(document, { childList: true });
    }
  });
  const scan = async (view: Page, label: string) => {
    await view.evaluate(axe.source);
    const report = await view.evaluate(async () => {
      const a = (window as unknown as { axe: typeof axe }).axe;
      const r = await a.run(
        { exclude: [['nextjs-portal']] },
        {
          runOnly: {
            type: 'tag',
            values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
          },
        },
      );
      return r.violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        nodes: v.nodes.map((n) => ({
          target: n.target,
          summary: n.failureSummary,
        })),
      }));
    });
    await info.attach(label, {
      body: JSON.stringify(report),
      contentType: 'application/json',
    });
    expect(report, label).toEqual([]);
  };
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    'Make an introduction.',
  );
  await expect(page.locator('html')).toHaveAttribute('crxlauncher', '');
  for (const width of [320, 375, 390, 430, 768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const box = await page
      .getByRole('link', { name: 'Get started', exact: true })
      .boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    if (width === 390 || width === 1440) {
      await scan(page, 'storefront-' + width);
      await page.screenshot({
        path: info.outputPath('storefront-' + width + '.png'),
        fullPage: true,
      });
    }
  }
  await page.getByRole('link', { name: 'Get started', exact: true }).click();
  await expect(page).toHaveURL('/register');
  await expect(
    page.getByRole('button', { name: 'Create account', exact: true }),
  ).toBeEnabled();
  await scan(page, 'registration');
  const password = 'Generated storefront fixture password',
    firstEmail = `store-${randomUUID()}@example.test`;
  async function fillSignup(view: Page, email: string, name: string) {
    await view.getByLabel('Your name', { exact: true }).fill(name);
    await view.getByLabel('Email address', { exact: true }).fill(email);
    await view
      .getByLabel('Workspace name', { exact: true })
      .fill(name + ' workspace');
    await view.getByLabel('Password', { exact: true }).fill(password);
    await view.getByLabel('Confirm password', { exact: true }).fill(password);
  }
  await fillSignup(page, firstEmail, 'First customer');
  await page
    .getByLabel('Confirm password', { exact: true })
    .fill('Different fixture password');
  await page
    .getByRole('button', { name: 'Create account', exact: true })
    .click();
  await expect(
    page
      .getByRole('form', { name: 'Create account', exact: true })
      .getByRole('alert'),
  ).toContainText('Passwords do not match');
  await page.getByLabel('Confirm password', { exact: true }).fill(password);
  await page
    .getByRole('button', { name: 'Create account', exact: true })
    .click();
  await expect(page).toHaveURL('/dashboard');
  await expect(
    page.getByRole('heading', { name: 'Welcome, First customer', exact: true }),
  ).toBeVisible();
  await page.goto('/dashboard/cards/new');
  await page
    .getByLabel('Internal card name')
    .fill('First customer private card');
  await page.getByRole('button', { name: 'Create card', exact: true }).click();
  await page.waitForURL(/\/edit$/);
  const id = new URL(page.url()).pathname.split('/')[3]!;
  await page
    .getByLabel('Display name', { exact: true })
    .fill('First customer contact');
  await expect
    .poll(async () => {
      const r = await page.request.get(`/api/v1/cards/${id}`);
      return r.ok() ? (await r.json()).draft.profile.displayName : '';
    })
    .toBe('First customer contact');
  const revision = (
    await (await page.request.get(`/api/v1/cards/${id}`)).json()
  ).revision;
  const csrf = await (
    await page.request.get('/api/v1/auth/csrf', {
      headers: { 'X-Requested-With': 'vcard' },
    })
  ).json();
  const published = await page.request.post(`/api/v1/cards/${id}/publish`, {
    headers: { Origin: origin, 'X-CSRF-Token': csrf.token },
    data: { expectedRevision: revision },
  });
  expect(published.status()).toBe(200);
  const card = await published.json();
  const second = await browser.newContext({ baseURL: origin });
  const other = await second.newPage();
  other.on('pageerror', (e) => errors.push(e.message));
  await other.goto('/register');
  await fillSignup(
    other,
    `second-${randomUUID()}@example.test`,
    'Second customer',
  );
  await other
    .getByRole('button', { name: 'Create account', exact: true })
    .click();
  await expect(other).toHaveURL('/dashboard');
  await expect(
    other.getByRole('heading', {
      name: 'Welcome, Second customer',
      exact: true,
    }),
  ).toBeVisible();
  expect((await other.request.get('/api/v1/cards')).status()).toBe(200);
  expect(
    (await (await other.request.get('/api/v1/cards')).json()).items,
  ).toHaveLength(0);
  expect((await other.request.get('/api/v1/cards/' + id)).status()).toBe(404);
  await other.goto('/q/' + card.publicId);
  await expect(
    other
      .getByRole('heading', { name: 'First customer contact', exact: true })
      .first(),
  ).toBeVisible();
  await page.goto('/dashboard');
  await page
    .getByRole('button', { name: 'Sign out', exact: true })
    .first()
    .click();
  await expect(page).toHaveURL('/login');
  await page.getByLabel('Email address').fill(firstEmail);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL('/dashboard');
  await expect(
    page.getByRole('heading', { name: 'Welcome, First customer', exact: true }),
  ).toBeVisible();
  expect((await page.request.get('/api/v1/cards/' + id)).status()).toBe(200);
  await second.close();
  expect(errors).toEqual([]);
  expect(
    consoleErrors.filter((e) => /hydrat|server rendered|didn't match/i.test(e)),
  ).toEqual([]);
});
