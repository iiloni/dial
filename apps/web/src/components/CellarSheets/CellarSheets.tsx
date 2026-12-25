import { useEffect, useState } from 'react';
import { EditBagSheet } from '@/components/BagForm/EditBagSheet';
import { NewBagSheet } from '@/components/BagForm/NewBagSheet';
import { EditCoffeeSheet } from '@/components/CoffeeForm/EditCoffeeSheet';
import { ConfirmDialog } from '@/components/ConfirmDialog/ConfirmDialog';
import { GearSheets } from '@/components/GearSheets/GearSheets';
import { finishNow, removeBag, removeCoffee } from '@/lib/bagActions';
import {
  type BeanSheet,
  type CellarSheet,
  cellarSheet,
  closeCellarSheet,
  isGearSheet,
} from '@/lib/cellarSheets';
import { beansText, gramsText } from '@/lib/cellarText';
import { useCellar } from '@/lib/useCellar';
import { AdjustSheet, FreezeSheet, PortionSheet, ThawSheet } from './WeightSheets';

/** Longer than any sheet takes to slide away. */
const GONE_MS = 1000;

/**
 * Shows what `openCellarSheet` asks for, over any page. The shell renders it once, so a fold or
 * another page under it keeps what is typed.
 */
export function CellarSheets() {
  const sheet = cellarSheet.use();
  // The last one stays drawn while it slides away. Each opening starts afresh.
  const [held, setHeld] = useState<{ sheet: CellarSheet; opening: number } | null>(null);
  if (sheet && sheet !== held?.sheet) setHeld({ sheet, opening: (held?.opening ?? 0) + 1 });
  useEffect(() => {
    if (sheet) return;
    const timer = window.setTimeout(() => setHeld(null), GONE_MS);
    return () => window.clearTimeout(timer);
  }, [sheet]);
  if (!held) return null;
  const wanted = sheet === held.sheet;
  return isGearSheet(held.sheet) ? (
    <GearSheets key={held.opening} sheet={held.sheet} wanted={wanted} />
  ) : (
    <Held key={held.opening} sheet={held.sheet} wanted={wanted} />
  );
}

function Held({ sheet, wanted }: { sheet: BeanSheet; wanted: boolean }) {
  // It has to be there before it opens, to slide in.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const { bags, coffees, isLoading } = useCellar();
  const open = ready && wanted;

  const facts =
    sheet.kind === 'thaw' || sheet.kind === 'editPortion'
      ? bags.find((each) => [...each.open, ...each.thawed].some(({ id }) => id === sheet.id))
      : sheet.kind !== 'newBag' && bags.find(({ bag }) => bag.id === sheet.id);
  const coffee = 'id' in sheet ? coffees.find(({ id }) => id === sheet.id) : undefined;
  // Another device deleted what it is about.
  const gone = wanted && !isLoading && sheet.kind !== 'newBag' && !facts && !coffee;
  useEffect(() => {
    if (gone) closeCellarSheet();
  }, [gone]);

  const props = { open, onClose: closeCellarSheet };
  const confirm = { open, onOpenChange: (next: boolean) => !next && closeCellarSheet() };
  if (sheet.kind === 'newBag')
    return <NewBagSheet {...props} coffeeId={sheet.coffeeId} restored={sheet.draft} />;
  if (coffee) {
    if (sheet.kind === 'editCoffee')
      return <EditCoffeeSheet {...props} coffee={coffee} restored={sheet.kept} />;
    return (
      <ConfirmDialog
        {...confirm}
        destructive
        title={`Delete ${coffee.name}?`}
        description="It has no bags. This can't be undone."
        confirm="Delete coffee"
        onConfirm={() => removeCoffee(coffee.id)}
      />
    );
  }
  if (!facts) return null;
  const { bag, frozen } = facts;
  switch (sheet.kind) {
    case 'editBag':
      return <EditBagSheet {...props} facts={facts} restored={sheet.kept} />;
    case 'adjust':
      return <AdjustSheet {...props} facts={facts} />;
    case 'freeze':
      return <FreezeSheet {...props} facts={facts} />;
    case 'thaw':
      return <ThawSheet {...props} facts={facts} portionId={sheet.id} />;
    case 'editPortion': {
      const portion = [...facts.open, ...facts.thawed].find(({ id }) => id === sheet.id);
      return portion ? <PortionSheet {...props} portion={portion} /> : null;
    }
    case 'finish':
      return (
        <ConfirmDialog
          {...confirm}
          title={`${gramsText(frozen)} are still in the freezer`}
          description="Finishing the bag takes it off the Bar, frozen beans and all. Reopen brings it back as it was."
          confirm="Finish bag"
          onConfirm={() => finishNow(bag.id)}
        />
      );
    case 'deleteBag':
      return (
        <ConfirmDialog
          {...confirm}
          destructive
          title={`Delete this bag of ${facts.coffee.name}?`}
          description={`It has ${beansText(bag.remainingWeightGrams, frozen)}. This can't be undone. To put it away and keep it, finish it instead.`}
          confirm="Delete bag"
          onConfirm={() => removeBag(bag.id)}
        />
      );
    default:
      return null;
  }
}
