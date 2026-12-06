import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';

test('owner settings, session rotation, security history, responsive keyboard navigation and logout', async ({
  page,
  browser,
  browserName,
}, testInfo) => {
  const email = process.env.VCARD_E2E_EMAIL;
  const password = process.env.VCARD_E2E_PASSWORD;
  if (!email || !password)
    throw new Error('Use npm run test:e2e to create isolated fixtures.');
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (
      ['error', 'warning'].includes(message.type()) &&
      /hydration|hydrated but|Content Security Policy|Refused to execute/i.test(
        message.text(),
      )
    )
      errors.push(message.text());
  });
  await page.goto('/login?next=https://evil.example');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('incorrect');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(
    page.getByRole('form', { name: 'Account sign in' }).getByRole('alert'),
  ).toContainText('Email or password is incorrect.');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL('/dashboard');
  await expect(
    page.getByRole('heading', { name: 'Your next connection starts here' }),
  ).toBeVisible();
  const session = (await page.context().cookies()).find(
    (cookie) => cookie.name === 'vcard_session',
  );
  expect(session?.httpOnly).toBe(true);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  await expect(page.getByRole('link', { name: /qr|billing/i })).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: 'Domains', exact: true }),
  ).toBeVisible();
  for (const route of [
    '/dashboard',
    '/dashboard/settings',
    '/dashboard/security',
  ]) {
    for (const width of [320, 375, 390, 430, 768, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(route);
      await expect(
        page.getByRole('heading', {
          level: 1,
          name: route.endsWith('/settings')
            ? 'Account & workspace'
            : route.endsWith('/security')
              ? 'Security & sessions'
              : 'Welcome, Test Owner',
        }),
      ).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      if (width === 320 || width === 1440)
        await page.screenshot({
          path: testInfo.outputPath(`${route.split('/').at(-1)}-${width}.png`),
          fullPage: true,
          caret: 'initial',
        });
    }
  }
  await page.setViewportSize({ width: 375, height: 900 });
  await page.goto('/dashboard');
  const menu = page.locator('summary', { hasText: 'Workspace menu' });
  await menu.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.mobile-menu nav')).toBeVisible();
  // Safari's default keyboard setting uses Option-Tab to include links.
  await page.keyboard.press(
    browserName === 'webkit' && process.platform === 'darwin'
      ? 'Alt+Tab'
      : 'Tab',
  );
  await expect(
    page.locator('.mobile-menu').getByRole('link', { name: 'Overview' }),
  ).toBeFocused();
  await page
    .locator('.mobile-menu')
    .getByRole('link', { name: 'Settings', exact: true })
    .click();
  await expect(page).toHaveURL('/dashboard/settings');
  const account = page.getByRole('form', {
    name: 'Account details',
    exact: true,
  });
  await account.getByLabel('Display name').fill('Updated Test Owner');
  await account.getByLabel('Current password', { exact: true }).fill(password);
  await account.getByRole('button', { name: 'Save account details' }).click();
  await expect(account.getByRole('status')).toHaveText(
    'Account details saved.',
  );
  await expect(page.locator('.sidebar-owner > p')).toHaveText(
    'Updated Test Owner',
  );
  const workspace = page.getByRole('form', {
    name: 'Workspace preferences',
    exact: true,
  });
  await workspace.getByLabel('Workspace name').fill('Updated Test Workspace');
  await workspace
    .getByRole('button', { name: 'Save workspace preferences' })
    .click();
  await expect(workspace.getByRole('status')).toHaveText(
    'Workspace preferences saved.',
  );
  await expect(page.locator('.workspace-header > span').first()).toHaveText(
    'Updated Test Workspace',
  );
  await page.reload();
  await expect(account.getByLabel('Display name')).toHaveValue(
    'Updated Test Owner',
  );
  await expect(workspace.getByLabel('Workspace name')).toHaveValue(
    'Updated Test Workspace',
  );
  const otherContext = await browser.newContext();
  const otherPage = await otherContext.newPage();
  try {
    await otherPage.goto('/login?next=%2Fdashboard%2Fsecurity');
    await otherPage.getByLabel('Email address').fill(email);
    await otherPage.getByLabel('Password', { exact: true }).fill(password);
    await otherPage
      .getByRole('button', { name: 'Sign in', exact: true })
      .click();
    await expect(otherPage).toHaveURL('/dashboard/security');
    const change = page.getByRole('form', {
      name: 'Change password',
      exact: true,
    });
    const replacement = randomBytes(24).toString('base64url');
    await change.getByLabel('Current password', { exact: true }).fill(password);
    await change.getByLabel('New password', { exact: true }).fill(replacement);
    await change.getByLabel('Confirm new password').fill(replacement);
    await change
      .getByRole('button', { name: 'Change password', exact: true })
      .click();
    await expect(change.getByRole('status')).toContainText('Password changed.');
    const rotated = (await page.context().cookies()).find(
      (cookie) => cookie.name === 'vcard_session',
    );
    expect(rotated?.value).not.toBe(session?.value);
    expect((await otherPage.request.get('/api/v1/auth/me')).status()).toBe(401);
    await otherPage.goto('/dashboard/security');
    await expect(otherPage).toHaveURL(/\/login\?next=/);
    await page.goto('/dashboard/security');
    await expect(
      page.getByText('Password changed', { exact: true }),
    ).toBeVisible();
    await expect(page.getByText('This session', { exact: true })).toBeVisible();
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: 'Sign out all sessions' }).click();
    await expect(page).toHaveURL('/login');
    expect((await page.request.get('/api/v1/auth/me')).status()).toBe(401);
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(replacement);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL('/dashboard');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page).toHaveURL('/login');
    expect((await page.request.get('/api/v1/auth/me')).status()).toBe(401);
  } finally {
    await otherContext.close();
  }
  expect(errors).toEqual([]);
});
