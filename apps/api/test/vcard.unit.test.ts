import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { emptyDraft, projectPublicContent } from '@vcard/contracts';
import { escapeVcard, foldVcard, vcard3 } from '../src/contact/vcard.js';
const url = 'https://cards.example.test/q/abcdefghijklmnopqrstuv';
function fixture() {
  const d = emptyDraft();
  d.profile = {
    displayName: 'রহিম, A; B\\C',
    organization: 'Fallback',
    title: 'Fallback role',
  };
  d.professional.firstName = 'রহিম';
  d.professional.lastName = 'উদ্দিন';
  d.summary = 'First\r\nSecond, semicolon; slash\\\nEND:VCARD\nBEGIN:VCARD';
  d.contacts = [
    {
      id: randomUUID(),
      kind: 'phone',
      value: '1712 345678',
      countryCode: '+880',
      label: 'Mobile; private label',
      type: 'mobile',
      primary: true,
      visible: true,
    },
    {
      id: randomUUID(),
      kind: 'phone',
      value: '+1 (555) 010-0200',
      label: 'Fax',
      type: 'fax',
      visible: true,
    },
    {
      id: randomUUID(),
      kind: 'email',
      value: 'first@example.test',
      label: 'Work',
      visible: true,
      primary: true,
    },
    {
      id: randomUUID(),
      kind: 'email',
      value: 'second@example.test',
      label: 'Home',
      visible: true,
    },
    {
      id: randomUUID(),
      kind: 'website',
      value: 'https://example.test/a?q=a,b',
      label: 'Site',
      visible: true,
    },
    {
      id: randomUUID(),
      kind: 'email',
      value: 'hidden@example.test',
      label: 'Hidden',
      visible: false,
    },
  ];
  const role = randomUUID();
  d.professional.companies = [
    {
      id: randomUUID(),
      name: 'Primary, Inc;',
      website: '',
      description: '',
      roles: [
        { id: role, title: 'Director' },
        { id: randomUUID(), title: 'Teacher' },
      ],
      primaryRoleId: role,
      primary: true,
      visible: true,
    },
    {
      id: randomUUID(),
      name: 'Second company',
      website: '',
      description: '',
      roles: [{ id: randomUUID(), title: 'Writer' }],
      primaryRoleId: null,
      primary: false,
      visible: true,
    },
  ];
  Object.assign(d.professional.location, {
    mode: 'full',
    street: 'Road; 1',
    houseNumber: '42',
    city: 'ঢাকা',
    state: 'Dhaka',
    country: 'Bangladesh',
    postalCode: '1200',
  });
  return d;
}
const unfold = (s: string) => s.replace(/\r\n[ \t]/g, '');
describe('vCard 3.0 contact export', () => {
  it('exports UTF-8 names, repeated typed contacts, structured address, primary company/role and additional roles', () => {
    const text = unfold(
      vcard3(projectPublicContent(fixture()), url).toString(),
    );
    expect(text).toContain('VERSION:3.0\r\n');
    expect(text).toContain('N:উদ্দিন;রহিম;;;\r\n');
    expect(text).toContain('FN:রহিম\\, A\\; B\\\\C');
    expect(text).toContain('TEL;TYPE=CELL,PREF:+8801712345678');
    expect(text).toContain('TEL;TYPE=FAX:+15550100200');
    expect(text.match(/\.EMAIL;/g)).toHaveLength(2);
    expect(text).toContain(
      'ADR;TYPE=WORK:;;42 Road\\; 1;ঢাকা;Dhaka;1200;Bangladesh',
    );
    expect(text).toContain('ORG:Primary\\, Inc\\;');
    expect(text).toContain('TITLE:Director');
    expect(text).toContain('Teacher\\nSecond company — Writer');
    expect(text).not.toContain('hidden@example.test');
    expect(text).toContain(`URL:${url}`);
  });
  it('escapes delimiters/newlines and prevents injected properties or extra cards', () => {
    const text = unfold(
      vcard3(projectPublicContent(fixture()), url).toString(),
    );
    expect(text.split('\r\n').filter((l) => l === 'BEGIN:VCARD')).toHaveLength(
      1,
    );
    expect(text.split('\r\n').filter((l) => l === 'END:VCARD')).toHaveLength(1);
    expect(text).toContain(
      'NOTE:First\\nSecond\\, semicolon\\; slash\\\\\\nEND:VCARD\\nBEGIN:VCARD',
    );
    expect(escapeVcard('a\u0000\r\nb')).toBe('a\\nb');
  });
  it('folds long Unicode and binary lines at 75 octets without corrupting code points', () => {
    const input = 'NOTE:' + 'বাংলা😀,;'.repeat(200);
    const folded = foldVcard(input);
    for (const line of folded.split('\r\n'))
      expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    expect(unfold(folded)).toBe(input);
    expect(folded).not.toContain('\ufffd');
  });
  it.each(['title', 'organization', 'both'] as const)(
    'honors %s preference including additional company notes',
    (include) => {
      const d = fixture();
      d.professional.download.include = include;
      const text = unfold(vcard3(projectPublicContent(d), url).toString());
      expect(text.includes('\r\nORG:')).toBe(include !== 'title');
      expect(text.includes('\r\nTITLE:')).toBe(include !== 'organization');
      expect(text.includes('Second company')).toBe(include !== 'title');
      expect(text.includes('Writer')).toBe(include !== 'organization');
    },
  );
  it('does not export hidden blocks, unsupported/empty fields or unrequested photos', () => {
    const d = fixture();
    d.sections = d.sections.map((s) => ({ ...s, visible: false }));
    const text = vcard3(
      projectPublicContent(d),
      url,
      Buffer.from('photo'),
    ).toString();
    expect(text).not.toMatch(
      /TEL|EMAIL|ADR|ORG|TITLE|PHOTO|রহিম|hidden|Primary/,
    );
    expect(text).toContain('FN:Business card');
  });
  it('bounds optional photo and preserves deterministic bytes', () => {
    const c = projectPublicContent(fixture());
    c.professional.download.includePhoto = true;
    expect(
      unfold(vcard3(c, url, Buffer.from('jpeg fixture')).toString()),
    ).toContain('PHOTO;ENCODING=b;TYPE=JPEG:');
    expect(vcard3(c, url, Buffer.alloc(65537)).toString()).not.toContain(
      'PHOTO',
    );
    expect(vcard3(c, url)).toEqual(vcard3(c, url));
  });
});

it('exports organization identity without requiring personal names', () => {
  const draft = emptyDraft();
  draft.profile.entityType = 'agency';
  draft.profile.displayName = 'North Studio';
  const text = vcard3(projectPublicContent(draft), url).toString();
  expect(text).toContain('FN:North Studio');
  expect(text).toContain('ORG:North Studio');
  expect(text).toContain('X-ABShowAs:COMPANY');
});
