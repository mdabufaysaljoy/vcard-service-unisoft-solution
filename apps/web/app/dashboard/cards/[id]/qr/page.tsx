import { qrStateSchema } from '@vcard/contracts';
import { requireOwner, privateData } from '../../../../../lib/server-api';
import { QrStudio } from '../../../../../components/cards/qr-studio';
export default async function QrPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params,
    path = `/dashboard/cards/${id}/qr`;
  await requireOwner(path);
  const state = await privateData(
    `/cards/${encodeURIComponent(id)}/qr`,
    qrStateSchema,
    path,
  );
  return <QrStudio initial={state} />;
}
