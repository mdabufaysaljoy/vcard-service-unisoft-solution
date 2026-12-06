import { z } from 'zod';
import { qrDesignSchema, emptyQrDesign } from './qr.js';
import {
  templates,
  hexSchema,
  professionalSchema,
  emptyProfessional,
  companySchema,
  locationSchema,
  galleryItemSchema,
  socialLinkSchema,
  richParagraphSchema,
  welcomeSchema,
  downloadSchema,
  httpsUrl,
  socialUrl,
  directionsUrl,
} from './professional.js';

export const cardStatuses = [
  'draft',
  'published',
  'unpublished',
  'archived',
] as const;
export const sectionIds = [
  'profile',
  'contacts',
  'summary',
  'companies',
  'address',
  'gallery',
  'social',
  'actions',
] as const;
export const appearanceSchema = z
  .object({
    version: z.literal(1),
    template: z.enum(templates),
    themeVersion: z.literal(1).default(1),
    secondary: hexSchema.default('#e7f0ed'),
    background: hexSchema.default('#ffffff'),
    heading: hexSchema.default('#182c3b'),
    body: hexSchema.default('#465e6d'),
    navigation: hexSchema.default('#166657'),
    font: z.enum(['sans', 'serif', 'mono']).default('sans'),
    bodySize: z.number().int().min(12).max(22).default(16),
    headingSize: z.number().int().min(24).max(48).default(30),
    accent: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a six-digit hex color'),
    align: z.enum(['left', 'center']),
  })
  .strict();
const profileSchema = z
  .object({
    entityType: z
      .enum(['individual', 'company', 'agency', 'organization'])
      .optional(),
    displayName: z.string().max(120),
    title: z.string().max(120),
    organization: z.string().max(160),
  })
  .strict();
export const contactSchema = z
  .object({
    id: z.uuid(),
    kind: z.enum(['phone', 'email', 'website']),
    label: z.string().max(50),
    value: z.string().max(2048),
    visible: z.boolean(),
    primary: z.boolean().optional(),
    countryCode: z.string().max(12).optional(),
    type: z
      .enum(['mobile', 'work', 'home', 'fax', 'other', 'custom'])
      .optional(),
  })
  .strict();
export const draftSchema = z
  .object({
    schemaVersion: z.literal(1),
    profile: profileSchema,
    contacts: z.array(contactSchema).max(10),
    summary: z.string().max(2000),
    professional: professionalSchema.default(emptyProfessional),
    qr: qrDesignSchema.default(emptyQrDesign),
    appearance: appearanceSchema,
    sections: z
      .array(
        z.object({ id: z.enum(sectionIds), visible: z.boolean() }).strict(),
      )
      .min(3)
      .max(8),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      new Set(value.sections.map((item) => item.id)).size !==
      value.sections.length
    )
      ctx.addIssue({
        code: 'custom',
        path: ['sections'],
        message: 'Sections must not repeat',
      });
    if (
      new Set(value.contacts.map((item) => item.id)).size !==
      value.contacts.length
    )
      ctx.addIssue({
        code: 'custom',
        path: ['contacts'],
        message: 'Contact IDs must be unique',
      });
  });
