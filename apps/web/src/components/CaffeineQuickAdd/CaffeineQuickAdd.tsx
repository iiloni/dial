import type { CaffeinePreset } from '@dial/shared';
import { Ellipsis, type LucideIcon, Plus } from 'lucide-react';
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { BottomSheet } from '@/components/BottomSheet/BottomSheet';
import { ChoicePills } from '@/components/ChoicePills/ChoicePills';
import {
  amountError,
  DRINK_DRAFT,
  NameAndAmount,
  type NamedAmount,
  nameError,
  ServingsAndTime,
  useForgetDrinkDraft,
  useIsAhead,
  useShowError,
} from '@/components/DrinkFields/DrinkFields';
import { EachOpening } from '@/components/EachOpening/EachOpening';
import { Button } from '@/components/ui/button';
import { addDrink, drinkPreset } from '@/lib/caffeineActions';
import { useCaffeinePresets } from '@/lib/caffeinePresets';
import { mgText } from '@/lib/caffeineText';
import { instantOf, type LocalTime, localTime } from '@/lib/caffeineView';
import { haptics } from '@/lib/haptics';
import { useBarZone, useToday } from '@/lib/useCellar';
import { useDraft } from '@/lib/useDraft';
import { useHold } from '@/lib/useHold';
import { useOnce } from '@/lib/useOnce';

/** What a drink is made of: one of the user's presets, or a name and an amount of its own. */
export type DrinkChoice = CaffeinePreset | 'custom';

/**
 * The user's usual drinks, one tap each: logged as drunk now, with Undo. Holding one sets how many
 * and when, and so does More, which needs no holding.
 */
export function QuickAddButtons({
  onTap = drinkPreset,
  onDetails,
}: {
  /** Adds it. The sheet also closes. */
  onTap?: (preset: CaffeinePreset) => void;
  onDetails: (choice: DrinkChoice) => void;
}) {
  const presets = useCaffeinePresets();
  const [first] = presets;
  const open = (choice: DrinkChoice) => {
    haptics.toggle();
    onDetails(choice);
  };
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(max(6.5rem,30%),1fr))] gap-2">
      {presets.map((preset) => (
        <li key={preset.id} className="flex">
          <PresetButton
            preset={preset}
            onTap={() => onTap(preset)}
            onHold={() => onDetails(preset)}
          />
        </li>
      ))}
      <li className="flex">
        <OtherButton icon={Plus} onClick={() => open('custom')}>
          Custom
        </OtherButton>
      </li>
      {first && (
        <li className="flex">
          <OtherButton
            icon={Ellipsis}
            label="More: set the time or servings"
            onClick={() => open(first)}
          >
            More
          </OtherButton>
        </li>
      )}
    </ul>
  );
}

const BUTTON =
  'flex min-h-14 w-full min-w-0 rounded-2xl border px-3 py-2 text-left outline-none transition-colors hover:bg-foreground/[0.04] focus-visible:ring-[3px] focus-visible:ring-ring/60 active:bg-foreground/[0.08]';

function PresetButton({
  preset: { label, caffeineMg },
  onTap,
  onHold,
}: {
  preset: CaffeinePreset;
  onTap: () => void;
  onHold: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={`Add ${label}, ${mgText(caffeineMg)}`}
      {...useHold(onTap, onHold)}
      className={`${BUTTON} touch-manipulation select-none flex-col justify-center bg-card [-webkit-touch-callout:none]`}
    >
      <span className="wrap-anywhere font-medium text-[0.9375rem] leading-snug">{label}</span>
      <span className="flex items-center justify-between gap-1 text-muted-foreground text-sm tabular-nums">
        {mgText(caffeineMg)}
        <Plus className="size-4 shrink-0 text-brand" aria-hidden />
      </span>
    </button>
  );
}

/** Opens the form instead of adding, so it looks lighter than a preset. */
function OtherButton({
  icon: Icon,
  label,
  onClick,
  children,
}: {
  icon: LucideIcon;
  label?: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={`${BUTTON} items-center gap-2 border-dashed font-medium`}
    >
      <span className="min-w-0 flex-1 text-[0.9375rem]">{children}</span>
      <Icon className="size-4 shrink-0 text-brand" aria-hidden />
    </button>
  );
}

/** What the sheet opens with. Another object is another opening. */
export type AddDrinkStart = {
  /** Null shows the buttons first. */
  choice: DrinkChoice | null;
  draft?: AddDrinkDraft;
};
type AddDrinkDraft = NamedAmount & {
  servings: number;
  /** Null is now, whenever it is saved. */
  when: LocalTime | null;
};

