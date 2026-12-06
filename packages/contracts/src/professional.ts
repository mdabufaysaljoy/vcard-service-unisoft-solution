import { z } from 'zod';
export const hexSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Use a six-digit hex color');
export const templates = [
  'standard',
  'wave',
  'hero',
  'arch',
  'split',
  'fade',
  'executive',
  'minimal',
  'creative',
  'portrait',
  'portfolio',
  'nocturne',
] as const;
export const galleryLayouts = [
  'carousel',
  'vertical',
  'balanced',
  'mosaic',
  'filmstrip',
  'spotlight',
  'tiles',
  'editorial',
] as const;
export const socialPlatforms = [
  'Dribbble',
  'Facebook',
  'Flickr',
  'GitHub',
  'Google Reviews',
  'LINE',
  'LinkedIn',
  'Pinterest',
  'Reddit',
  'Skype',
  'Snapchat',
  'Tripadvisor',
  'Tumblr',
  'Twitter/X',
  'Vimeo',
  'VK',
  'Website',
  'Xing',
  'YouTube',
  'Instagram',
  'TikTok',
  'WhatsApp',
  'Telegram',
  'Messenger',
  'Yelp',
  'Uber Eats',
  'Postmates',
  'OpenTable',
  'Spotify',
  'SoundCloud',
  'Apple Music',
  'Signal',
  'Viber',
  'Trustpilot',
  'WeChat',
  'Discord',
] as const;
export type SocialPlatform = (typeof socialPlatforms)[number];
export function httpsUrl(value: string): string | undefined {
  try {
    const u = new URL(value.trim());
    if (u.protocol === 'https:' && !u.username && !u.password && u.hostname)
      return u.href;
  } catch {
    /* Incomplete drafts are allowed. */
  }
  return undefined;
}
/** Registry is data only: no provider request, script or embed is ever executed. */
export const socialRegistry: Readonly<Partial<Record<SocialPlatform, string>>> =
  {
    GitHub: 'https://github.com/',
    Instagram: 'https://www.instagram.com/',
    'Twitter/X': 'https://x.com/',
    Telegram: 'https://t.me/',
    TikTok: 'https://www.tiktok.com/@',
    LinkedIn: 'https://www.linkedin.com/in/',
    YouTube: 'https://www.youtube.com/@',
    Dribbble: 'https://dribbble.com/',
    Facebook: 'https://www.facebook.com/',
    Pinterest: 'https://www.pinterest.com/',
    Reddit: 'https://www.reddit.com/user/',
    Vimeo: 'https://vimeo.com/',
    Tumblr: 'https://www.tumblr.com/',
    Snapchat: 'https://www.snapchat.com/add/',
    WhatsApp: 'https://wa.me/',
  };
export function socialUrl(
  platform: SocialPlatform | 'Twitter' | 'X',
  value: string,
): string | undefined {
  if (platform === 'Twitter' || platform === 'X') platform = 'Twitter/X';
  const input = value.trim();
  const url = httpsUrl(input);
  if (url) return url;
  const handle = input.replace(/^@/, '');
  const prefix = socialRegistry[platform];
  if (!prefix || !/^[\p{L}\p{N}_.+-]{1,100}$/u.test(handle)) return undefined;
  if (platform === 'WhatsApp' && !/^\+?[0-9]{5,20}$/.test(handle))
    return undefined;
  return (
    prefix +
    encodeURIComponent(
      platform === 'WhatsApp' ? handle.replace(/^\+/, '') : handle,
    )
  );
}
const text = (max: number) => z.string().max(max);
const id = z.uuid();
export const richParagraphSchema = z
  .object({
    id,
    text: text(2000).refine(
      (v) => !/<\/?[a-z][^>]*>/i.test(v),
      'Use plain text and formatting controls, not HTML',
    ),
    bold: z.boolean(),
    italic: z.boolean(),
    underline: z.boolean(),
    align: z.enum(['left', 'center', 'right']),
    size: z.enum(['small', 'normal', 'large']),
    color: hexSchema.nullable(),
  })
  .strict();
export type RichParagraph = z.infer<typeof richParagraphSchema>;
export const companySchema = z
  .object({
    id,
    name: text(160),
    website: text(2048),
    description: text(1000),
    roles: z.array(z.object({ id, title: text(120) }).strict()).max(5),
    primaryRoleId: id.nullable(),
    primary: z.boolean(),
    visible: z.boolean(),
  })
  .strict()
  .superRefine((v, c) => {
    if (v.primaryRoleId && !v.roles.some((r) => r.id === v.primaryRoleId))
      c.addIssue({
        code: 'custom',
        path: ['primaryRoleId'],
        message: 'Select a role from this company',
      });
    if (new Set(v.roles.map((r) => r.id)).size !== v.roles.length)
      c.addIssue({
        code: 'custom',
        path: ['roles'],
        message: 'Role IDs must be unique',
      });
  });
export const locationSchema = z
  .object({
    mode: z.enum(['none', 'full', 'map', 'coordinates']),
    street: text(160),
    houseNumber: text(40),
    postalCode: text(40),
    city: text(100),
    state: text(100),
    country: text(100),
    streetNumberFirst: z.boolean(),
    label: text(120),
    addressLine: text(240).optional(),
    mapUrl: text(2048),
    directionsUrl: text(2048).optional(),
    directionsLabel: text(80).optional(),
    latitude: z.number().min(-90).max(90).nullable(),
    longitude: z.number().min(-180).max(180).nullable(),
    showMap: z.boolean(),
  })
  .strict();
