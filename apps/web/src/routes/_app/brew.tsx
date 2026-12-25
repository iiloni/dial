import { createFileRoute } from '@tanstack/react-router';
import { EditBrew } from '@/components/BrewLogger/EditBrew';
import { NewBrew } from '@/components/BrewLogger/NewBrew';
import { brewSearchSchema } from '@/lib/brewSearch';

export const Route = createFileRoute('/_app/brew')({
  validateSearch: brewSearchSchema,
  component: BrewPage,
});

/** The brew logger (docs/spec.md, "Brew logger"). */
function BrewPage() {
  const search = Route.useSearch();
  return search.edit ? (
    <EditBrew key={search.edit} id={search.edit} />
  ) : (
    <NewBrew search={search} />
  );
}