export type CardDraft = z.infer<typeof draftSchema>;
export const publishDraftSchema = draftSchema.superRefine((value, ctx) => {
  if (
    !value.profile.displayName.trim() &&
    !value.profile.organization.trim() &&
    !value.professional.firstName.trim() &&
    !value.professional.lastName.trim()
  )
    ctx.addIssue({
      code: 'custom',
      path: ['profile', 'displayName'],
      message: 'Enter a name or organization before publishing',
    });
  const p = value.professional;
  if (value.qr.logo.kind === 'custom' && !value.qr.logo.assetId)
    ctx.addIssue({
      code: 'custom',
      path: ['qr', 'logo', 'assetId'],
      message: 'Upload a QR logo or choose no logo',
    });
  const issue = (path: (string | number)[], message: string) =>
    ctx.addIssue({ code: 'custom', path: ['professional', ...path], message });
  p.companies.forEach((company, i) => {
    if (!company.name.trim())
      issue(
        ['companies', i, 'name'],
        'Enter a company name or remove this entry',
      );
    if (company.website && !httpsUrl(company.website))
      issue(['companies', i, 'website'], 'Use an HTTPS company URL');
  });
  p.social.links.forEach((link, i) => {
    if (!socialUrl(link.platform, link.value))
      issue(
        ['social', 'links', i, 'value'],
        'Enter a valid HTTPS URL or supported handle',
      );
  });
  p.actions.forEach((a, i) => {
    if (!a.label.trim())
      issue(['actions', i, 'label'], 'Enter an action label');
    if (a.kind === 'custom' && !httpsUrl(a.url))
      issue(['actions', i, 'url'], 'Use an HTTPS action URL');
    if (
      ['phone', 'email', 'website'].includes(a.kind) &&
      !value.contacts.some(
        (c) =>
          c.id === a.contactId &&
          c.kind === a.kind &&
          c.visible &&
          c.value.trim(),
      )
    )
      issue(['actions', i, 'contactId'], 'Select a visible matching contact');
  });
  if (p.location.mode === 'map' && !httpsUrl(p.location.mapUrl))
    issue(['location', 'mapUrl'], 'Use an HTTPS map URL');
  if (p.location.directionsUrl?.trim() && !httpsUrl(p.location.directionsUrl))
    issue(['location', 'directionsUrl'], 'Use an HTTPS directions URL');
  if (
    p.location.mode === 'full' &&
    ![p.location.street, p.location.city, p.location.country].some((v) =>
      v.trim(),
    )
  )
    issue(['location', 'street'], 'Enter an address or choose no location');
  if (
    p.location.mode === 'coordinates' &&
    (p.location.latitude === null || p.location.longitude === null)
  )
    issue(['location', 'latitude'], 'Enter latitude and longitude');
  if (p.welcome.enabled && !p.welcome.assetId)
    issue(
      ['welcome', 'assetId'],
      'Upload a welcome image or disable the welcome screen',
    );
  for (const kind of ['phone', 'email', 'website'])
    if (value.contacts.filter((c) => c.kind === kind && c.primary).length > 1)
      ctx.addIssue({
        code: 'custom',
        path: ['contacts'],
        message: 'Select only one primary entry per contact type',
      });
  for (const [index, contact] of value.contacts.entries()) {
    const entry = contact.value.trim();
    if (!entry) continue;
    if (
      contact.kind === 'phone' &&
      contact.countryCode &&
      !/^\+[0-9]{1,4}$/.test(contact.countryCode)
    )
      ctx.addIssue({
        code: 'custom',
        path: ['contacts', index, 'countryCode'],
        message: 'Use + followed by 1–4 digits, such as +880',
      });
    let valid = false;
    if (contact.kind === 'email')
      valid = z.email().max(254).safeParse(entry).success;
    if (contact.kind === 'phone') valid = /^\+?[0-9 ().-]{3,40}$/.test(entry);
    if (contact.kind === 'website') {
      try {
        const url = new URL(entry);
        valid = url.protocol === 'https:' && !url.username && !url.password;
      } catch {
        valid = false;
      }
    }
    if (!valid)
      ctx.addIssue({
        code: 'custom',
        path: ['contacts', index, 'value'],
        message:
          contact.kind === 'website'
            ? 'Use an HTTPS URL without embedded credentials'
            : `Enter a valid ${contact.kind}`,
      });
  }
});
const reserved = new Set([
  'admin',
  'api',
  'auth',
  'assets',
  'dashboard',
  'health',
  'ready',
  'login',
  'logout',
  'settings',
  'security',
  'new',
  'public',
  'templates',
  'media',
  'folders',
  'domains',
  'imports',
  'contact',
  'q',
  'v',
]);
export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(64)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    'Use lowercase letters, numbers and single hyphens',
  )
  .refine((value) => !reserved.has(value), 'This alias is reserved');
export const revisionSchema = z
  .object({ expectedRevision: z.number().int().min(1) })
  .strict();
export const createCardSchema = z
  .object({
    label: z.string().trim().min(1).max(120),
    entityType: profileSchema.shape.entityType,
  })
  .strict();
export const saveDraftSchema = createCardSchema
  .omit({ entityType: true })
  .extend({ expectedRevision: z.number().int().min(1), draft: draftSchema })
  .strict();
export const changeSlugSchema = revisionSchema
  .extend({ slug: slugSchema.nullable() })
  .strict();
