import { domainListSchema } from '@vcard/contracts';
import { requireOwner, privateData } from '../../../lib/server-api';
import { Domains } from '../../../components/management/domains';
export default async function Page() {
  const path = '/dashboard/domains';
  await requireOwner(path);
  const initial = await privateData('/domains', domainListSchema, path);
  return <Domains initial={initial} />;
}
