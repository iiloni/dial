import type { Coffee } from '@dial/shared';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { BottomSheet } from '@/components/BottomSheet/BottomSheet';
import { CoffeeFields, MoreDetails } from '@/components/CoffeeForm/CoffeeFields';
import { coffeeErrors, coffeeValues, newCoffeeDraft } from '@/components/CoffeeForm/coffeeDraft';
import { FormActions } from '@/components/FormParts/FormParts';
import { SwitchField } from '@/components/SwitchField/SwitchField';
import { Button } from '@/components/ui/button';
import { addNewBag } from '@/lib/bagActions';
import { cellarSheet, type NewBagDraft } from '@/lib/cellarSheets';
import { coffeeLine, gramsText } from '@/lib/cellarText';
import { haptics } from '@/lib/haptics';
import { useCellar, useToday } from '@/lib/useCellar';
import { useDraft } from '@/lib/useDraft';
import { useUserSettings } from '@/lib/userSettings';
import { BagDetails, BagFields } from './BagFields';
import { bagErrors, bagValues, newBagDraft } from './bagDraft';
import { CoffeePicker } from './CoffeePicker';

/**
 * A new bag (docs/spec.md, "Beans"). Of a coffee that is there already it is three taps: New bag, the
 * coffee, Add. A new coffee is made in the same form, and both are saved in one go.
 */
