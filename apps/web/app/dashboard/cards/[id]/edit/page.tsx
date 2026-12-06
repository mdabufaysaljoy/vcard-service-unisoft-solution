import { cardSchema } from '@vcard/contracts';
import { privateData, requireOwner } from '../../../../../lib/server-api';
import { CardEditor } from '../../../../../components/cards/editor';
export default async function EditCardPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const path = `/dashboard/cards/${id}/edit`;
  await requireOwner(path);
  const card = await privateData(
    `/cards/${encodeURIComponent(id)}`,
    cardSchema,
    path,
  );
  return (
    <CardEditor
      initial={card}
      initialStep={
        (await searchParams).step === 'review' ? 'review' : 'content'
      }
    />
  );
}
