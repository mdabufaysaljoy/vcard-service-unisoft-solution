import { PublicExperience } from '../../../../../components/cards/public-experience';
import { publicCardSchema } from '@vcard/contracts';
import { privateData, requireOwner } from '../../../../../lib/server-api';
export default async function CardPreview({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const path = `/dashboard/cards/${id}/preview`;
  await requireOwner(path);
  const card = await privateData(
    `/cards/${encodeURIComponent(id)}/preview`,
    publicCardSchema,
    path,
  );
  return (
    <main id="main-content" className="page-content">
      <p className="eyebrow">Owner-only preview</p>
      <a className="text-link" href={`/dashboard/cards/${id}/access`}>
        Access & tracking →
      </a>
      <h1>Private draft preview</h1>
      <p className="page-intro">
        This is the saved draft, not the published card. No visits are counted.
      </p>
      <a
        className="text-link"
        href={`/dashboard/cards/${encodeURIComponent(id)}/edit`}
      >
        ← Back to editor
      </a>
      <div className="standalone-preview">
        <PublicExperience
          card={card}
          stableUrl={`/q/${card.publicId}`}
          preview
        />
      </div>
    </main>
  );
}
