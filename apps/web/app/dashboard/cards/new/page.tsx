import { requireOwner } from '../../../../lib/server-api';
import { NewCard } from '../../../../components/cards/new-card';
export default async function CreateCardPage() {
  await requireOwner('/dashboard/cards/new');
  return (
    <main id="main-content" className="page-content">
      <a className="text-link" href="/dashboard/cards">
        ← All cards
      </a>
      <p className="eyebrow">Start a new identity</p>
      <h1>Create a card</h1>
      <p className="page-intro">
        Build a profile for a company, agency, organization or individual.
        Choose a card type and private label, then add your brand and contact
        details.
      </p>
      <section className="panel new-card-panel">
        <NewCard />
      </section>
    </main>
  );
}
