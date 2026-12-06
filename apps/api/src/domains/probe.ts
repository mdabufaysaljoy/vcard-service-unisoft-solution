import { Resolver } from 'node:dns/promises';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';
export interface DomainProbe {
  txt(host: string): Promise<string[]>;
  addresses(host: string): Promise<string[]>;
  https(host: string, address: string): Promise<string>;
}
const blocked = new BlockList();
for (const [ip, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  blocked.addSubnet(ip, prefix, 'ipv4');
const global6 = new BlockList();
global6.addSubnet('2000::', 3, 'ipv6');
for (const [ip, prefix] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const)
  blocked.addSubnet(ip, prefix, 'ipv6');
export function publicAddress(value: string) {
  const family = isIP(value);
  return family === 4
    ? !blocked.check(value, 'ipv4')
    : family === 6 &&
        global6.check(value, 'ipv6') &&
        !blocked.check(value, 'ipv6');
}
export function httpsProof(host: string, address: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const family = isIP(address);
    if (!publicAddress(address)) {
      reject(new Error('Public routing address required'));
      return;
    }
    const req = request(
      {
        hostname: host,
        port: 443,
        path: '/.well-known/vcard-domain',
        method: 'GET',
        servername: host,
        rejectUnauthorized: true,
        agent: false,
        family,
        lookup: (_host, _options, callback) => callback(null, address, family),
        signal: AbortSignal.timeout(4000),
        maxHeaderSize: 8192,
        headers: {
          Accept: 'text/plain',
          'User-Agent': 'vcard-domain-verification',
        },
      },
      (res) => {
        let body = '';
        if (
          res.statusCode !== 200 ||
          !res.headers['content-type']?.startsWith('text/plain')
        ) {
          res.resume();
          reject(new Error('HTTPS routing proof unavailable'));
          return;
        }
        res.setEncoding('utf8');
        res.on('data', (part: string) => {
          body += part;
          if (body.length > 256) req.destroy(new Error('Proof too large'));
        });
        res.on('end', () => resolve(body.trim()));
        res.on('error', reject);
      },
    );
    req.on('error', reject);
    req.end();
  });
}
export function createDomainProbe(): DomainProbe {
  const resolver = new Resolver({ timeout: 1500, tries: 1 });
  async function optional(fn: () => Promise<string[]>) {
    try {
      return await fn();
    } catch (e) {
      if (
        e &&
        typeof e === 'object' &&
        'code' in e &&
        ['ENODATA', 'ENOTFOUND'].includes(String(e.code))
      )
        return [];
      throw e;
    }
  }
  return {
    txt: async (host) =>
      (await resolver.resolveTxt(`_vcard-challenge.${host}`)).map((v) =>
        v.join(''),
      ),
    addresses: async (host) =>
      (
        await Promise.all([
          optional(() => resolver.resolve4(host)),
          optional(() => resolver.resolve6(host)),
        ])
      ).flat(),
    https: httpsProof,
  };
}
