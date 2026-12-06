import { folderListSchema } from '@vcard/contracts';
import { requireOwner, privateData } from '../../../lib/server-api';
import { Folders } from '../../../components/management/folders';
export default async function Page() {
  const path = '/dashboard/folders';
  await requireOwner(path);
  const initial = await privateData('/folders', folderListSchema, path);
  return <Folders initial={initial} />;
}
