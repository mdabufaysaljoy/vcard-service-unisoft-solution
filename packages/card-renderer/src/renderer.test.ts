import { expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { emptyDraft, projectPublicContent } from '@vcard/contracts';
import { PublicCardView, contactHref, accentTextColor } from './index.js';
it('escapes plain text and never turns an invalid draft URL into an executable link', () => {
  const draft = emptyDraft();
  draft.profile.displayName = '<script>alert(1)</script>';
  draft.contacts = [
    {
      id: '861c9ec3-963d-41ef-bf76-3135361fd3bc',
      kind: 'website',
      value: 'javascript:alert(1)',
      label: '<img onerror=alert(1)>',
      visible: true,
    },
  ];
  const html = renderToStaticMarkup(
    createElement(PublicCardView, { content: projectPublicContent(draft) }),
  );
  expect(html).toContain('&lt;script&gt;');
  expect(html).not.toContain('<script>');
  expect(html).not.toContain('href="javascript:');
  expect(html).toContain('vcard-invalid-contact');
});
it('encodes email and telephone actions and refuses embedded credentials', () => {
  expect(contactHref('email', 'a+tag@example.test')).toBe(
    'mailto:a%2Btag%40example.test',
  );
  expect(contactHref('phone', '+880 (123) 456-789')).toBe('tel:+880123456789');
  expect(
    contactHref('website', 'https://user:pass@example.test'),
  ).toBeUndefined();
  expect(contactHref('website', 'https://example.test/path')).toBe(
    'https://example.test/path',
  );
  expect(accentTextColor('#ffffff')).toBe('#000000');
  expect(accentTextColor('#000000')).toBe('#ffffff');
});

it('renders every template and gallery layout with minimal/maximal Unicode content without raw HTML', async () => {
  const { templates, galleryLayouts } = await import('@vcard/contracts');
  for (const template of templates) {
    const d = emptyDraft();
    d.appearance.template = template;
    const minimal = renderToStaticMarkup(
      createElement(PublicCardView, { content: projectPublicContent(d) }),
    );
    expect(minimal).toContain(`vcard-${template}`);
    d.profile.displayName = 'বাংলা নাম '.repeat(12);
    d.summary = 'Unicode summary\nSecond line';
    d.professional.firstName = 'বাংলা';
    d.professional.lastName = 'নাম';
    d.professional.richSummary = [
      {
        id: '861c9ec3-963d-41ef-bf76-3135361fd3bc',
        text: 'প্রকৌশলী <literal',
        bold: true,
        italic: true,
        underline: true,
        align: 'center',
        size: 'large',
        color: '#112233',
      },
    ];
    d.professional.social.links = [
      {
        id: '861c9ec3-963d-41ef-bf76-3135361fd3bc',
        platform: 'GitHub',
        label: 'কোড',
        value: 'example',
        visible: true,
      },
    ];
    d.professional.media.gallery = Array.from({ length: 20 }, (_, i) => ({
      id: `861c9ec3-963d-41ef-bf76-${String(i).padStart(12, '0')}`,
      assetId: '861c9ec3-963d-41ef-bf76-3135361fd3bc',
      alt: 'ছবি',
      caption: 'Caption',
    }));
    for (const layout of galleryLayouts) {
      d.professional.media.layout = layout;
      const content = projectPublicContent(d);
      const preview = renderToStaticMarkup(
        createElement(PublicCardView, { content }),
      );
      const published = renderToStaticMarkup(
        createElement(PublicCardView, {
          content: JSON.parse(JSON.stringify(content)),
        }),
      );
      expect(preview).toBe(published);
      expect(preview).toContain(`vcard-gallery-${layout}`);
      expect(preview).toContain('বাংলা');
      expect(preview).toContain('https://github.com/example');
      expect(preview).not.toContain('<script>');
    }
  }
});
