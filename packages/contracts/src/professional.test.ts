import { randomUUID } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import {
  emptyDraft,
  draftSchema,
  publishDraftSchema,
  projectPublicContent,
  publicContentSchema,
  publicAssetIds,
} from './cards.js';
import {
  templates,
  socialPlatforms,
  socialUrl,
  directionsUrl,
  emptyProfessional,
} from './professional.js';
describe('professional canonical content', () => {
  it('reads original Phase 2 documents with defaults and no identity/content loss', () => {
    const old = {
      schemaVersion: 1,
      profile: {
        displayName: 'পুরনো পরিচয়',
        title: 'Title',
        organization: 'Org',
      },
      contacts: [],
      summary: 'Old summary',
      appearance: {
        version: 1,
        template: 'standard',
        accent: '#166657',
        align: 'left',
      },
      sections: [
        { id: 'profile', visible: true },
        { id: 'contacts', visible: true },
        { id: 'summary', visible: true },
      ],
    };
    const restored = draftSchema.parse(old);
    expect(restored.professional).toEqual(emptyProfessional());
    expect(restored.profile).toEqual(old.profile);
    expect(restored.summary).toBe(old.summary);
    expect(
      publicContentSchema.parse({
        ...projectPublicContent(restored),
        professional: undefined,
      }).professional.media.gallery,
    ).toEqual([]);
  });
  it('switches every template without altering canonical content', () => {
    const d = emptyDraft();
    d.profile.displayName = 'নাম';
    d.summary = 'A long summary';
    const original = structuredClone(d);
    for (const template of templates) {
      d.appearance.template = template;
      expect(draftSchema.parse(d).summary).toBe(original.summary);
      expect(draftSchema.parse(d).profile).toEqual(original.profile);
    }
  });
  it('rejects HTML, scripts, CSS, unsafe structure and excessive rich text', () => {
    for (const text of [
      '<script>alert(1)</script>',
      '<img src=x onerror=alert(1)>',
      '<iframe src=x></iframe>',
    ]) {
      const d = emptyDraft();
      d.professional.richSummary = [
        {
          id: randomUUID(),
          text,
          bold: false,
          italic: false,
          underline: false,
          align: 'left',
          size: 'normal',
          color: null,
        },
      ];
      expect(draftSchema.safeParse(d).success).toBe(false);
    }
    const d = emptyDraft();
    const rich = {
      id: randomUUID(),
      text: 'x'.repeat(1100),
      bold: true,
      italic: true,
      underline: true,
      align: 'right' as const,
      size: 'large' as const,
      color: '#123456',
    };
    d.professional.richSummary = [rich, { ...rich, id: randomUUID() }];
    expect(draftSchema.safeParse(d).success).toBe(false);
    expect(
      draftSchema.safeParse({
        ...emptyDraft(),
        professional: { ...emptyProfessional(), html: '<b>x</b>' },
      }).success,
    ).toBe(false);
  });
  it('bounds gallery/companies/roles/social/actions, coordinates, colors and welcome', () => {
    const d = emptyDraft();
    d.professional.media.gallery = Array.from({ length: 21 }, () => ({
      id: randomUUID(),
      assetId: randomUUID(),
      alt: '',
      caption: '',
    }));
    expect(draftSchema.safeParse(d).success).toBe(false);
    for (const professional of [
      {
        ...emptyProfessional(),
        location: { ...emptyProfessional().location, latitude: 91 },
      },
      {
        ...emptyProfessional(),
        welcome: { ...emptyProfessional().welcome, seconds: 2.6 },
      },
    ])
      expect(
        draftSchema.safeParse({ ...emptyDraft(), professional }).success,
      ).toBe(false);
    expect(
      draftSchema.safeParse({
        ...emptyDraft(),
        appearance: { ...d.appearance, background: 'url(javascript:x)' },
      }).success,
    ).toBe(false);
  });
  it('validates partial entries at publication and accepts complete repeated Unicode data', () => {
    const d = emptyDraft();
    d.profile.displayName = 'রহিম উদ্দিন';
    const role = randomUUID();
    d.professional.companies = [
      {
        id: randomUUID(),
        name: 'প্রতিষ্ঠান',
        website: 'https://example.test',
        description: 'Unicode কোম্পানি',
        roles: [{ id: role, title: 'প্রকৌশলী' }],
        primaryRoleId: role,
        primary: true,
        visible: true,
      },
    ];
    d.professional.social.links = [
      {
        id: randomUUID(),
        platform: 'GitHub',
        value: '@example',
        label: 'Code',
        visible: true,
      },
    ];
    d.professional.location = {
      ...d.professional.location,
      mode: 'full',
      city: 'ঢাকা',
      country: 'বাংলাদেশ',
      showMap: true,
    };
    expect(publishDraftSchema.safeParse(d).success).toBe(true);
    d.professional.companies[0]!.website = 'javascript:alert(1)';
    expect(draftSchema.safeParse(d).success).toBe(true);
    expect(publishDraftSchema.safeParse(d).success).toBe(false);
  });
  it('supports every named social platform with HTTPS, normalizes supported handles and refuses unsafe schemes', () => {
    for (const platform of socialPlatforms) {
      expect(socialUrl(platform, 'https://example.test/safe')).toBe(
        'https://example.test/safe',
      );
      for (const bad of [
        'javascript:alert(1)',
        'data:text/html,x',
        'http://example.test',
        'https://user:secret@example.test',
        '../path',
      ])
        expect(socialUrl(platform, bad)).toBeUndefined();
    }
    expect(socialUrl('Twitter/X', '@example')).toBe('https://x.com/example');
    expect(socialUrl('X', '@example')).toBe('https://x.com/example');
    expect(socialUrl('Twitter', '@example')).toBe('https://x.com/example');
    expect(socialUrl('GitHub', '@example')).toBe('https://github.com/example');
    expect(socialUrl('WhatsApp', '+880123456789')).toBe(
      'https://wa.me/880123456789',
    );
    expect(socialUrl('Website', '@example')).toBeUndefined();
  });
  it('projects only explicitly visible blocks and approved media; QR logos and hidden fields stay private', () => {
    const d = emptyDraft(),
      hidden = randomUUID(),
      cover = randomUUID();
    d.professional.media = {
      avatar: hidden,
      cover,
      qrLogo: randomUUID(),
      gallery: [
        {
          id: randomUUID(),
          assetId: randomUUID(),
          alt: 'Private gallery',
          caption: '',
        },
      ],
      layout: 'balanced',
    };
    d.professional.firstName = 'Private given name';
    d.professional.location = {
      ...d.professional.location,
      mode: 'full',
      street: 'Private street',
    };
    d.sections = d.sections.map((s) => ({
      ...s,
      visible: s.id === 'contacts',
    }));
    let content = projectPublicContent(d);
    expect(publicAssetIds(content)).toEqual([]);
    expect(JSON.stringify(content)).not.toContain('Private');
    expect(JSON.stringify(content)).not.toContain(hidden);
    expect(JSON.stringify(content)).not.toContain(d.professional.media.qrLogo);
    d.sections = d.sections.map((s) => ({ ...s, visible: s.id === 'profile' }));
    content = projectPublicContent(d);
    expect(publicAssetIds(content)).toEqual([hidden, cover]);
    d.professional.firstName = '   ';
    d.professional.lastName = ' Name ';
    expect(projectPublicContent(d).professional).toMatchObject({
      firstName: '',
      lastName: 'Name',
    });
  });
  it('builds directions only with deliberate public map visibility', () => {
    const location = {
      ...emptyProfessional().location,
      mode: 'coordinates' as const,
      latitude: 23.8,
      longitude: 90.4,
    };
    expect(directionsUrl(location)).toBeUndefined();
    expect(directionsUrl({ ...location, showMap: true })).toContain(
      '23.8%2C90.4',
    );
  });
});

it('preserves public phone prefixes/primary/type and does not leak hidden location through shortcuts', () => {
  const d = emptyDraft();
  const id = randomUUID();
  d.contacts = [
    {
      id,
      kind: 'phone',
      label: 'Mobile',
      value: '123456789',
      visible: true,
      primary: true,
      countryCode: '+880',
      type: 'mobile',
    },
  ];
  const p = projectPublicContent(d);
  expect(p.contacts[0]).toMatchObject({
    countryCode: '+880',
    primary: true,
    type: 'mobile',
  });
  d.professional.location = {
    ...d.professional.location,
    mode: 'full',
    street: 'PRIVATE_ADDRESS',
    showMap: true,
  };
  d.professional.actions = [
    {
      id: randomUUID(),
      kind: 'directions',
      contactId: null,
      label: 'Directions',
      url: '',
      visible: true,
    },
  ];
  d.sections = d.sections.map((s) => ({ ...s, visible: s.id !== 'address' }));
  expect(JSON.stringify(projectPublicContent(d))).not.toContain(
    'PRIVATE_ADDRESS',
  );
  expect(projectPublicContent(d).professional.actions).toEqual([]);
});
