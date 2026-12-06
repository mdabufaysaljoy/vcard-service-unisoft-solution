import { choose, reveal } from './editor-controls.js';
import { expect, test, type Page } from '@playwright/test';
import {
  cardSchema,
  emptyDraft,
  templates,
  galleryLayouts,
  projectPublicContent,
  type CardDraft,
} from '@vcard/contracts';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
test.use({ actionTimeout: 20000 });
async function login(page: Page) {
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
}
async function saved(page: Page) {
  await expect(
    page.getByText('All changes saved', { exact: true }),
  ).toBeVisible();
}
async function card(page: Page, id: string) {
  return cardSchema.parse(
    await (await page.request.get(`/api/v1/cards/${id}`)).json(),
  );
}
async function patch(page: Page, id: string, draft: CardDraft) {
  const current = await card(page, id);
  const csrf = await (
    await page.request.get('/api/v1/auth/csrf', {
      headers: { 'X-Requested-With': 'vcard' },
    })
  ).json();
  const response = await page.request.patch(`/api/v1/cards/${id}/draft`, {
    headers: { 'X-CSRF-Token': csrf.token, Origin: 'http://127.0.0.1:3100' },
    data: { label: current.label, expectedRevision: current.revision, draft },
  });
  expect(response.ok()).toBe(true);
}
async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
}
test('professional content, protected images and six templates preserve rich Unicode data', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(180000);
  const pageErrors: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await login(page);
  await page.goto('/dashboard/cards/new');
  await (
    await reveal(page.getByLabel('Internal card name'))
  ).fill('Professional content fixture');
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
  ).fill('রহিম উদ্দিন · Professional');
  await (
    await reveal(page.getByLabel('First name', { exact: true }))
  ).fill('রহিম');
  await (
    await reveal(page.getByLabel('Last name', { exact: true }))
  ).fill('উদ্দিন');
  await (
    await reveal(page.getByLabel('Professional summary', { exact: true }))
  ).fill('বাংলা professional summary\nA second line');
  const formatting = page.getByRole('group', {
    name: 'Paragraph 1 formatting',
  });
  for (const name of ['Bold', 'Italic', 'Underline'])
    await formatting
      .getByRole('button', { includeHidden: true, name, exact: true })
      .click();
  await choose(page, 'Paragraph 1 alignment', 'center');
  await choose(page, 'Paragraph 1 size', 'large');
  await (
    await reveal(page.getByLabel('Paragraph 1 color', { exact: true }))
  ).fill('#123456');
  await (
    await reveal(
      page.getByRole('button', { includeHidden: true, name: 'Undo summary' }),
    )
  ).click();
  await (
    await reveal(
      page.getByRole('button', { includeHidden: true, name: 'Redo summary' }),
    )
  ).click();
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Add contact',
        exact: true,
      }),
    )
  ).click();
  await choose(page, 'Contact 1 type', 'phone');
  await (await reveal(page.getByLabel('Contact 1 value'))).fill('123456789');
  await (await reveal(page.getByLabel('Contact 1 country code'))).fill('+880');
  await choose(page, 'Contact 1 category', 'mobile');
  await (await reveal(page.getByLabel('Primary phone 1'))).check();
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Duplicate contact 1',
        exact: true,
      }),
    )
  ).click();
  await choose(page, 'Contact 2 type', 'email');
  await (
    await reveal(page.getByLabel('Contact 2 value'))
  ).fill('public@example.test');
  await (await reveal(page.getByLabel('Contact 2 label'))).fill('Work');
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Move contact 2 up',
        exact: true,
      }),
    )
  ).click();
  await expect(page.getByLabel('Contact 1 value')).toHaveValue(
    'public@example.test',
  );
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Add company',
        exact: true,
      }),
    )
  ).click();
  await (
    await reveal(page.getByLabel('Company 1 name'))
  ).fill('প্রযুক্তি প্রতিষ্ঠান');
  await (
    await reveal(page.getByLabel('Company 1 website'))
  ).fill('https://example.test/company');
  await (
    await reveal(page.getByLabel('Company 1 description'))
  ).fill('Consulting & engineering');
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Add role to company 1',
        exact: true,
      }),
    )
  ).click();
  await (await reveal(page.getByLabel('Company 1 role 1'))).fill('Engineer');
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Add role to company 1',
        exact: true,
      }),
    )
  ).click();
  await (await reveal(page.getByLabel('Company 1 role 2'))).fill('Advisor');
  await (await reveal(page.getByLabel('Primary role 2 for company 1'))).check();
  await (
    await reveal(page.getByLabel('Primary company 1', { exact: true }))
  ).check();
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Duplicate company 1',
        exact: true,
      }),
    )
  ).click();
  await (
    await reveal(page.getByLabel('Company 2 name'))
  ).fill('Second organization');
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Move company 2 up',
        exact: true,
      }),
    )
  ).click();
  await choose(page, 'Location mode', 'map');
  await (
    await reveal(page.getByLabel('HTTPS map URL'))
  ).fill('https://example.test/map');
  await choose(page, 'Location mode', 'coordinates');
  await (
    await reveal(page.getByLabel('Latitude', { exact: true }))
  ).fill('23.8');
  await (
    await reveal(page.getByLabel('Longitude', { exact: true }))
  ).fill('90.4');
  await choose(page, 'Location mode', 'full');
  for (const [label, value] of [
    ['Street', 'Lake Road'],
    ['House number', '12'],
    ['City', 'ঢাকা'],
    ['Country', 'বাংলাদেশ'],
    ['Postal code', '1200'],
    ['State / province', 'Dhaka'],
  ])
    await (await reveal(page.getByLabel(label!, { exact: true }))).fill(value!);
  await (await reveal(page.getByLabel('Show public directions link'))).check();
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Add social link',
        exact: true,
      }),
    )
  ).click();
  await choose(page, 'Social 1 platform', 'GitHub');
  await (
    await reveal(page.getByLabel('Social 1 URL or handle'))
  ).fill('@example');
  await (await reveal(page.getByLabel('Social 1 label'))).fill('My code');
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Add social link',
        exact: true,
      }),
    )
  ).click();
  await choose(page, 'Social 2 platform', 'LinkedIn');
  await (
    await reveal(page.getByLabel('Social 2 URL or handle'))
  ).fill('https://www.linkedin.com/in/example');
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Move social 2 up',
        exact: true,
      }),
    )
  ).click();
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Add action',
        exact: true,
      }),
    )
  ).click();
  await (
    await reveal(page.getByLabel('Action 1 label'))
  ).fill('Book a meeting');
  await (
    await reveal(page.getByLabel('Action 1 HTTPS URL'))
  ).fill('https://example.test/book');
  const buffer = await sharp({
    create: { width: 800, height: 600, channels: 3, background: '#2a756b' },
  })
    .png()
    .toBuffer();
  const file = { name: 'fixture.png', mimeType: 'image/png', buffer };
  await (
    await reveal(page.getByLabel('Profile photo', { exact: true }))
  ).setInputFiles(file);
  await expect(page.getByAltText('Profile photo preview')).toBeVisible();
  await (
    await reveal(page.getByLabel('Cover image', { exact: true }))
  ).setInputFiles(file);
  await expect(page.getByAltText('Cover image preview')).toBeVisible();
  await (
    await reveal(page.getByLabel('Add gallery image', { exact: true }))
  ).setInputFiles(file);
  await expect(page.getByLabel('Image 1 alt text')).toBeVisible();
  await (await reveal(page.getByLabel('Image 1 alt text'))).fill('সবুজ ছবি');
  await (
    await reveal(page.getByLabel('Image 1 caption'))
  ).fill('Gallery caption');
  await (
    await reveal(page.getByLabel('Add gallery image', { exact: true }))
  ).setInputFiles(file);
  await expect(page.getByLabel('Image 2 alt text')).toBeVisible();
  await (
    await reveal(page.getByLabel('Image 2 alt text'))
  ).fill('Second photo');
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Move gallery image 2 up',
        exact: true,
      }),
    )
  ).click();
  await page
    .getByText('Welcome & contact preferences', { exact: true })
    .click();
  await (
    await reveal(page.getByLabel('Welcome image', { exact: true }))
  ).setInputFiles(file);
  await expect(page.getByAltText('Welcome image preview')).toBeVisible();
  await (await reveal(page.getByLabel('Enable welcome screen'))).check();
  await (
    await reveal(page.getByLabel('Welcome duration (seconds)'))
  ).fill('3.5');
  await (
    await reveal(page.getByLabel('Welcome image description'))
  ).fill('Welcome image description');
  await (
    await reveal(page.getByLabel('Contact download label'))
  ).fill('Save professional contact');
  await choose(page, 'Contact organization fields', 'organization');
  await (await reveal(page.getByLabel('Show floating contact button'))).check();
  await choose(page, 'Typography', 'serif');
  await (await reveal(page.getByLabel('Body font size'))).fill('17');
  await (await reveal(page.getByLabel('Heading font size'))).fill('32');
  await (
    await reveal(page.getByLabel('Secondary color', { exact: true }))
  ).fill('#ddeedd');
  await saved(page);
  const initial = await card(page, id);
  expect(initial.draft.professional.richSummary[0]).toMatchObject({
    bold: true,
    italic: true,
    underline: true,
    align: 'center',
    size: 'large',
    color: '#123456',
  });
  expect(initial.draft.professional.companies).toHaveLength(2);
  expect(initial.draft.professional.media.gallery).toHaveLength(2);
  expect(initial.draft.professional.download.label).toBe(
    'Save professional contact',
  );
  expect(initial.draft.professional.welcome.seconds).toBe(3.5);
  const visitor = await browser.newContext();
  const publicPage = await visitor.newPage();
  expect(
    (
      await visitor.request.get(
        `/api/v1/public/cards/${initial.publicId}/assets/${initial.draft.professional.media.avatar}`,
      )
    ).status(),
  ).toBe(404);
  await page.reload();
  await expect(
    page.getByLabel('Professional summary', { exact: true }),
  ).toHaveValue('বাংলা professional summary\nA second line');
  for (const template of templates) {
    await choose(page, 'Card template', template);
    await saved(page);

    const current = await card(page, id);
    expect(current.draft.professional).toEqual(initial.draft.professional);
    await expect(
      page.locator(`.editor-preview .vcard-${template}`),
    ).toHaveCount(1);
    await page.setViewportSize({ width: 320, height: 900 });
    await noOverflow(page);
    await (
      await reveal(
        page.getByRole('button', {
          includeHidden: true,
          name: 'Live preview',
          exact: true,
        }),
      )
    ).click();
    await noOverflow(page);
    await page.locator('.editor-preview .vcard').screenshot({
      path: info.outputPath(`template-${template}-320.png`),
    });
    await (
      await reveal(
        page.getByRole('button', {
          includeHidden: true,
          name: 'Edit',
          exact: true,
        }),
      )
    ).click();
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  for (const layout of galleryLayouts) {
    await choose(page, 'Gallery layout', layout);
    await expect(page.locator(`.vcard-gallery-${layout}`)).toHaveCount(1);
    await page.setViewportSize({ width: 320, height: 900 });
    await noOverflow(page);
    await (
      await reveal(
        page.getByRole('button', {
          includeHidden: true,
          name: 'Live preview',
          exact: true,
        }),
      )
    ).click();
    await noOverflow(page);
    await (
      await reveal(
        page.getByRole('button', {
          includeHidden: true,
          name: 'Edit',
          exact: true,
        }),
      )
    ).click();
    await noOverflow(page);
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  await (
    await reveal(page.getByLabel('Heading color', { exact: true }))
  ).fill('#eeeeee');
  await (
    await reveal(page.getByLabel('Background color', { exact: true }))
  ).fill('#eeeeee');
  await expect(page.getByText(/Low text contrast/)).toBeVisible();
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: 'Evergreen',
        exact: true,
      }),
    )
  ).click();
  // Persist maximal repeated data using the real validated API, then exercise every rendering layout at 320px.
  await saved(page);
  const complete = (await card(page, id)).draft;
  const maximum = structuredClone(complete);
  maximum.professional.media.gallery = Array.from({ length: 20 }, (_, i) => ({
    ...complete.professional.media.gallery[i % 2]!,
    id: randomUUID(),
    alt: `ছবি ${i + 1}`,
    caption: 'Caption '.repeat(40),
  }));
  maximum.professional.social.links = Array.from({ length: 50 }, (_, i) => ({
    ...complete.professional.social.links[i % 2]!,
    id: randomUUID(),
    label: 'Professional link '.repeat(4),
  }));
  maximum.profile.displayName = 'দীর্ঘ নাম '.repeat(12);
  maximum.professional.companies = Array.from({ length: 10 }, (_, i) => ({
    ...complete.professional.companies[0]!,
    id: randomUUID(),
    primary: i === 0,
    roles: Array.from({ length: 5 }, () => ({
      id: randomUUID(),
      title: 'Professional role',
    })),
    primaryRoleId: null,
  }));
  for (const template of templates) {
    maximum.appearance.template = template;
    await patch(page, id, maximum);
    await page.reload();
    await expect(
      page
        .getByRole('group', {
          name: 'Card templates',
          exact: true,
          includeHidden: true,
        })
        .getByRole('button', {
          includeHidden: true,
          name: new RegExp(template + '$', 'i'),
        }),
    ).toHaveAttribute('aria-pressed', 'true');
    await page.setViewportSize({ width: 320, height: 900 });
    await noOverflow(page);
    await (
      await reveal(
        page.getByRole('button', {
          includeHidden: true,
          name: 'Live preview',
          exact: true,
        }),
      )
    ).click();
    await noOverflow(page);
    await expect(page.locator('.vcard-gallery figure')).toHaveCount(20);
    await (
      await reveal(
        page.getByRole('button', {
          includeHidden: true,
          name: 'Edit',
          exact: true,
        }),
      )
    ).click();
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  for (const template of templates) {
    const minimal = emptyDraft();
    minimal.profile.displayName = 'বাংলা নাম';
    minimal.appearance.template = template;
    await patch(page, id, minimal);
    await page.reload();
    await page.setViewportSize({ width: 320, height: 900 });
    await noOverflow(page);
    await (
      await reveal(
        page.getByRole('button', {
          includeHidden: true,
          name: 'Live preview',
          exact: true,
        }),
      )
    ).click();
    await noOverflow(page);
    await expect(page.locator('.vcard-gallery')).toHaveCount(0);
    await expect(page.locator('.vcard-contacts')).toHaveCount(0);
    await page.locator('.editor-preview .vcard').screenshot({
      path: info.outputPath(`template-${template}-minimal-320.png`),
    });
    await (
      await reveal(
        page.getByRole('button', {
          includeHidden: true,
          name: 'Edit',
          exact: true,
        }),
      )
    ).click();
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  // Return to ordinary content and publish the exact renderer projection.
  await patch(page, id, complete);
  await page.reload();
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: '3. Review & publish',
        exact: true,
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
  const published = await card(page, id);
  const publicResponse = await visitor.request.get(
    `/api/v1/public/cards/${published.publicId}`,
  );
  expect(publicResponse.ok()).toBe(true);
  expect((await publicResponse.json()).content).toEqual(
    projectPublicContent(published.draft),
  );
  await publicPage.goto(`/q/${published.publicId}`);
  await expect(publicPage.locator('a[href="tel:+880123456789"]')).toHaveCount(
    1,
  );
  await expect(
    publicPage.getByText('Phone · Primary', { exact: true }),
  ).toBeVisible();
  await expect(
    publicPage.getByRole('link', { name: 'Book a meeting' }),
  ).toHaveAttribute('href', 'https://example.test/book');
  await expect(
    publicPage.getByRole('link', { name: 'My code' }),
  ).toHaveAttribute('href', 'https://github.com/example');
  expect(
    (
      await visitor.request.get(
        `/api/v1/public/cards/${published.publicId}/assets/${published.draft.professional.media.avatar}`,
      )
    ).status(),
  ).toBe(200);
  for (const width of [320, 375, 390, 430, 768, 1280, 1440]) {
    await publicPage.setViewportSize({ width, height: 1000 });
    await noOverflow(publicPage);
    await page.setViewportSize({ width, height: 1000 });
    await noOverflow(page);
  }
  await publicPage.screenshot({
    path: info.outputPath('professional-public-1440.png'),
    fullPage: true,
  });
  await publicPage.setViewportSize({ width: 320, height: 1000 });
  await publicPage.screenshot({
    path: info.outputPath('professional-public-320.png'),
    fullPage: true,
  });
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: '1. Content',
        exact: true,
      }),
    )
  ).click();
  await page.screenshot({
    path: info.outputPath('professional-editor-1440.png'),
  });
  await (
    await reveal(
      page.getByRole('button', {
        includeHidden: true,
        name: '1. Content',
        exact: true,
      }),
    )
  ).click();
  await (await reveal(page.getByLabel('First name', { exact: true }))).focus();
  await expect(page.getByLabel('First name', { exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Last name', { exact: true })).toBeFocused();
  expect(pageErrors).toEqual([]);
  await visitor.close();
});

test('visual business presets, collapsed sections and partial country-code entry stay editable', async ({
  page,
}, info) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await login(page);
  await page.goto('/dashboard/cards/new');
  await choose(page, 'Create a card for', 'agency');
  await page.getByLabel('Internal card name').fill('Agency regression');
  await page.getByRole('button', { name: 'Create card', exact: true }).click();
  await expect(page).toHaveURL(/\/edit$/);
  const id = new URL(page.url()).pathname.split('/')[3]!;
  await page
    .getByLabel('Company, agency or organization name', { exact: true })
    .fill('North Studio');
  await (
    await reveal(
      page.getByRole('button', {
        name: 'Add contact',
        exact: true,
        includeHidden: true,
      }),
    )
  ).click();
  await choose(page, 'Contact 1 type', 'phone');
  await page.getByLabel('Contact 1 value').fill('1712345678');
  const country = page.getByLabel('Contact 1 country code');
  await country.fill('+');
  await saved(page);
  await expect(page).toHaveURL(/\/edit$/);
  await country.pressSequentially('880', { delay: 100 });
  await saved(page);
  expect((await card(page, id)).draft.contacts[0]?.countryCode).toBe('+880');
  await page.getByText('Design studio', { exact: true }).click();
  await expect(page.locator('details[name="card-editor"][open]')).toHaveCount(
    1,
  );
  const gallery = page.getByRole('group', {
    name: 'Professional page presets',
    exact: true,
  });
  await expect(gallery.locator('.appearance-thumbnail')).toHaveCount(10);
  await gallery.getByRole('button', { name: /Agency/ }).click();
  await saved(page);
  expect((await card(page, id)).draft.profile.entityType).toBe('agency');
  expect((await card(page, id)).draft.profile.displayName).toBe('North Studio');
  await page.screenshot({
    path: info.outputPath('visual-business-presets.png'),
    fullPage: true,
  });
  await page.getByRole('button', { name: 'Collapse all', exact: true }).click();
  await expect(page.locator('details[name="card-editor"][open]')).toHaveCount(
    0,
  );
  await page.getByRole('button', { name: '2. QR design', exact: true }).click();
  const qr = page.getByRole('group', {
    name: 'QR starting designs',
    exact: true,
  });
  await expect(qr.getByRole('button', { name: /^Use / })).toHaveCount(8);
  await expect(qr.getByRole('img').first()).toBeVisible({ timeout: 30000 });
  await qr.getByRole('button', { name: 'Use Corporate', exact: true }).click();
  await expect(
    qr.getByRole('button', { name: 'Use Corporate', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText(/Preview unavailable/)).toHaveCount(0);
  expect(errors).toEqual([]);
});