/** Adds a drink from outside, from any page (docs/spec.md, "Caffeine"). */
export function CaffeineQuickAdd({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [wasOpen, setWasOpen] = useState(false);
  const [start, setStart] = useState<AddDrinkStart | null>(null);
  if (open !== wasOpen) {
    setWasOpen(open);
    setStart(open ? { choice: null } : null);
  }
  return (
    <AddDrinkSheet
      start={start}
      onReopen={setStart}
      onClose={() => {
        setStart(null);
        onClose();
      }}
    />
  );
}

type AddDrinkSheetProps = {
  onClose: () => void;
  /** Undo, after the form was closed with something in it. */
  onReopen: (start: AddDrinkStart) => void;
};

/**
 * The sheet that adds a drink, open while there is a `start`. Without a choice it shows the
 * buttons first, and turns into the form when one asks for it, so there is never a sheet over a
 * sheet.
 */
export function AddDrinkSheet({
  start,
  ...props
}: AddDrinkSheetProps & { start: AddDrinkStart | null }) {
  useForgetDrinkDraft();
  return (
    <EachOpening sheet={start}>
      {(opened, open) => <AddDrinkForm {...props} open={open} start={opened} />}
    </EachOpening>
  );
}

function AddDrinkForm({
  open,
  start,
  onClose,
  onReopen,
}: AddDrinkSheetProps & { open: boolean; start: AddDrinkStart }) {
  const form = useId();
  const presets = useCaffeinePresets();
  const zone = useBarZone();
  const today = useToday();
  const name = useRef<HTMLInputElement>(null);
  const [choice, setChoice] = useState(start.choice);
  const { draft, change, finish, discard } = useDraft<AddDrinkDraft>(
    { label: '', caffeineMg: null, servings: 1, when: null },
    start.draft,
    DRINK_DRAFT,
  );
  const [openedAt] = useState(Date.now);
  const [refusals, setRefusals] = useState(0);
  const leave = useOnce(onClose);
  // Custom, from the buttons in the sheet: what comes first is its name.
  const [typeName, setTypeName] = useState(false);
  useEffect(() => {
    if (!typeName) return;
    name.current?.focus();
    setTypeName(false);
  }, [typeName]);

  useShowError(form, refusals);

  const drink = choice === 'custom' ? draft : choice;
  const at = draft.when && instantOf(draft.when, zone);
  const isAhead = useIsAhead(at);

  function close() {
    leave(() => discard('Discarded the new drink', (kept) => onReopen({ choice, draft: kept })));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!drink) return;
    const { label, caffeineMg } = drink;
    if ((at !== null && at > Date.now()) || nameError(drink) || caffeineMg === null) {
      haptics.warning();
      setRefusals(refusals + 1);
      return;
    }
    leave(() => {
      finish();
      addDrink({
        source: choice === 'custom' ? 'custom' : 'preset',
        label: label.trim(),
        caffeineMg,
        servings: draft.servings,
        at: at ?? undefined,
      });
    });
  }

  const sheet = {
    open,
    onOpenChange: (next: boolean) => !next && close(),
    initialFocusRef: start.choice === 'custom' ? name : undefined,
  };
  if (!drink)
    return (
      <BottomSheet {...sheet} title="What did you drink?">
        <div className="pb-1">
          <QuickAddButtons
            onTap={(preset) => leave(() => drinkPreset(preset))}
            onDetails={(next) => {
              setChoice(next);
              setTypeName(next === 'custom');
            }}
          />
        </div>
      </BottomSheet>
    );
  return (
    <BottomSheet
      {...sheet}
      title={choice === 'custom' ? 'Add your own' : 'Add a drink'}
      footer={
        <Button
          type="submit"
          form={form}
          className="h-14 w-full rounded-2xl text-base tabular-nums"
        >
          {amountError(drink) ? 'Add' : `Add ${mgText((drink.caffeineMg ?? 0) * draft.servings)}`}
        </Button>
      }
    >
      <form id={form} noValidate onSubmit={submit} className="flex flex-col gap-5 pb-1">
        {choice !== null && choice !== 'custom' && (
          <ChoicePills
            legend="Drink"
            options={presets.map(({ id, label }) => ({ value: id, label }))}
            chosen={[choice.id]}
            onToggle={(id) => setChoice(presets.find((preset) => preset.id === id) ?? choice)}
          />
        )}
        {choice === 'custom' && (
          <NameAndAmount value={draft} onChange={change} tried={refusals > 0} nameRef={name} />
        )}
        <ServingsAndTime
          servings={draft.servings}
          onServings={(servings) => change({ servings })}
          when={draft.when ?? localTime(openedAt, zone)}
          onWhen={(when) => change({ when })}
          isAhead={isAhead}
          today={today}
        />
      </form>
    </BottomSheet>
  );
}
