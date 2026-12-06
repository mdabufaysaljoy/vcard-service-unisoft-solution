import { expect, test, type Page } from '@playwright/test';
import {
  cardSchema,
  folderListSchema,
  presetListSchema,
  domainListSchema,
  mediaListSchema,
} from '@vcard/contracts';
const origin = 'http://127.0.0.1:3100';
async function change(
  page: Page,
  path: string,
  data: object,
  method: 'post' | 'patch' | 'delete' = 'post',
) {
  const csrf = await (
    await page.request.get('/api/v1/auth/csrf', {
      headers: { 'X-Requested-With': 'vcard' },
    })
  ).json();
  const response = await page.request[method](`/api/v1${path}`, {
    data,
    headers: { Origin: origin, 'X-CSRF-Token': csrf.token },
  });
  expect(response.ok(), await response.text()).toBe(true);
  return response;
}
test('Phase 8 folders, reusable designs, media, CSV/bulk export and verified vanity routing preserve cards', async ({
  page,
}, info) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (
      m.type() === 'error' &&
      /hydration|Content Security Policy|Refused to execute/i.test(m.text())
    )
      errors.push(m.text());
  });
  await page.goto('/login?next=%2Fdashboard%2Ffolders');
  await expect(page.getByLabel('Email address')).toBeEnabled();
  await page.getByLabel('Email address').fill(process.env.VCARD_E2E_EMAIL!);
  await page
    .getByLabel('Password', { exact: true })
    .fill(process.env.VCARD_E2E_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL('/dashboard/folders');
  await expect(
    page.getByRole('button', { name: 'Create folder', exact: true }),
  ).toBeEnabled();
  await page.getByLabel('Folder name', { exact: true }).fill('Browser team');
  await page.getByLabel('Folder name', { exact: true }).press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Browser team', exact: true }),
  ).toBeVisible();
  const folders = folderListSchema.parse(
      await (await page.request.get('/api/v1/folders')).json(),
    ),
    folder = folders.items[0]!;
  let card = cardSchema.parse(
    await (await change(page, '/cards', { label: 'Managed fixture' })).json(),
  );
  card.draft.profile.displayName = 'Managed public identity';
  card = cardSchema.parse(
    await (
      await change(
        page,
        `/cards/${card.id}/draft`,
        {
          label: card.label,
          draft: card.draft,
          expectedRevision: card.revision,
        },
        'patch',
      )
    ).json(),
  );
  await page.goto(`/dashboard/cards/${card.id}/edit`);
  const presets = page.getByText('Reusable card appearance presets', {
    exact: true,
  });
  await presets.click();
  await page
    .getByLabel('New card preset name', { exact: true })
    .fill('Browser appearance');
  await page
    .getByRole('button', { name: 'Save card preset', exact: true })
    .click();
  await expect(page.getByText('Preset saved.', { exact: true })).toBeVisible();
  await page.goto(`/dashboard/cards/${card.id}/qr`);
  await page.getByText('Reusable QR presets', { exact: true }).click();
  await page
    .getByLabel('New qr preset name', { exact: true })
    .fill('Browser QR');
  await page
    .getByRole('button', { name: 'Save qr preset', exact: true })
    .click();
  await expect(page.getByText('Preset saved.', { exact: true })).toBeVisible();
  await page.goto('/dashboard/templates');
  await expect(
    page
      .getByRole('heading', { name: 'Browser appearance', exact: true })
      .first(),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Browser QR', exact: true }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Preview Browser QR', exact: true })
    .click();
  await expect(
    page.getByAltText('Browser QR example QR pattern'),
  ).toBeVisible();
  await page.goto('/dashboard/media');
  await expect(
    page.getByRole('heading', { name: 'Media library', exact: true }),
  ).toBeVisible();
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  );
  await page
    .getByLabel('Upload a library image')
    .setInputFiles({ name: 'fixture.png', mimeType: 'image/png', buffer: png });
  await expect(
    page.getByText('Image uploaded.', { exact: true }),
  ).toBeVisible();
  const assets = mediaListSchema.parse(
    await (await page.request.get('/api/v1/assets')).json(),
  );
  expect(assets.items).toHaveLength(1);
  await page.goto(`/dashboard/cards/${card.id}/edit`);
  const reuse = page
    .getByText('Reuse an image from your library', { exact: true })
    .first();
  await reuse.click();
  await page
    .getByRole('button', { name: 'Find reusable images', exact: true })
    .first()
    .click();
  await page
    .getByRole('button', { name: assets.items[0]!.label, exact: true })
    .first()
    .click();
  await expect
    .poll(
      async () =>
        cardSchema.parse(
          await (await page.request.get(`/api/v1/cards/${card.id}`)).json(),
        ).draft.professional.media.avatar,
    )
    .toBe(assets.items[0]!.id);
  await expect(
    page.getByText('All changes saved', { exact: true }),
  ).toBeVisible();
  await page.goto('/dashboard/import');
  const csv =
    'label,displayName,email,folder,preset\r\nCSV browser,ঢাকা,person@example.test,Browser team,minimal\r\nCSV browser,Duplicate,other@example.test,Browser team,minimal\r\nInvalid,,bad-email,Browser team,minimal';
  await expect(page.getByLabel('CSV data', { exact: true })).toBeEnabled();
  await page.getByLabel('CSV data', { exact: true }).fill(csv);
  await expect
    .poll(async () =>
      (
        await page.getByLabel('CSV data', { exact: true }).inputValue()
      ).replaceAll('\r\n', '\n'),
    )
    .toBe(csv.replaceAll('\r\n', '\n'));
  await page
    .getByRole('button', { name: 'Read CSV headers', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Column mapping', exact: true }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Validate dry run', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Import preview', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('cell', { name: 'duplicate', exact: true }),
  ).toBeVisible();
  await page.getByLabel('Type CREATE DRAFTS to confirm').fill('CREATE DRAFTS');
  await page
    .getByRole('button', { name: 'Create valid drafts', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Import results', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('cell', { name: 'created', exact: true }),
  ).toBeVisible();
  await page.goto(`/dashboard/cards?folderId=${folder.id}`);
  await expect(
    page.getByRole('heading', { name: 'CSV browser', exact: true }),
  ).toBeVisible();
  await page
    .getByText('Select cards for bulk operations', { exact: true })
    .click();
  await page
    .getByRole('checkbox', { name: 'CSV browser', exact: true })
    .check();
  await page
    .getByLabel('Bulk action', { exact: true })
    .selectOption('zip', { timeout: 10000 });
  page.once('dialog', (d) => d.accept());
  const zip = page.waitForEvent('download', { timeout: 15000 });
  await page
    .getByRole('button', { name: 'Run selected action (1)', exact: true })
    .click();
  expect((await zip).suggestedFilename()).toBe('card-qr-export.zip');
  await page.goto('/dashboard/folders');
  page.once('dialog', (d) => d.accept());
  await page
    .getByRole('button', { name: 'Delete Browser team', exact: true })
    .click();
  await expect(
    page.getByText('Folder removed. Cards preserved.', { exact: true }),
  ).toBeVisible();
  await page.goto('/dashboard/cards?folderId=unassigned');
  await expect(
    page.getByRole('heading', { name: 'CSV browser', exact: true }),
  ).toBeVisible();
  card = cardSchema.parse(
    await (await page.request.get(`/api/v1/cards/${card.id}`)).json(),
  );
  card = cardSchema.parse(
    await (
      await change(page, `/cards/${card.id}/publish`, {
        expectedRevision: card.revision,
      })
    ).json(),
  );
  await page.goto('/dashboard/domains');
  await expect(
    page.getByRole('button', { name: 'Add pending domain', exact: true }),
  ).toBeEnabled();
  await page
    .getByLabel('Public hostname', { exact: true })
    .fill('cards.example.com');
  await page
    .getByRole('button', { name: 'Add pending domain', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'cards.example.com', exact: true }),
  ).toBeVisible();
  expect(
    (
      await page.request.get(`/q/${card.publicId}`, {
        headers: { Host: 'cards.example.com' },
        maxRedirects: 0,
      })
    ).status(),
  ).toBe(404);
  page.once('dialog', (d) => d.accept());
  await page
    .getByRole('button', {
      name: 'Verify DNS & HTTPS for cards.example.com',
      exact: true,
    })
    .click();
  await expect(
    page.getByRole('button', {
      name: 'Activate cards.example.com',
      exact: true,
    }),
  ).toBeEnabled();
  page.once('dialog', (d) => d.accept());
  await page
    .getByRole('button', { name: 'Activate cards.example.com', exact: true })
    .click();
  await expect(page.getByText('active', { exact: true })).toBeVisible();
  const redirect = await page.request.get(`/q/${card.publicId}`, {
    headers: { Host: 'cards.example.com' },
    maxRedirects: 0,
  });
  expect(redirect.status()).toBe(307);
  expect(redirect.headers().location).toBe(`${origin}/q/${card.publicId}`);
  expect(
    (
      await page.request.get('/vanity-route', {
        headers: { 'x-vcard-vanity-path': `/q/${card.publicId}` },
      })
    ).status(),
  ).toBe(404);
  for (const path of ['/dashboard', '/login', '/api/v1/cards'])
    expect(
      (
        await page.request.get(path, {
          headers: { Host: 'cards.example.com' },
          maxRedirects: 0,
        })
      ).status(),
    ).toBe(404);
  page.once('dialog', (d) => d.accept());
  await page
    .getByRole('button', { name: 'Detach cards.example.com', exact: true })
    .click();
  await expect(page.getByText('detached', { exact: true })).toBeVisible();
  expect(
    (
      await page.request.get(`/q/${card.publicId}`, {
        headers: { Host: 'cards.example.com' },
        maxRedirects: 0,
      })
    ).status(),
  ).toBe(404);
  expect(
    (await page.request.get(`/api/v1/public/cards/${card.publicId}`)).ok(),
  ).toBe(true);
  for (const path of [
    '/dashboard/folders',
    '/dashboard/templates',
    '/dashboard/media',
    '/dashboard/import',
    '/dashboard/domains',
    '/dashboard/cards',
  ]) {
    await page.goto(path);
    const title = (
      {
        '/dashboard/folders': 'Folders',
        '/dashboard/templates': 'Design presets',
        '/dashboard/media': 'Media library',
        '/dashboard/import': 'CSV import',
        '/dashboard/domains': 'Custom domains',
        '/dashboard/cards': 'Cards',
      } as Record<string, string>
    )[path]!;
    await expect(
      page.getByRole('heading', { level: 1, name: title, exact: true }),
    ).toBeVisible();
    for (const width of [320, 375, 390, 430, 768, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        `${path} at ${width}`,
      ).toBe(true);
    }
    if (path === '/dashboard/templates' || path === '/dashboard/domains') {
      await page.screenshot({
        path: info.outputPath(
          path.endsWith('domains') ? 'domains-1440.png' : 'presets-1440.png',
        ),
        fullPage: true,
        caret: 'initial',
      });
      await page.setViewportSize({ width: 320, height: 900 });
      await page.screenshot({
        path: info.outputPath(
          path.endsWith('domains') ? 'domains-320.png' : 'presets-320.png',
        ),
        fullPage: true,
        caret: 'initial',
      });
    }
  }
  const records = presetListSchema.parse(
    await (await page.request.get('/api/v1/templates')).json(),
  );
  expect(records.items).toHaveLength(2);
  expect(
    domainListSchema.parse(
      await (await page.request.get('/api/v1/domains')).json(),
    ).items[0]?.state,
  ).toBe('detached');
  expect(errors).toEqual([]);
});
