import { createFileRoute, Link } from '@tanstack/react-router';
import { Coffee } from 'lucide-react';
import { BrewFrame } from '@/components/BrewFrame/BrewFrame';
import { EmptyState } from '@/components/EmptyState/EmptyState';
import { Button } from '@/components/ui/button';
import { brewSearchSchema } from '@/lib/brewPage';

export const Route = createFileRoute('/_app/brew')({
  validateSearch: brewSearchSchema,
  component: BrewPage,
});

/** The brew logger (docs/spec.md, "Brewing"). Without a bag and a brewer there is nothing to log. */
function BrewPage() {
  return (
    <BrewFrame>
      <EmptyState
        icon={Coffee}
        title="Nothing to brew yet"
        action={
          <Button asChild variant="secondary">
            <Link to="/cellar">Open the Cellar</Link>
          </Button>
        }
      >
        A brew needs a bag and a brewer.
      </EmptyState>
    </BrewFrame>
  );
}
