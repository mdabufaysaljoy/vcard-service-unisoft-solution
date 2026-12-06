import { randomUUID } from 'node:crypto';
import type { Connection } from 'mongoose';
import {
  domainSchema,
  domainHostSchema,
  type Environment,
  type Domain,
} from '@vcard/contracts';
import { opaqueToken } from '../auth/password.js';
import type { CardService, OwnerScope } from '../cards/service.js';
import {
  resourceTransaction,
  resourceAudit,
} from '../management/transaction.js';
import { missing, revision } from '../management/service.js';
import { ApiFault } from '../errors.js';
import { createDomainProbe, publicAddress, type DomainProbe } from './probe.js';
export interface DomainRecord {
  _id: string;
  schemaVersion: 1;
  workspaceId: string;
  host: string;
  revision: number;
  state: Domain['state'];
  challenge: string;
  verifiedAt: Date | null;
  verifiedUntil: Date | null;
  message: string;
  updatedAt: Date;
  createdAt: Date;
}
export async function migrateDomains(c: Connection) {
  const domains = c.collection<DomainRecord>('domains');
  await domains.createIndex({ host: 1 }, { unique: true });
  await domains.createIndex({ workspaceId: 1, updatedAt: -1, _id: -1 });
  await c
    .collection<{ _id: string; completedAt: Date }>('schema_migrations')
    .updateOne(
      { _id: '008-custom-domains' },
      { $setOnInsert: { completedAt: new Date() } },
      { upsert: true },
    );
}
export function createDomainService(
  c: Connection,
  env: Environment,
  cards: CardService,
  probe: DomainProbe = createDomainProbe(),
  now: () => Date = () => new Date(),
) {
  const records = c.collection<DomainRecord>('domains'),
    base = new URL(env.PUBLIC_BASE_URL),
    expected = env.DOMAIN_ROUTING_ADDRESSES.split(',')
      .map((v) => v.trim())
      .filter(Boolean);
  const dto = (r: DomainRecord) =>
    domainSchema.parse({
      id: r._id,
      host: r.host,
      revision: r.revision,
      state:
        r.state === 'active' && (!r.verifiedUntil || r.verifiedUntil <= now())
          ? 'suspended'
          : r.state,
      challenge: r.challenge,
      verifiedAt: r.verifiedAt?.toISOString() ?? null,
      verifiedUntil: r.verifiedUntil?.toISOString() ?? null,
      message:
        r.state === 'active' && (!r.verifiedUntil || r.verifiedUntil <= now())
          ? 'Verification expired; verify and activate again.'
          : r.message,
      updatedAt: r.updatedAt.toISOString(),
    });
  async function get(scope: OwnerScope, id: string) {
    const r = await records.findOne({
      _id: id,
      workspaceId: scope.workspaceId,
    });
    if (!r) missing();
    return r;
  }
  async function list(
    scope: OwnerScope,
    q: { q: string; page: number; pageSize: number },
  ) {
    const filter = {
      workspaceId: scope.workspaceId,
      host: {
        $regex: q.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
        $options: 'i',
      },
    };
    const [items, total] = await Promise.all([
      records
        .find(filter)
        .sort({ updatedAt: -1, _id: -1 })
        .skip((q.page - 1) * q.pageSize)
        .limit(q.pageSize)
        .toArray(),
      records.countDocuments(filter),
    ]);
    return {
      items: items.map(dto),
      page: q.page,
      pageSize: q.pageSize,
      total,
      routingAddresses: expected,
      primaryOrigin: base.origin,
    };
  }
  async function create(scope: OwnerScope, input: string) {
    const host = domainHostSchema.parse(input);
    if (
      host === base.hostname ||
      host === new URL(env.INTERNAL_API_URL).hostname
    )
      throw new ApiFault(
        400,
        'PRIMARY_HOST',
        'The primary/internal host cannot be registered as a vanity domain.',
      );
    return resourceTransaction(c, scope, async (session) => {
      const r: DomainRecord = {
        _id: randomUUID(),
        schemaVersion: 1,
        workspaceId: scope.workspaceId,
        host,
        revision: 1,
        state: 'pending',
        challenge: `vcard-verification=${opaqueToken()}`,
        verifiedAt: null,
        verifiedUntil: null,
        message:
          'Add the TXT challenge, route this host to this instance and configure a valid HTTPS certificate before verification.',
        createdAt: now(),
        updatedAt: now(),
      };
      await records.insertOne(r, { session });
      await resourceAudit(c, scope, 'domain.create', r._id, session, now());
      return dto(r);
    });
  }
  async function change(
    scope: OwnerScope,
    id: string,
    expectedRevision: number,
    action: 'verify' | 'activate' | 'suspend' | 'detach',
  ) {
    const initial = await get(scope, id);
    revision(initial.revision, expectedRevision);
    let verified = false,
      message = '';
    if (action === 'verify') {
      if (initial.state === 'detached')
        throw new ApiFault(
          409,
          'DOMAIN_DETACHED',
          'Detached host is reserved; use a different host or administrative recovery.',
        );
      try {
        if (!expected.length || expected.some((ip) => !publicAddress(ip)))
          throw new Error(
            'Configure public DOMAIN_ROUTING_ADDRESSES before verification.',
          );
        const [txt, addresses] = await Promise.all([
          probe.txt(initial.host),
          probe.addresses(initial.host),
        ]);
        if (!txt.includes(initial.challenge))
          throw new Error('TXT ownership challenge does not match.');
        if (
          !addresses.length ||
          addresses.length > 4 ||
          addresses.some((ip) => !publicAddress(ip) || !expected.includes(ip))
        )
          throw new Error(
            'Every A/AAAA address must be an approved public routing address.',
          );
        for (const address of addresses)
          if ((await probe.https(initial.host, address)) !== initial.challenge)
            throw new Error('HTTPS route proof does not match.');
        verified = true;
        message =
          'DNS ownership, public routing and certificate-valid HTTPS proof verified. Activate explicitly; proof expires in seven days.';
      } catch (e) {
        message =
          e instanceof Error &&
          /Configure public|TXT ownership|Every A\/AAAA|HTTPS route proof/.test(
            e.message,
          )
            ? e.message
            : 'DNS or certificate-valid HTTPS verification failed. Check routing and certificate setup.';
      }
    }
    return resourceTransaction(c, scope, async (session) => {
      const r = await records.findOne(
        { _id: id, workspaceId: scope.workspaceId },
        { session },
      );
      if (!r) missing();
      revision(r.revision, expectedRevision);
      if (action === 'activate') {
        if (
          r.state !== 'verified' ||
          !r.verifiedAt ||
          now().getTime() - r.verifiedAt.getTime() > 3600000 ||
          !r.verifiedUntil ||
          r.verifiedUntil <= now()
        )
          throw new ApiFault(
            409,
            'DOMAIN_UNVERIFIED',
            'Verify ownership, routing and HTTPS within the last hour before activation.',
          );
        r.state = 'active';
        r.message =
          'Active vanity host; public links redirect to the stable primary host.';
      } else if (action === 'verify') {
        r.state = verified ? 'verified' : 'error';
        r.verifiedAt = verified ? now() : null;
        r.verifiedUntil = verified
          ? new Date(now().getTime() + 7 * 86400000)
          : null;
        r.message = message;
      } else {
        r.state = action === 'suspend' ? 'suspended' : 'detached';
        r.verifiedUntil = null;
        r.message =
          action === 'detach'
            ? 'Detached. Custom-host links stop working; primary QR links are unchanged. Host reservation is retained.'
            : 'Suspended. Verify and activate again to resume.';
      }
      r.revision++;
      r.updatedAt = now();
      await records.replaceOne({ _id: id }, r, { session });
      await resourceAudit(
        c,
        scope,
        action === 'verify'
          ? 'domain.verify'
          : action === 'activate'
            ? 'domain.activate'
            : action === 'suspend'
              ? 'domain.suspend'
              : 'domain.detach',
        id,
        session,
        now(),
      );
      return dto(r);
    });
  }
  async function route(host: string, path: string) {
    if (!domainHostSchema.safeParse(host).success) missing();
    const r = await records.findOne({ host });
    if (!r || r.state === 'detached') missing();
    if (path === '/.well-known/vcard-domain')
      return { kind: 'proof' as const, proof: r.challenge };
    if (r.state !== 'active' || !r.verifiedUntil || r.verifiedUntil <= now())
      missing();
    const match = /^\/(q|v)\/([A-Za-z0-9_-]+)(\/contact\.vcf)?$/.exec(path);
    if (!match) missing();
    const identifier = match[2]!;
    const alias =
      match[1] === 'v'
        ? await cards.models.Alias.findOne({
            host: base.host,
            slug: identifier,
            workspaceId: r.workspaceId,
          }).lean()
        : null;
    const card = await cards.models.Card.findOne({
      workspaceId: r.workspaceId,
      ...(match[1] === 'q'
        ? { publicId: identifier }
        : { _id: alias?.cardId ?? '' }),
      status: 'published',
    }).lean();
    if (!card || !card.publishedVersionId || !cards.access.policy(card).enabled)
      missing();
    return { kind: 'redirect' as const, location: `${base.origin}${path}` };
  }
  return { records, list, create, change, route };
}
