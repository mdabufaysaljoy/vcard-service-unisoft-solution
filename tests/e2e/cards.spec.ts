import { reveal } from './editor-controls.js';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { cardSchema, publicCardSchema } from '@vcard/contracts';
async function persisted(
  page: Page,
  id: string,
  key: 'displayName' | 'title',
  value: string,
) {
  await expect
    .poll(
      async () =>
        cardSchema.parse(
          await (await page.request.get(`/api/v1/cards/${id}`)).json(),
        ).draft.profile[key],
    )
    .toBe(value);
  await expect(
    page.getByText('All changes saved', { exact: true }),
  ).toBeVisible();
}
async function createCard(page: Page, label: string) {
  await page.goto('/dashboard/cards/new');
  await page.getByLabel('Internal card name').fill(label);
  await page.getByRole('button', { name: 'Create card', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/cards\/[0-9a-f-]+\/edit$/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Edit card' }),
  ).toBeVisible();
  return new URL(page.url()).pathname.split('/')[3]!;
}

test('two independent cards, autosave, conflicts, safe publishing, aliases, clone and archive', async ({
  page,
  browser,
}, testInfo) => {
  const email = process.env.VCARD_E2E_EMAIL!;
  const password = process.env.VCARD_E2E_PASSWORD!;
  await page.goto('/login?next=%2Fdashboard%2Fcards');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL('/dashboard/cards');
  await expect(
    page.getByRole('heading', { name: 'No cards yet' }),
  ).toBeVisible();
  const id = await createCard(page, 'First private card');
  await page
    .getByLabel('Display name', { exact: true })
    .fill('First published identity');
  await persisted(page, id, 'displayName', 'First published identity');
  await (
    await reveal(
      page.getByRole('button', {
        name: 'Add contact',
        exact: true,
        includeHidden: true,
      }),
    )
  ).click();
  await page.getByLabel('Contact 1 value').fill('contact@example.test');
  await page.getByLabel('Contact 1 label').fill('Work email');
  await expect(
    page.getByText('All changes saved', { exact: true }),
  ).toBeVisible();
  const second = await page.context().newPage();
  const secondId = await createCard(second, 'Second private card');
  await second
    .getByLabel('Display name', { exact: true })
    .fill('Second identity');
  await persisted(second, secondId, 'displayName', 'Second identity');
  await second.close();
  await page.reload();
  await expect(page.getByLabel('Display name', { exact: true })).toHaveValue(
    'First published identity',
  );
  const peer = await page.context().newPage();
  await peer.goto(`/dashboard/cards/${id}/edit`);
  await expect(peer.getByLabel('Job title', { exact: true })).toBeVisible();
  await peer
    .getByLabel('Job title', { exact: true })
    .fill('Newer remote title');
  await persisted(peer, id, 'title', 'Newer remote title');
  await page
    .getByLabel('Job title', { exact: true })
    .fill('Preserved local title');
  await expect(
    page.getByText('Revision conflict', { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel('Job title', { exact: true })).toHaveValue(
    'Preserved local title',
  );
  await page
    .getByLabel('Job title', { exact: true })
    .fill('Still preserved after editing');
  await expect(
    page.getByRole('button', { name: 'Reload latest saved version' }),
  ).toBeVisible();
  page.once('dialog', (dialog) => dialog.dismiss());
  await page
    .getByRole('button', { name: 'Reload latest saved version' })
    .click();
  await expect(page.getByLabel('Job title', { exact: true })).toHaveValue(
    'Still preserved after editing',
  );
  page.once('dialog', (dialog) => dialog.accept());
  await page
    .getByRole('button', { name: 'Reload latest saved version' })
    .click();
  await expect(page.getByLabel('Job title', { exact: true })).toHaveValue(
    'Newer remote title',
  );
  await peer.close();
  await page.route(`**/api/v1/cards/${id}/draft`, (route) =>
    route.abort('failed'),
  );
  await (
    await reveal(page.getByLabel('Professional summary'))
  ).fill('Local changes survive a failed save.');
  await expect(page.getByText('Save failed', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Professional summary')).toHaveValue(
    'Local changes survive a failed save.',
  );
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.getByRole('link', { name: 'All cards', exact: false }).click();
  await expect(page).toHaveURL(`/dashboard/cards/${id}/edit`);
  await page.unroute(`**/api/v1/cards/${id}/draft`);
  await page.getByRole('button', { name: 'Retry saving' }).click();
  await expect(
    page.getByText('All changes saved', { exact: true }),
  ).toBeVisible();
  // A response for an older local snapshot must not replace newer typing.
  let entered!: () => void;
  const waiting = new Promise<void>((resolve) => {
    entered = resolve;
  });
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let delayed = false;
  await page.route(`**/api/v1/cards/${id}/draft`, async (route) => {
    if (!delayed) {
      delayed = true;
      const response = await route.fetch();
      entered();
      await held;
      await route.fulfill({ response });
    } else await route.continue();
  });
  await page.getByLabel('Job title', { exact: true }).fill('Snapshot one');
  await waiting;
  await page
    .getByLabel('Job title', { exact: true })
    .fill('Snapshot two retained');
  release();
  await persisted(page, id, 'title', 'Snapshot two retained');
  await page.unroute(`**/api/v1/cards/${id}/draft`);
  await page
    .getByRole('button', { name: '3. Review & publish', exact: true })
    .click();
  await page.getByRole('button', { name: 'Publish card', exact: true }).click();
  await expect(
    page.getByText('Card published. Only this saved snapshot is public.', {
      exact: true,
    }),
  ).toBeVisible();
  const card = cardSchema.parse(
    await (await page.request.get(`/api/v1/cards/${id}`)).json(),
  );
  const visitorContext = await browser.newContext();
  const visitor = await visitorContext.newPage();
  try {
    await visitor.goto(card.stableUrl);
    await expect(
      visitor.getByRole('heading', {
        name: 'First published identity',
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      visitor.getByRole('link', { name: /Work email/ }),
    ).toHaveAttribute('href', 'mailto:contact%40example.test');
    await page.getByRole('button', { name: '1. Content', exact: true }).click();
    await page
      .getByLabel('Display name', { exact: true })
      .fill('New private draft');
    await persisted(page, id, 'displayName', 'New private draft');
    await visitor.reload();
    await expect(
      visitor.getByRole('heading', {
        name: 'First published identity',
        exact: true,
      }),
    ).toBeVisible();
    await expect(visitor.locator('body')).not.toContainText(
      'New private draft',
    );
    const preview = await page.context().newPage();
    await preview.goto(`/dashboard/cards/${id}/preview`);
    await expect(
      preview.getByRole('heading', { name: 'New private draft', exact: true }),
    ).toBeVisible();
    await preview.close();
    expect(
      (await visitor.request.get(`/api/v1/cards/${id}/preview`)).status(),
    ).toBe(401);
    for (const width of [320, 375, 390, 430, 768, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.reload();
      await expect(
        page.getByRole('heading', { name: 'Edit card', exact: true }),
      ).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      if (width < 1100) {
        await page
          .getByRole('button', { name: 'Live preview', exact: true })
          .click();
        await expect(
          page.getByRole('article', { name: 'Business card' }),
        ).toBeVisible();
        await page.getByRole('button', { name: 'Edit', exact: true }).click();
      }
      if (width === 320 || width === 1440)
        await page.screenshot({
          path: testInfo.outputPath(`editor-${width}.png`),
          fullPage: true,
          caret: 'initial',
        });
      await visitor.setViewportSize({ width, height: 900 });
      expect(
        await visitor.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      if (width === 320 || width === 1440)
        await visitor.screenshot({
          path: testInfo.outputPath(`public-${width}.png`),
          fullPage: true,
          caret: 'initial',
        });
    }
    await page
      .getByRole('button', { name: '3. Review & publish', exact: true })
      .click();
    await page
      .getByRole('button', { name: 'Republish card', exact: true })
      .click();
    await expect(
      page.getByText('Card published. Only this saved snapshot is public.', {
        exact: true,
      }),
    ).toBeVisible();
    await visitor.reload();
    await expect(
      visitor.getByRole('heading', { name: 'New private draft', exact: true }),
    ).toBeVisible();
    const suffix = randomUUID().slice(0, 8);
    const oldAlias = `first-${suffix}`;
    const newAlias = `renamed-${suffix}`;
    await page.getByLabel('Alias', { exact: true }).fill(oldAlias);
    await page.getByRole('button', { name: 'Save alias' }).click();
    await expect(
      page.getByText(
        'Alias saved. Previously used aliases remain reserved for this card.',
        { exact: true },
      ),
    ).toBeVisible();
    await page.getByLabel('Alias', { exact: true }).fill(newAlias);
    await page.getByRole('button', { name: 'Save alias' }).click();
    await expect(
      page.getByText(
        'Alias saved. Previously used aliases remain reserved for this card.',
        { exact: true },
      ),
    ).toBeVisible();
    await visitor.goto(`/v/${oldAlias}`);
    await expect(
      visitor.getByRole('heading', { name: 'New private draft', exact: true }),
    ).toBeVisible();
    const publicData = publicCardSchema.parse(
      await (
        await visitor.request.get(`/api/v1/public/cards/${card.publicId}`)
      ).json(),
    );
    expect(publicData.publicId).toBe(card.publicId);
    expect(JSON.stringify(publicData)).not.toContain('First private card');
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: 'Unpublish', exact: true }).click();
    await expect(
      page.getByText('Card unpublished. Public links are unavailable.', {
        exact: true,
      }),
    ).toBeVisible();
    await visitor.goto(card.stableUrl);
    await expect(
      visitor.getByRole('heading', { name: 'Card unavailable', exact: true }),
    ).toBeVisible();
    expect(
      (
        await visitor.request.get(`/api/v1/public/aliases/${oldAlias}`)
      ).status(),
    ).toBe(404);
    await page
      .getByRole('button', { name: 'Publish card', exact: true })
      .click();
    await expect(
      page.getByText('Card published. Only this saved snapshot is public.', {
        exact: true,
      }),
    ).toBeVisible();
    page.once('dialog', (dialog) => dialog.accept());
    await page
      .getByRole('button', { name: 'Archive card', exact: true })
      .click();
    await expect(
      page.getByText('Card archived. Public links are unavailable.', {
        exact: true,
      }),
    ).toBeVisible();
    await visitor.goto(`/v/${oldAlias}`);
    await expect(
      visitor.getByRole('heading', { name: 'Card unavailable', exact: true }),
    ).toBeVisible();
    await page
      .getByRole('button', { name: 'Restore as unpublished', exact: true })
      .click();
    await expect(
      page.getByText(
        'Card restored as unpublished. Publish explicitly when ready.',
        { exact: true },
      ),
    ).toBeVisible();
    expect(
      (
        await visitor.request.get(`/api/v1/public/cards/${card.publicId}`)
      ).status(),
    ).toBe(404);
    await page.getByRole('button', { name: 'Clone card', exact: true }).click();
    await expect(page).not.toHaveURL(`/dashboard/cards/${id}/edit`);
    await expect(page.getByLabel('Display name', { exact: true })).toHaveValue(
      'New private draft',
    );
    const cloneId = new URL(page.url()).pathname.split('/')[3]!;
    const clone = cardSchema.parse(
      await (await page.request.get(`/api/v1/cards/${cloneId}`)).json(),
    );
    expect(clone.publicId).not.toBe(card.publicId);
    expect(clone.status).toBe('draft');
    expect(clone.slug).toBeNull();
    await page.goto('/dashboard/cards?q=Second&view=list');
    await expect(
      page.getByRole('listitem', { name: 'Second private card' }),
    ).toBeVisible();
    await expect(
      page.getByRole('listitem', { name: 'First private card', exact: true }),
    ).toHaveCount(0);
    for (const view of ['grid', 'list'])
      for (const width of [320, 375, 390, 430, 768, 1280, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`/dashboard/cards?view=${view}`);
        await expect(
          page.getByRole('listitem', { name: 'Second private card' }),
        ).toBeVisible();
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        if (width === 320 || width === 1440)
          await page.screenshot({
            path: testInfo.outputPath(`cards-${view}-${width}.png`),
            fullPage: true,
            caret: 'initial',
          });
      }
  } finally {
    await visitorContext.close();
  }
});