export const publicProfessionalSchema = z
  .object({
    version: z.literal(1),
    firstName: z.string().max(100),
    lastName: z.string().max(100),
    richSummary: z.array(richParagraphSchema).max(20),
    companies: z.array(companySchema).max(10),
    location: locationSchema,
    media: z
      .object({
        avatar: z.uuid().nullable(),
        cover: z.uuid().nullable(),
        gallery: z.array(galleryItemSchema).max(20),
        layout: z.enum([
          'carousel',
          'vertical',
          'balanced',
          'mosaic',
          'filmstrip',
          'spotlight',
          'tiles',
          'editorial',
        ]),
      })
      .strict(),
    social: z
      .object({
        heading: z.string().max(80),
        showLabels: z.boolean(),
        links: z.array(socialLinkSchema).max(50),
      })
      .strict(),
    actions: z
      .array(
        z
          .object({
            id: z.uuid(),
            label: z.string().max(80),
            href: z.string().max(4096),
          })
          .strict(),
      )
      .max(20),
    welcome: welcomeSchema,
    download: downloadSchema,
  })
  .strict();
function emptyPublicProfessional() {
  const p = emptyProfessional();
  return {
    version: 1 as const,
    firstName: '',
    lastName: '',
    richSummary: [],
    companies: [],
    location: p.location,
    media: { avatar: null, cover: null, gallery: [], layout: p.media.layout },
    social: { ...p.social, links: [] },
    actions: [],
    welcome: p.welcome,
    download: p.download,
  };
}
export const publicContentSchema = z
  .object({
    schemaVersion: z.literal(1),
    profile: profileSchema.nullable(),
    contacts: z.array(contactSchema.omit({ visible: true })).max(10),
    summary: z.string().max(2000),
    appearance: appearanceSchema,
    sections: z.array(z.enum(sectionIds)).max(8),
    professional: publicProfessionalSchema.default(emptyPublicProfessional),
  })
  .strict();
export type PublicContent = z.infer<typeof publicContentSchema>;
export const publicCardSchema = z
  .object({
    publicId: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
    content: publicContentSchema,
  })
  .strict();
export type PublicCard = z.infer<typeof publicCardSchema>;
export const cardSchema = z
  .object({
    id: z.uuid(),
    publicId: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
    label: z.string(),
    folderId: z.uuid().nullable().default(null),
    status: z.enum(cardStatuses),
    revision: z.number().int().min(1),
    draft: draftSchema,
    slug: slugSchema.nullable(),
    stableUrl: z.url(),
    shareUrl: z.url(),
    updatedAt: z.iso.datetime(),
    publishedAt: z.iso.datetime().nullable(),
  })
  .strict();
export type Card = z.infer<typeof cardSchema>;
export const cardListItemSchema = cardSchema
  .omit({ draft: true })
  .extend({
    metrics: z
      .object({
        pageViews: z.number(),
        qrVisits: z.number(),
        downloads: z.number(),
      })
      .strict()
      .nullable()
      .optional(),
    displayName: z.string(),
    organization: z.string(),
    appearance: appearanceSchema,
  })
  .strict();
export const cardListSchema = z
  .object({
    items: z.array(cardListItemSchema),
    page: z.number().int(),
    pageSize: z.number().int(),
    total: z.number().int(),
  })
  .strict();
