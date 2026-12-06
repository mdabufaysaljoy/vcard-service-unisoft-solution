import { AccessGate } from '../../../components/cards/access-gate';
import { PublicExperience } from '../../../components/cards/public-experience';
import { parseWebEnvironment } from '@vcard/contracts';
import { loadPublicCard, publicMetadata } from '../../../lib/public-card';
export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ publicId: string }> };
export async function generateMetadata({ params }: Props) {
  return publicMetadata(await loadPublicCard('cards', (await params).publicId));
}
export default async function PublicCardPage({ params }: Props) {
  const card = await loadPublicCard('cards', (await params).publicId);
  if ('gate' in card) return <AccessGate access={card.gate} />;
  return (
    <PublicExperience
      card={card}
      stableUrl={`${new URL(parseWebEnvironment(process.env).PUBLIC_BASE_URL).origin}/q/${card.publicId}`}
    />
  );
}