export type Location = z.infer<typeof locationSchema>;
export function locationText(location: Location): string {
  if (location.mode === 'none') return '';
  if (location.mode === 'map')
    return location.addressLine?.trim() || location.label || 'Location';
  if (location.mode === 'coordinates')
    return (
      location.addressLine?.trim() ||
      location.label ||
      `${location.latitude ?? ''}, ${location.longitude ?? ''}`
    );
  const street = (
    location.streetNumberFirst
      ? [location.houseNumber, location.street]
      : [location.street, location.houseNumber]
  )
    .filter(Boolean)
    .join(' ');
  const full = [
    street,
    location.city,
    location.state,
    location.postalCode,
    location.country,
  ]
    .filter(Boolean)
    .join(', ');
  return location.addressLine?.trim() || full;
}
export function directionsUrl(location: Location): string | undefined {
  if (!location.showMap || location.mode === 'none') return undefined;
  if (location.directionsUrl?.trim()) return httpsUrl(location.directionsUrl);
  if (location.mode === 'map') return httpsUrl(location.mapUrl);
  const destination =
    location.mode === 'coordinates'
      ? location.latitude !== null && location.longitude !== null
        ? `${location.latitude},${location.longitude}`
        : ''
      : locationText(location);
  return destination
    ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`
    : undefined;
}
export const galleryItemSchema = z
  .object({ id, assetId: id, alt: text(240), caption: text(500) })
  .strict();
export const actionSchema = z
  .object({
    id,
    kind: z.enum(['phone', 'email', 'website', 'directions', 'custom']),
    contactId: id.nullable(),
    label: text(80),
    url: text(2048),
    visible: z.boolean(),
  })
  .strict();
export const socialLinkSchema = z
  .object({
    id,
    platform: z.preprocess(
      (v) =>
        typeof v === 'string' && ['twitter', 'x'].includes(v.toLowerCase())
          ? 'Twitter/X'
          : v,
      z.enum(socialPlatforms),
    ),
    value: text(2048),
    label: text(80),
    visible: z.boolean(),
  })
  .strict();
export const welcomeSchema = z
  .object({
    enabled: z.boolean(),
    assetId: id.nullable(),
    alt: text(240),
    seconds: z.number().min(2.5).max(10).multipleOf(0.5),
    policy: z.enum(['visit', 'session']),
  })
  .strict();
export const downloadSchema = z
  .object({
    include: z.enum(['title', 'organization', 'both']),
    label: text(80),
    top: z.boolean(),
    footer: z.boolean(),
    floating: z.boolean(),
    includePhoto: z.boolean(),
  })
  .strict();
export const professionalSchema = z
  .object({
    version: z.literal(1),
    firstName: text(100),
    lastName: text(100),
    richSummary: z.array(richParagraphSchema).max(20),
    companies: z.array(companySchema).max(10),
    location: locationSchema,
    media: z
      .object({
        avatar: id.nullable(),
        cover: id.nullable(),
        qrLogo: id.nullable(),
        gallery: z.array(galleryItemSchema).max(20),
        layout: z.enum(galleryLayouts),
      })
      .strict(),
    social: z
      .object({
        heading: text(80),
        showLabels: z.boolean(),
        links: z.array(socialLinkSchema).max(50),
      })
      .strict(),
    actions: z.array(actionSchema).max(20),
    welcome: welcomeSchema,
    download: downloadSchema,
  })
  .strict()
  .superRefine((v, c) => {
    if (v.richSummary.map((p) => p.text).join('\n').length > 2000)
      c.addIssue({
        code: 'custom',
        path: ['richSummary'],
        message: 'Summary must be at most 2000 characters',
      });
    for (const [key, items] of [
      ['richSummary', v.richSummary],
      ['companies', v.companies],
      ['gallery', v.media.gallery],
      ['social', v.social.links],
      ['actions', v.actions],
    ] as const)
      if (new Set(items.map((i) => i.id)).size !== items.length)
        c.addIssue({
          code: 'custom',
          path: [key],
          message: 'Item IDs must be unique',
        });
    if (v.companies.filter((i) => i.primary).length > 1)
      c.addIssue({
        code: 'custom',
        path: ['companies'],
        message: 'Select only one primary company',
      });
  });
export type Professional = z.infer<typeof professionalSchema>;
export function emptyProfessional(): Professional {
  return {
    version: 1,
    firstName: '',
    lastName: '',
    richSummary: [],
    companies: [],
    location: {
      mode: 'none',
      street: '',
      houseNumber: '',
      postalCode: '',
      city: '',
      state: '',
      country: '',
      streetNumberFirst: true,
      label: '',
      mapUrl: '',
      latitude: null,
      longitude: null,
      showMap: false,
    },
    media: {
      avatar: null,
      cover: null,
      qrLogo: null,
      gallery: [],
      layout: 'balanced',
    },
    social: { heading: 'Connect', showLabels: true, links: [] },
    actions: [],
    welcome: {
      enabled: false,
      assetId: null,
      alt: '',
      seconds: 2.5,
      policy: 'session',
    },
    download: {
      include: 'both',
      label: 'Save contact',
      top: true,
      footer: true,
      floating: false,
      includePhoto: false,
    },
  };
}
export const assetPurposes = [
  'profile',
  'cover',
  'gallery',
  'qr-logo',
  'welcome',
] as const;
export const assetSchema = z
  .object({
    id,
    mime: z.literal('image/webp'),
    width: z.number().int(),
    height: z.number().int(),
    size: z.number().int(),
    purpose: z.enum(assetPurposes),
  })
  .strict();
export type Asset = z.infer<typeof assetSchema>;
