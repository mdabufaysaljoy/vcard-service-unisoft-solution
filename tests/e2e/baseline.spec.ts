import { test, expect } from '@playwright/test';
test('Phase 0 diagnostic regression and anonymous admin protection', async ({
  page,
  request,
}, testInfo) => {
  const health = await request.get('/api/v1/health');
  expect(health.status()).toBe(200);
  expect((await request.get('/api/v1/ready')).status()).toBe(200);
  for (const route of [
    '/dashboard',
    '/dashboard/settings',
    '/dashboard/security',
  ]) {
    await page.goto(route);
    await expect(page).toHaveURL(
      new RegExp(`/login\\?next=${encodeURIComponent(route)}$`),
    );
    await expect(
      page.getByRole('heading', { name: 'Sign in to your workspace' }),
    ).toBeVisible();
  }
  expect((await request.get('/api/v1/auth/me')).status()).toBe(401);
  expect((await request.get('/api/v1/workspace')).status()).toBe(401);
  expect(
    (
      await request.get('/login', { headers: { Host: 'evil.example' } })
    ).status(),
  ).toBe(404);
  expect(
    (
      await request.get('/api/v1/auth/me', {
        headers: { Host: 'evil.example' },
      })
    ).status(),
  ).toBe(404);
  for (const width of [320, 375, 390, 430, 768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/login');
    await expect(
      page.getByRole('heading', { name: 'Sign in to your workspace' }),
    ).toBeVisible();
    if (width === 320 || width === 1440)
      await page.screenshot({
        path: testInfo.outputPath(`login-${width}.png`),
        fullPage: true,
        caret: 'initial',
      });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  }
  await page.getByLabel('Email address').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Password', { exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('button', { name: 'Sign in', exact: true }),
  ).toBeFocused();
  await expect(
    page.getByRole('link', { name: 'Create an account', exact: true }),
  ).toHaveAttribute('href', '/register');
  await expect(
    page.getByRole('link', { name: /google|facebook/i }),
  ).toHaveCount(0);
});
