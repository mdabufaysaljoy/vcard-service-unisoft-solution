import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import {
  contactUrl,
  draftSchema,
  emptyDraft,
  publishDraftSchema,
  projectPublicContent,
  publicContentSchema,
  slugSchema,
  cardQuerySchema,
} from './cards.js';
describe('versioned draft and public contracts', () => {
  it('saves partial drafts but requires deliberate display identity at publication', () => {
    expect(draftSchema.safeParse(emptyDraft()).success).toBe(true);
    expect(publishDraftSchema.safeParse(emptyDraft()).success).toBe(false);
    const draft = emptyDraft();
    draft.profile.organization = 'Organization';
    expect(publishDraftSchema.safeParse(draft).success).toBe(true);
  });
  it('rejects unsafe website schemes and malformed contacts only at publication', () => {
    for (const [kind, value] of [
      ['website', 'javascript:alert(1)'],
      ['website', 'http://example.test'],
      ['website', 'https://user:secret@example.test'],
      ['email', 'invalid'],
      ['phone', 'tel:+880?x=bad'],
    ] as const) {
      const draft = emptyDraft();
      draft.profile.displayName = 'Name';
      draft.contacts = [
        { id: randomUUID(), kind, value, label: '', visible: true },
      ];
      expect(draftSchema.safeParse(draft).success).toBe(true);
      expect(publishDraftSchema.safeParse(draft).success).toBe(false);
    }
  });
  it('allows country-code typing in drafts and previews but validates it before publication', () => {
    const draft = emptyDraft();
    draft.profile.displayName = 'Phone regression';
    draft.contacts = [
      {
        id: randomUUID(),
        kind: 'phone',
        label: 'Office',
        value: '1712345678',
        countryCode: '',
        visible: true,
      },
    ];
    for (const countryCode of ['+', '+8', '+88', '+880', '880', '+880a']) {
      draft.contacts[0]!.countryCode = countryCode;
      expect(() => projectPublicContent(draft)).not.toThrow();
      expect(draftSchema.safeParse(draft).success).toBe(true);
      expect(publishDraftSchema.safeParse(draft).success).toBe(
        /^\+[0-9]{1,4}$/.test(countryCode),
      );
    }
    expect(contactUrl('phone', '1712345678', '+')).toBeUndefined();
    expect(contactUrl('phone', '1712345678', '+880')).toBe(
      'tel:+8801712345678',
    );
  });
  it('publishes a company, agency or organization without personal names', () => {
    for (const entityType of ['company', 'agency', 'organization'] as const) {
      const draft = emptyDraft();
      draft.profile.entityType = entityType;
      draft.profile.displayName = 'North Studio';
      expect(publishDraftSchema.safeParse(draft).success).toBe(true);
      expect(projectPublicContent(draft).profile?.entityType).toBe(entityType);
    }
  });
  it('removes hidden profile, contact and summary fields from the public projection', () => {
    const draft = emptyDraft();
    draft.profile.displayName = 'Hidden identity';
    draft.summary = 'Private summary';
    draft.contacts = [
      {
        id: randomUUID(),
        kind: 'email',
        label: '',
        value: 'hidden@example.test',
        visible: false,
      },
    ];
    draft.sections = draft.sections.map((item) => ({
      ...item,
      visible: item.id === 'contacts',
    }));
    const content = projectPublicContent(draft);
    expect(publicContentSchema.safeParse(content).success).toBe(true);
    expect(content.profile).toBeNull();
    expect(content.contacts).toEqual([]);
    for (const value of [
      'Hidden identity',
      'Private summary',
      'hidden@example.test',
    ])
      expect(JSON.stringify(content)).not.toContain(value);
  });
  it('bounds canonical structures and rejects repeated IDs and unknown private fields', () => {
    const draft = emptyDraft();
    expect(
      draftSchema.safeParse({ ...draft, workspaceId: randomUUID() }).success,
    ).toBe(false);
    expect(
      draftSchema.safeParse({
        ...draft,
        sections: [draft.sections[0], draft.sections[0], draft.sections[0]],
      }).success,
    ).toBe(false);
    expect(
      draftSchema.safeParse({ ...draft, summary: 'x'.repeat(2001) }).success,
    ).toBe(false);
  });
  it('normalizes aliases, rejects reserved names, and bounds list inputs', () => {
    expect(slugSchema.parse(' Alex-Card ')).toBe('alex-card');
    for (const value of [
      'login',
      'dashboard',
      '../private',
      'two--hyphens',
      'aa',
      'x'.repeat(65),
    ])
      expect(slugSchema.safeParse(value).success).toBe(false);
    expect(cardQuerySchema.safeParse({ pageSize: 101 }).success).toBe(false);
    expect(cardQuerySchema.safeParse({ q: { $ne: '' } }).success).toBe(false);
  });
});