export function NewBagSheet({
  open,
  coffeeId,
  restored,
  onClose,
}: {
  open: boolean;
  coffeeId?: string;
  restored?: NewBagDraft;
  onClose: () => void;
}) {
  const form = useId();
  const { coffees, bags } = useCellar();
  const { currency } = useUserSettings();
  const today = useToday();
  const [tried, setTried] = useState(false);

  /** The last bag of each coffee. An id says when a bag was added. */
  const last = useMemo(() => {
    const newest = [...bags].sort((a, b) => (a.bag.id < b.bag.id ? 1 : -1));
    const found = new Map<string, (typeof newest)[number]['bag']>();
    for (const { bag } of newest) if (!found.has(bag.coffeeId)) found.set(bag.coffeeId, bag);
    return found;
  }, [bags]);
  const offered = useMemo(() => {
    const shown = coffees.filter(({ archivedAt }) => archivedAt === null);
    const bought = (coffee: Coffee) => last.get(coffee.id)?.id ?? '';
    return shown.sort((a, b) => (bought(a) < bought(b) ? 1 : bought(a) > bought(b) ? -1 : 0));
  }, [coffees, last]);

  const { draft, change, finish, discard } = useDraft<NewBagDraft>(
    {
      coffeeId: coffeeId ?? (offered.length === 0 ? 'new' : null),
      coffee: newCoffeeDraft(),
      bag: newBagDraft(currency, today, coffeeId ? last.get(coffeeId) : undefined),
    },
    restored,
  );
  const picked = coffees.find(({ id }) => id === draft.coffeeId);
  const isNew = draft.coffeeId === 'new';
  const picking = !picked && !isNew;
  const errors = {
    bag: bagErrors(draft.bag),
    coffee: isNew ? coffeeErrors(draft.coffee) : {},
  };

  /** What the draft's weight and price came from, also while another coffee is being picked. */
  const usualOf = useRef(draft.coffeeId ?? '');
  const body = useRef<HTMLFormElement>(null);
  const firstField = () =>
    isNew && !restored
      ? (body.current?.querySelector<HTMLInputElement>('[data-first-field]') ?? null)
      : null;
  // Each step starts at its top, and a new coffee at its name.
  // biome-ignore lint/correctness/useExhaustiveDependencies: Runs as the step changes.
  useEffect(() => {
    body.current?.closest('[data-slot="scroll-area-viewport"]')?.scrollTo({ top: 0 });
    if (open) firstField()?.focus();
  }, [picking, isNew]);

  function pick(id: string | 'new', name = '') {
    // What was set by hand stays, and the rest follows the coffee.
    const usual = newBagDraft(currency, today, last.get(id));
    const before = newBagDraft(currency, today, last.get(usualOf.current));
    usualOf.current = id;
    change({
      coffeeId: id,
      ...(id === 'new' && name && { coffee: { ...draft.coffee, name } }),
      bag: {
        ...draft.bag,
        ...(draft.bag.weightGrams === before.weightGrams && { weightGrams: usual.weightGrams }),
        ...(draft.bag.price === before.price && { price: usual.price }),
      },
    });
  }

  function close() {
    const name = picked?.name ?? draft.coffee.name.trim();
    discard(name ? `Discarded the bag of ${name}` : 'Discarded the new bag', (kept) =>
      cellarSheet.set({ kind: 'newBag', coffeeId, draft: kept }),
    );
    onClose();
  }

  function submit() {
    if (picking) return;
    if (Object.keys({ ...errors.bag, ...errors.coffee }).length > 0) {
      haptics.warning();
      setTried(true);
      requestAnimationFrame(() =>
        body.current?.querySelector('[role="alert"]')?.scrollIntoView({ block: 'center' }),
      );
      return;
    }
    finish();
    onClose();
    addNewBag(picked ? picked.id : coffeeValues(draft.coffee), bagValues(draft.bag));
  }

  const changeBag = (changes: Partial<NewBagDraft['bag']>) =>
    change({ bag: { ...draft.bag, ...changes } });
  const weight = draft.bag.weightGrams;
  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => !next && close()}
      title={picking ? 'Which coffee?' : 'New bag'}
      // Read as the sheet opens: the first bag of a bar starts at its coffee's name.
      initialFocusRef={{
        get current() {
          return firstField();
        },
      }}
      footer={
        picking ? undefined : (
          <FormActions
            form={form}
            label={weight === null ? 'Add bag' : `Add ${gramsText(weight)}`}
            onCancel={close}
          />
        )
      }
    >
      <form
        ref={body}
        id={form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        className="flex flex-col gap-5 pb-1"
      >
        {picking ? (
          <CoffeePicker
            coffees={offered}
            onPick={(coffee) => pick(coffee.id)}
            onNew={(name) => pick('new', name)}
          />
        ) : (
          <>
            {picked ? (
              <div className="flex items-center gap-3 rounded-2xl border bg-card py-2 pr-2 pl-4">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="wrap-anywhere font-medium">{picked.name}</span>
                  <span className="text-muted-foreground text-sm">{coffeeLine(picked)}</span>
                </span>
                <ChangeCoffee onPress={() => change({ coffeeId: null })} />
              </div>
            ) : (
              <>
                {offered.length > 0 && (
                  <div className="-mt-1 -mb-2 flex items-center justify-between gap-3">
                    <h3 className="font-display font-semibold text-base">New coffee</h3>
                    <ChangeCoffee onPress={() => change({ coffeeId: null })} />
                  </div>
                )}
                <CoffeeFields
                  folded
                  draft={draft.coffee}
                  onChange={(changes) => change({ coffee: { ...draft.coffee, ...changes } })}
                  errors={tried ? errors.coffee : {}}
                />
                <h3 className="border-t pt-5 font-display font-semibold text-base">Its bag</h3>
              </>
            )}
            <BagFields
              draft={draft.bag}
              onChange={changeBag}
              today={today}
              errors={tried ? errors.bag : {}}
            />
            <SwitchField
              label="Start using it now"
              hint={
                draft.bag.openedDate
                  ? 'It goes on the Bar, opened today.'
                  : 'It waits in the Cellar until you open it.'
              }
              checked={draft.bag.openedDate !== null}
              onChange={(on) => changeBag({ openedDate: on ? today : null })}
            />
            <MoreDetails label="More about the bag">
              <BagDetails draft={draft.bag} onChange={changeBag} today={today} />
            </MoreDetails>
          </>
        )}
      </form>
    </BottomSheet>
  );
}

function ChangeCoffee({ onPress }: { onPress: () => void }) {
  return (
    <Button
      type="button"
      variant="link"
      className="px-3"
      aria-label="Change coffee"
      onClick={() => {
        haptics.selection();
        onPress();
      }}
    >
      Change
    </Button>
  );
}
