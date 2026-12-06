import { it, expect, describe } from 'vitest';
import {
  parseCsv,
  domainHostSchema,
  cardStyleSchema,
  emptyDraft,
  bulkSchema,
  zipInputSchema,
  importInputSchema,
} from '@vcard/contracts';
import { publicAddress, httpsProof } from '../src/domains/probe.js';
describe('Phase 8 bounded import and host contracts', () => {
  it('parses BOM, CRLF, Unicode, escaped quotes and embedded newlines', () => {
    expect(
      parseCsv(
        '\uFEFFlabel,displayName\r\n"Team, A","ঢাকা ""name""\nline"\r\n',
      ),
    ).toEqual([
      ['label', 'displayName'],
      ['Team, A', 'ঢাকা "name"\nline'],
    ]);
  });
  it('rejects ambiguous CSV and bounds bytes, cells, records, headers and columns', () => {
    for (const csv of [
      'a,a\nx,y',
      'a,b\n"broken,x',
      'a,b\n"x"bad,y',
      'a,b\nxx"z,y',
      'a,b\n\u0000,y',
      'a,b\n' + 'x'.repeat(4097) + ',y',
      'a,b\n' + Array.from({ length: 201 }, () => 'x,y').join('\n'),
    ])
      expect(() => parseCsv(csv)).toThrow();
    expect(() => parseCsv('a\n' + 'ঢ'.repeat(100000))).toThrow();
  });
  it('rejects non-DNS hosts, credentials, paths, ports, wildcards and private suffixes', () => {
    for (const host of [
      '127.0.0.1',
      '[::1]',
      'cards.example.com:443',
      'https://cards.example.com',
      '*.example.com',
      'cards.example.com/path',
      'cards.local',
      'a.internal',
      'a..example.com',
      'user@cards.example.com',
    ])
      expect(domainHostSchema.safeParse(host).success).toBe(false);
    expect(domainHostSchema.parse(' Cards.Example.com ')).toBe(
      'cards.example.com',
    );
  });
  it('rejects SSRF address ranges including mapped IPv6 and documentation ranges', async () => {
    for (const ip of [
      '127.0.0.1',
      '10.0.0.1',
      '172.20.1.1',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.1.1',
      '192.0.2.1',
      '198.51.100.1',
      '203.0.113.1',
      '224.0.0.1',
      '::1',
      '::ffff:127.0.0.1',
      'fc00::1',
      'fe80::1',
      '2001:db8::1',
      '2002:7f00:1::1',
    ])
      expect(publicAddress(ip), ip).toBe(false);
    expect(publicAddress('8.8.8.8')).toBe(true);
    expect(publicAddress('2001:4860:4860::8888')).toBe(true);
    await expect(httpsProof('cards.example.com', '127.0.0.1')).rejects.toThrow(
      'Public routing',
    );
  });
  it('accepts style only and bounds distinct bulk identities and confirmations', () => {
    const d = emptyDraft(),
      style = {
        appearance: d.appearance,
        sections: d.sections,
        galleryLayout: d.professional.media.layout,
      };
    expect(cardStyleSchema.safeParse(style).success).toBe(true);
    expect(
      cardStyleSchema.safeParse({ ...style, profile: d.profile }).success,
    ).toBe(false);
    expect(
      bulkSchema.safeParse({
        action: 'archive',
        items: [],
        confirmation: 'ARCHIVE CARDS',
      }).success,
    ).toBe(false);
    expect(
      zipInputSchema.safeParse({ items: [], confirmation: 'EXPORT QR ZIP' })
        .success,
    ).toBe(false);
    expect(
      importInputSchema.safeParse({
        csv: 'a\nb',
        mapping: { $set: 'a' },
        duplicates: 'skip',
      }).success,
    ).toBe(false);
  });
});
