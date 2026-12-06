import { requireOwner } from '../../../lib/server-api';
import { Imports } from '../../../components/management/imports';
export default async function Page() {
  await requireOwner('/dashboard/import');
  return <Imports />;
}
