import { presetListSchema } from '@vcard/contracts';
import { requireOwner, privateData } from '../../../lib/server-api';
import { Presets } from '../../../components/management/presets';
export default async function Page() {
  const path = '/dashboard/templates';
  await requireOwner(path);
  const initial = await privateData('/templates', presetListSchema, path);
  return <Presets initial={initial} />;
}