export type CardList = z.infer<typeof cardListSchema>;
export const cardQuerySchema = z
  .object({
    q: z.string().trim().max(2048).default(''),
    folderId: z
      .union([z.literal('all'), z.literal('unassigned'), z.uuid()])
      .default('all'),
    status: z.enum(['all', ...cardStatuses]).default('all'),
    template: z.enum(['all', ...templates]).default('all'),
    sort: z.enum(['updated', 'name']).default('updated'),
    page: z.coerce.number().int().min(1).max(10000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    view: z.enum(['grid', 'list']).default('grid'),
  })
  .strict();
export function emptyDraft(): CardDraft {
  return {
    schemaVersion: 1,
    profile: { displayName: '', title: '', organization: '' },
    contacts: [],
    summary: '',
    professional: emptyProfessional(),
    qr: emptyQrDesign(),
    appearance: {
      version: 1,
      template: 'standard',
      themeVersion: 1,
      secondary: '#eceeff',
      background: '#ffffff',
      heading: '#0b0e24',
      body: '#5a6183',
      navigation: '#2b4bff',
      font: 'sans',
      bodySize: 16,
      headingSize: 30,
      accent: '#2b4bff',
      align: 'left',
    },
    sections: sectionIds.map((id) => ({ id, visible: true })),
  };
}
/** Explicit allowlist projection, shared by draft preview and publication. */
export function projectPublicContent(input: CardDraft): PublicContent {
  const draft = draftSchema.parse(input);
  const p = draft.professional;
  const visible = new Set(
    draft.sections.filter((item) => item.visible).map((item) => item.id),
  );
  return {
    schemaVersion: 1,
    profile: visible.has('profile') ? { ...draft.profile } : null,
    contacts: visible.has('contacts')
      ? draft.contacts
          .filter((item) => item.visible && item.value.trim())
          .map((item) => ({
            id: item.id,
            kind: item.kind,
            label: item.label.trim(),
            value: item.value.trim(),
            ...(item.primary !== undefined ? { primary: item.primary } : {}),
            ...(item.countryCode !== undefined
              ? { countryCode: item.countryCode }
              : {}),
            ...(item.type !== undefined ? { type: item.type } : {}),
          }))
      : [],
    summary: visible.has('summary')
      ? p.richSummary.length
        ? p.richSummary.map((p) => p.text).join('\n')
        : draft.summary.trim()
      : '',
    professional: projectProfessional(draft, visible),
    appearance: { ...draft.appearance },
    sections: draft.sections
      .filter((item) => item.visible)
      .map((item) => item.id),
  };
}

function projectProfessional(
  draft: CardDraft,
  visible: Set<string>,
): z.infer<typeof publicProfessionalSchema> {
  const p = draft.professional,
    empty = emptyPublicProfessional();
  const contacts = visible.has('contacts')
    ? draft.contacts.filter((c) => c.visible && c.value.trim())
    : [];
  return {
    version: 1,
    firstName: visible.has('profile') ? p.firstName.trim() : '',
    lastName: visible.has('profile') ? p.lastName.trim() : '',
    richSummary: visible.has('summary') ? p.richSummary : [],
    companies: visible.has('companies')
      ? p.companies.filter((c) => c.visible && c.name.trim())
      : [],
    location: visible.has('address') ? p.location : empty.location,
    media: {
      avatar: visible.has('profile') ? p.media.avatar : null,
      cover: visible.has('profile') ? p.media.cover : null,
      gallery: visible.has('gallery') ? p.media.gallery : [],
      layout: p.media.layout,
    },
    social: visible.has('social')
      ? {
          ...p.social,
          links: p.social.links.filter(
            (l) => l.visible && socialUrl(l.platform, l.value),
          ),
        }
      : empty.social,
    actions: visible.has('actions')
      ? p.actions
          .filter((a) => a.visible)
          .flatMap((a) => {
            const c = contacts.find(
              (c) => c.id === a.contactId && c.kind === a.kind,
            );
            const href =
              a.kind === 'custom'
                ? httpsUrl(a.url)
                : a.kind === 'directions'
                  ? visible.has('address')
                    ? directionsUrl(p.location)
                    : undefined
                  : c
                    ? contactUrl(c.kind, c.value, c.countryCode)
                    : undefined;
            return href ? [{ id: a.id, label: a.label, href }] : [];
          })
      : [],
    welcome: p.welcome.enabled ? p.welcome : empty.welcome,
    download: p.download,
  };
}
export function contactUrl(
  kind: string,
  value: string,
  countryCode = '',
): string | undefined {
  if (kind === 'phone' && /^\+?[0-9 ().-]{3,40}$/.test(value)) {
    if (
      !value.startsWith('+') &&
      countryCode &&
      !/^\+[0-9]{1,4}$/.test(countryCode)
    )
      return undefined;
    const n = value.replace(/[ ().-]/g, '');
    return `tel:${n.startsWith('+') ? n : countryCode + n}`;
  }
  if (kind === 'email' && z.email().safeParse(value).success)
    return `mailto:${encodeURIComponent(value)}`;
  if (kind === 'website') return httpsUrl(value);
  return undefined;
}
export function draftAssetIds(draft: CardDraft): string[] {
  const p = draftSchema.parse(draft).professional;
  return [
    ...new Set(
      [
        p.media.avatar,
        p.media.cover,
        p.media.qrLogo,
        draft.qr?.logo.assetId ?? null,
        p.welcome.assetId,
        ...p.media.gallery.map((i) => i.assetId),
      ].filter((id): id is string => id !== null),
    ),
  ];
}
export function publicAssetIds(content: PublicContent): string[] {
  const p = content.professional;
  return [
    ...new Set(
      [
        p.media.avatar,
        p.media.cover,
        p.welcome.enabled ? p.welcome.assetId : null,
        ...p.media.gallery.map((i) => i.assetId),
      ].filter((id): id is string => id !== null),
    ),
  ];
}
