import { useEffect } from 'react';
import { EditBagSheet } from '@/components/BagForm/EditBagSheet';
import { NewBagSheet } from '@/components/BagForm/NewBagSheet';
import { EditCoffeeSheet } from '@/components/CoffeeForm/EditCoffeeSheet';
import { ConfirmDialog } from '@/components/ConfirmDialog/ConfirmDialog';
import { EachOpening } from '@/components/EachOpening/EachOpening';
import { GearSheets } from '@/components/GearSheets/GearSheets';
import { finishNow, removeBag, removeCoffee } from '@/lib/bagActions';
import { useTrashedWith } from '@/lib/brews';
import { type BeanSheet, cellarSheet, closeCellarSheet, isGearSheet } from '@/lib/cellarSheets';
import { beansText, gramsText, trashedWithText } from '@/lib/cellarText';
import { useCellar } from '@/lib/useCellar';
import { useHeld } from '@/lib/useHeld';
import { AdjustSheet, FreezeSheet, PortionSheet, ThawSheet } from './WeightSheets';

/**
 * Shows what `openCellarSheet` asks for, over any page. The shell renders it once, so a fold or
 * another page under it keeps what is typed.
 */
export function CellarSheets() {
  return (
    <EachOpening sheet={cellarSheet.use()}>
      {(sheet, open) =>
        isGearSheet(sheet) ? (
          <GearSheets sheet={sheet} open={open} />
        ) : (
          <Shown sheet={sheet} open={open} />
        )
      }
    </EachOpening>
  );
}

function Shown({ sheet, open }: { sheet: BeanSheet; open: boolean }) {
  const { bags, coffees, isLoading } = useCellar();

  const facts =
    sheet.kind === 'thaw' || sheet.kind === 'editPortion'
      ? bags.find((each) => [...each.open, ...each.thawed].some(({ id }) => id === sheet.id))
      : sheet.kind !== 'newBag' && bags.find(({ bag }) => bag.id === sheet.id);
  const coffee = 'id' in sheet ? coffees.find(({ id }) => id === sheet.id) : undefined;
  // Another device deleted what it is about.
  const gone = open && !isLoading && sheet.kind !== 'newBag' && !facts && !coffee;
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
        <DeleteBag
          {...confirm}
          id={bag.id}
          name={facts.coffee.name}
          beans={beansText(bag.remainingWeightGrams, frozen)}
        />
      );
    default:
      return null;
  }
}

function DeleteBag({
  id,
  name,
  beans,
  ...confirm
}: {
  id: string;
  name: string;
  beans: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  // They are gone before the question has faded out.
  const inTrash = useHeld(confirm.open, useTrashedWith('bagId', id));
  return (
    <ConfirmDialog
      {...confirm}
      destructive
      title={`Delete this bag of ${name}?`}
      description={`It has ${beans}. ${trashedWithText(inTrash)}This can't be undone. To put it away and keep it, finish it instead.`}
      confirm="Delete bag"
      onConfirm={() => removeBag(id)}
    />
  );
}
