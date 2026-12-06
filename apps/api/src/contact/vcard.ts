import { contactUrl, httpsUrl, type PublicContent } from '@vcard/contracts';

/** RFC 2426 vCard 3.0 text escaping. User text never becomes a property/header. */
export function escapeVcard(value: string): string {
  return (
    value
      .replace(/\r\n|\r/g, '\n')
      // eslint-disable-next-line no-control-regex -- Strip forbidden vCard control bytes.
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
      .replace(/\\/g, '\\\\')
      .replace(/\n/g, '\\n')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
  );
}
/** Fold at 75 UTF-8 octets without cutting a code point; continuation counts its space. */
export function foldVcard(line: string): string {
  const lines: string[] = [];
  let part = '',
    size = 0;
  for (const char of line) {
    const bytes = Buffer.byteLength(char);
    if (size + bytes > 75) {
      lines.push(part);
      part = ' ';
      size = 1;
    }
    part += char;
    size += bytes;
  }
  lines.push(part);
  return lines.join('\r\n');
}
export function vcard3(
  content: PublicContent,
  stableUrl: string,
  photo?: Buffer,
): Buffer {
  const p = content.professional,
    prefs = p.download;
  const name =
    content.profile?.displayName.trim() ||
    [p.firstName, p.lastName].filter(Boolean).join(' ') ||
    content.profile?.organization.trim() ||
    'Business card';
  const organizationCard =
    content.profile?.entityType && content.profile.entityType !== 'individual';
  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `FN:${escapeVcard(name)}`,
    organizationCard
      ? `N:;${escapeVcard(name)};;;`
      : `N:${escapeVcard(p.lastName)};${escapeVcard(p.firstName || (!p.lastName ? name : ''))};;;`,
    ...(organizationCard ? ['X-ABShowAs:COMPANY'] : []),
    `UID:${escapeVcard(stableUrl)}`,
  ];
  const text = (key: string, value: string | undefined) => {
    if (value?.trim()) lines.push(`${key}:${escapeVcard(value.trim())}`);
  };
  const company = p.companies.find((c) => c.primary) ?? p.companies[0];
  const role =
    company?.roles.find((r) => r.id === company.primaryRoleId) ??
    company?.roles.find((r) => r.title.trim());
  const org =
    company?.name ||
    content.profile?.organization ||
    (organizationCard ? name : '');
  const title = role?.title || content.profile?.title;
  if (prefs.include !== 'title') text('ORG', org);
  if (prefs.include !== 'organization') text('TITLE', title);
  let group = 0;
  for (const c of content.contacts) {
    const href = contactUrl(c.kind, c.value, c.countryCode);
    if (!href) continue;
    const prefix = `item${++group}`;
    const type =
      c.kind === 'phone'
        ? {
            mobile: 'CELL',
            work: 'WORK,VOICE',
            home: 'HOME,VOICE',
            fax: 'FAX',
            other: 'VOICE',
            custom: 'VOICE',
          }[c.type ?? 'other']
        : 'INTERNET';
    if (c.kind === 'phone')
      lines.push(
        `${prefix}.TEL;TYPE=${type}${c.primary ? ',PREF' : ''}:${href.slice(4)}`,
      );
    if (c.kind === 'email')
      text(`${prefix}.EMAIL;TYPE=${type}${c.primary ? ',PREF' : ''}`, c.value);
    if (c.kind === 'website') lines.push(`${prefix}.URL:${httpsUrl(c.value)}`);
    text(`${prefix}.X-ABLabel`, c.label);
  }
  const l = p.location;
  if (l.mode === 'full') {
    const street = (
      l.streetNumberFirst
        ? [l.houseNumber, l.street]
        : [l.street, l.houseNumber]
    )
      .filter(Boolean)
      .join(' ');
    lines.push(
      `ADR;TYPE=WORK:;;${[street, l.city, l.state, l.postalCode, l.country].map(escapeVcard).join(';')}`,
    );
  }
  if (l.mode === 'coordinates' && l.latitude !== null && l.longitude !== null)
    lines.push(`GEO:${l.latitude};${l.longitude}`);
  const notes = [content.summary];
  if (l.mode === 'map')
    notes.push([l.label, httpsUrl(l.mapUrl)].filter(Boolean).join(': '));
  // Interoperable primary fields plus readable additional visible companies/roles.
  for (const c of p.companies) {
    const extraRoles = c.roles
      .filter((r) => c !== company || r !== role)
      .map((r) => r.title)
      .filter(Boolean);
    const details = [
      prefs.include !== 'title' && c !== company ? c.name : '',
      prefs.include !== 'organization' ? extraRoles.join(', ') : '',
    ]
      .filter(Boolean)
      .join(' — ');
    if (details) notes.push(details);
    if (prefs.include !== 'title') {
      if (c.description.trim()) notes.push(c.description);
      const website = httpsUrl(c.website);
      if (website) notes.push(website);
    }
  }
  text('NOTE', notes.filter(Boolean).join('\n'));
  lines.push(`URL:${stableUrl}`);
  if (prefs.includePhoto && content.profile && photo && photo.length <= 65536)
    lines.push(`PHOTO;ENCODING=b;TYPE=JPEG:${photo.toString('base64')}`);
  lines.push('END:VCARD');
  return Buffer.from(lines.map(foldVcard).join('\r\n') + '\r\n', 'utf8');
}
