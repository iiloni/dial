import { Coffee, PackageOpen, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { BarCard, BarLine } from '@/components/BarCard/BarCard';
import { BrewerPicker } from '@/components/BrewerPicker/BrewerPicker';
import { CaffeineChip } from '@/components/CaffeineChip/CaffeineChip';
import { EmptyState } from '@/components/EmptyState/EmptyState';
import { FrozenBags } from '@/components/FrozenBags/FrozenBags';
import { Page } from '@/components/Page/Page';
import { RestingBags } from '@/components/RestingBags/RestingBags';
import { type SetupStep, SetupSteps } from '@/components/SetupSteps/SetupSteps';
import { Button } from '@/components/ui/button';
import { type BarBag, barView } from '@/lib/barView';
import { openCellarSheet } from '@/lib/cellarSheets';
import { useBrewHistory } from '@/lib/useBrewHistory';
import { useMode } from '@/lib/userSettings';

/** What is on the bar to brew now (docs/spec.md, "Bar"). */
export default function BarPage() {
  return (
    <Page title="Bar" wide>
      <Bar />
    </Page>
  );
}

function Bar() {
  const { bags, brewers, history, isAwaited } = useBrewHistory();
  const view = useMemo(
    () => barView({ bags, brewers, history, at: Date.now() }),
    [bags, brewers, history],
  );
  const [picking, setPicking] = useState<{ id: string; open: boolean } | null>(null);
  if (isAwaited) return null;

  const { open, frozen, resting } = view;
  const steps: SetupStep[] = [];
  if (history.grinders.every(({ archivedAt }) => archivedAt !== null)) steps.push('grinder');
  const needsBrewer = brewers.every(({ archivedAt }) => archivedAt !== null);
  if (needsBrewer) steps.push('brewer');
  if (bags.length === 0) steps.push('bag');
  // A bar without a grinder works, so that alone does not keep asking.
  const isSetUp = bags.length > 0 && !needsBrewer;
  const isFinished = bags.length > 0 && open.length + frozen.length + resting.length === 0;
  const picked = open.find(({ facts }) => facts.bag.id === picking?.id) ?? null;
  return (
    <div className="flex flex-col gap-4 pb-2 short:gap-3">
      <CaffeineChip />
      {bags.length === 0 && <EmptyState icon={Coffee} title="Your bar is empty" />}
      {isFinished && (
        <EmptyState
          icon={PackageOpen}
          title="Every bag is finished"
          action={
            <Button
              className="h-12 rounded-xl px-5"
              onClick={() => openCellarSheet({ kind: 'newBag' })}
            >
              <Plus aria-hidden />
              Open a new bag
            </Button>
          }
        />
      )}
      <OpenBags bags={open} onAnother={(id) => setPicking({ id, open: true })} />
      {open.length === 0 && <RestingBags bags={resting} />}
      <FrozenBags bags={frozen} alone={open.length === 0 && resting.length === 0} />
      {!isSetUp && <SetupSteps steps={steps} />}
      <BrewerPicker
        open={picking?.open === true && picked !== null}
        bag={picked}
        history={history}
        onClose={() => setPicking(picking && { ...picking, open: false })}
      />
    </div>
  );
}

/** All alike, or in Guided the first in full and the others in a line each that opens. */
function OpenBags({
  bags,
  onAnother,
}: {
  bags: readonly BarBag[];
  onAnother: (id: string) => void;
}) {
  const isGuided = useMode() === 'guided';
  const [expanded, setExpanded] = useState<readonly string[]>([]);
  if (bags.length === 0) return null;
  return (
    <ul
      aria-label="Open bags"
      className={
        isGuided
          ? 'flex flex-col gap-3'
          : 'grid items-start grid-cols-[repeat(auto-fit,minmax(min(18.5rem,100%),1fr))] gap-3'
      }
    >
      {bags.map((bag, index) => {
        const { id } = bag.facts.bag;
        const isExpanded = expanded.includes(id);
        return (
          <li key={id} className="min-w-0">
            {isGuided && index > 0 ? (
              <BarLine
                bag={bag}
                onAnother={() => onAnother(id)}
                expanded={isExpanded}
                onToggle={() =>
                  setExpanded(
                    isExpanded ? expanded.filter((each) => each !== id) : [...expanded, id],
                  )
                }
              />
            ) : (
              <BarCard bag={bag} onAnother={() => onAnother(id)} />
            )}
          </li>
        );
      })}
    </ul>
  );
}
