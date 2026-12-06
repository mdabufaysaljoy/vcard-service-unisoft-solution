import { mediaListSchema } from '@vcard/contracts';
import { requireOwner, privateData } from '../../../lib/server-api';
import { MediaLibrary } from '../../../components/management/media';
export default async function Page() {
  const path = '/dashboard/media';
  await requireOwner(path);
  const initial = await privateData('/assets', mediaListSchema, path);
  return <MediaLibrary initial={initial} />;
}
