import { policySchema } from '@vcard/contracts';
import { requireOwner, privateData } from '../../../../../lib/server-api';
import { AccessSettings } from '../../../../../components/cards/access-settings';
export default async function AccessPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params,
    path = `/dashboard/cards/${id}/access`;
  await requireOwner(path);
  const policy = await privateData(
    `/cards/${encodeURIComponent(id)}/policy`,
    policySchema,
    path,
  );
  return <AccessSettings initial={policy} />;
}
