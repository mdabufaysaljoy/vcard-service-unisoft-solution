import { test, expect } from '@playwright/test';
test('database loss keeps liveness truthful and presents a retryable private-workspace error', async ({
  page,
  request,
}) => {
  expect((await request.get('/api/v1/health')).status()).toBe(200);
  expect((await request.get('/api/v1/ready')).status()).toBe(503);
  await page.goto('/login');
  await page.getByLabel('Email address').fill('unavailable@example.test');
  await page
    .getByLabel('Password', { exact: true })
    .fill('test-only-unavailable-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(
    page.getByRole('form', { name: 'Account sign in' }).getByRole('alert'),
  ).toContainText('Service is not ready.');
  await page.goto('/dashboard');
  await expect(
    page.getByRole('heading', { name: 'Workspace temporarily unavailable' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(
    page.getByRole('heading', { name: 'Workspace temporarily unavailable' }),
  ).toBeVisible();
  await page.goto('/q/abcdefghijklmnopqrstuv');
  await expect(
    page.getByRole('heading', {
      name: 'Card temporarily unavailable',
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  const contact = await request.get('/q/abcdefghijklmnopqrstuv/contact.vcf');
  expect(contact.status()).toBe(503);
  expect(contact.headers()['cache-control']).toContain('no-store');
  expect(await contact.text()).not.toContain('mongodb');
  expect((await request.get('/api/v1/health')).status()).toBe(200);
});
