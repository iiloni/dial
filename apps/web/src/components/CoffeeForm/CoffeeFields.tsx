import {
  type CaffeineClass,
  type Coffee,
  caffeineClassSchema,
  processSchema,
  roastLevelSchema,
} from '@dial/shared';
import { ChevronDown } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import { ChipsField } from '@/components/ChipsField/ChipsField';
import { ChoicePills } from '@/components/ChoicePills/ChoicePills';
import { Collapse } from '@/components/Collapse/Collapse';
import { Field } from '@/components/Field/Field';
import { Stepper } from '@/components/Stepper/Stepper';
import { Suggestions } from '@/components/Suggestions/Suggestions';
import { SwitchField } from '@/components/SwitchField/SwitchField';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { CAFFEINE_CLASS_NAMES, PROCESS_NAMES, ROAST_LEVEL_NAMES } from '@/lib/cellarText';
import { useCoffees } from '@/lib/coffees';
import { haptics } from '@/lib/haptics';
import { knownTexts, suggestionsFor } from '@/lib/suggestions';
import { cn } from '@/lib/utils';
import { type CoffeeDraft, type CoffeeErrors, usualPeak } from './coffeeDraft';

const optionsOf = <T extends string>(names: Record<T, string>, values: readonly T[]) =>
  values.map((value) => ({ value, label: names[value] }));
const ROAST_LEVELS = optionsOf(ROAST_LEVEL_NAMES, roastLevelSchema.options);
const PROCESSES = optionsOf(PROCESS_NAMES, processSchema.options);
const CAFFEINE_CLASSES = optionsOf<CaffeineClass>(
  CAFFEINE_CLASS_NAMES,
  caffeineClassSchema.options,
);

/** What the bar's coffees have already, to offer while typing. */
function useKnown() {
  const { coffees } = useCoffees();
  return useMemo(() => {
    const all = (field: 'origins' | 'varietals' | 'tastingNotes') =>
      knownTexts(coffees.flatMap((coffee: Coffee) => coffee[field]));
    return {
      roasters: knownTexts(coffees.map(({ roaster }) => roaster)),
      origins: all('origins'),
      varietals: all('varietals'),
      tastingNotes: all('tastingNotes'),
    };
  }, [coffees]);
}

/**
 * The fields of a coffee, for its own form and for that of its first bag. What tells coffees apart
 * comes first, and the rest is behind More details when `folded`.
 */
export function CoffeeFields({
  draft,
  onChange,
  errors,
  folded = false,
}: {
  draft: CoffeeDraft;
  onChange: (changes: Partial<CoffeeDraft>) => void;
  errors: CoffeeErrors;
  folded?: boolean;
}) {
  const known = useKnown();
  const usual = usualPeak(draft.roastLevel);
  const details = (
    <>
      <ChipsField
        label="Origins"
        values={draft.origins}
        onChange={(origins) => onChange({ origins })}
        known={known.origins}
        max={10}
        maxLength={80}
        placeholder="Ethiopia"
      />
      <ChipsField
        label="Varietals"
        values={draft.varietals}
        onChange={(varietals) => onChange({ varietals })}
        known={known.varietals}
        max={10}
        maxLength={80}
        placeholder="Heirloom"
      />
      <ChoicePills
        legend="Process"
        options={PROCESSES}
        chosen={draft.process ? [draft.process] : []}
        onToggle={(process) => onChange({ process: process === draft.process ? null : process })}
      />
      {(draft.process || draft.processNote) && (
        <Field label="About the process">
          {(ids) => (
            <Input
              {...ids}
              autoComplete="off"
              maxLength={200}
              placeholder="96 h, whole cherry"
              value={draft.processNote}
              onChange={(event) => onChange({ processNote: event.target.value })}
            />
          )}
        </Field>
      )}
      <ChoicePills
        legend="Caffeine"
        options={CAFFEINE_CLASSES}
        chosen={[draft.caffeineClass]}
        onToggle={(caffeineClass) => onChange({ caffeineClass })}
      />
      {draft.caffeineClass === 'custom' && (
        <Field
          label="Caffeine in the beans"
          hint="By weight. Arabica has about 1.3%."
          error={errors.caffeine}
        >
          <Stepper
            label="Caffeine in the beans"
            unit="%"
            step={0.1}
            digits={2}
            max={10}
            start={1.3}
            value={draft.caffeinePercent}
            onChange={(caffeinePercent) => onChange({ caffeinePercent })}
          />
        </Field>
      )}
      <div className="flex flex-col gap-3">
        <SwitchField
          label="Its own peak days"
          hint={`${
            draft.roastLevel
              ? `A ${ROAST_LEVEL_NAMES[draft.roastLevel].toLowerCase()} roast peaks`
              : 'Without a roast level, it peaks'
          } from ${usual.start} to ${usual.end} days.`}
          checked={draft.peak !== null}
          onChange={(on) => onChange({ peak: on ? { start: usual.start, end: usual.end } : null })}
        />
        {draft.peak && (
          <div className="grid grid-cols-1 gap-3 min-[24rem]:grid-cols-2">
            <Field label="First day">
              <Stepper
                label="First day of its peak"
                step={1}
                max={364}
                value={draft.peak.start}
                onChange={(start) =>
                  draft.peak &&
                  onChange({ peak: { start, end: Math.max(start + 1, draft.peak.end) } })
                }
              />
            </Field>
            <Field label="Last day" error={errors.peak}>
              <Stepper
                label="Last day of its peak"
                step={1}
                min={draft.peak.start + 1}
                max={365}
                value={draft.peak.end}
                onChange={(end) => draft.peak && onChange({ peak: { ...draft.peak, end } })}
              />
            </Field>
          </div>
        )}
      </div>
      <Field label="Notes">
        {(ids) => (
          <Textarea
            {...ids}
            maxLength={5000}
            value={draft.notes}
            onChange={(event) => onChange({ notes: event.target.value })}
          />
        )}
      </Field>
    </>
  );

  return (
    <>
      <Field label="Name" error={errors.name}>
        {(ids) => (
          <Input
            {...ids}
            data-first-field=""
            autoComplete="off"
            autoCapitalize="words"
            maxLength={200}
            value={draft.name}
            onChange={(event) => onChange({ name: event.target.value })}
          />
        )}
      </Field>
      <Roaster
        value={draft.roaster}
        known={known.roasters}
        onChange={(roaster) => onChange({ roaster })}
      />
      <ChoicePills
        legend="Roast level"
        options={ROAST_LEVELS}
        chosen={draft.roastLevel ? [draft.roastLevel] : []}
        onToggle={(roastLevel) =>
          onChange({ roastLevel: roastLevel === draft.roastLevel ? null : roastLevel })
        }
      />
      <ChipsField
        label="Tasting notes"
        values={draft.tastingNotes}
        onChange={(tastingNotes) => onChange({ tastingNotes })}
        known={known.tastingNotes}
        max={20}
        maxLength={40}
        placeholder="Jasmine, peach"
      />
      {folded ? (
        <MoreDetails label="More about the coffee" open={errors.caffeine !== undefined}>
          {details}
        </MoreDetails>
      ) : (
        details
      )}
    </>
  );
}

function Roaster({
  value,
  known,
  onChange,
}: {
  value: string;
  known: readonly string[];
  onChange: (value: string) => void;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <Field label="Roaster">
      {(ids) => (
        <>
          <Input
            {...ids}
            autoComplete="off"
            autoCapitalize="words"
            maxLength={100}
            value={value}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onChange={(event) => onChange(event.target.value)}
          />
          <Suggestions values={focused ? suggestionsFor(value, known) : []} onPick={onChange} />
        </>
      )}
    </Field>
  );
}

/** Fields that few forms need, a tap away. What is filled in there stays when they fold. */
export function MoreDetails({
  label,
  open: opened = false,
  children,
}: {
  label: string;
  /** Unfolds them for something to correct there. */
  open?: boolean;
  children: ReactNode;
}) {
  const [chosen, setOpen] = useState(false);
  const open = chosen || opened;
  return (
    <div className="flex flex-col">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          haptics.selection();
          setOpen(!open);
        }}
        className="-mx-2 flex min-h-11 items-center gap-2 rounded-xl px-2 text-left font-medium text-brand text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60"
      >
        {label}
        <ChevronDown
          className={cn('size-4 transition-transform duration-200', open && 'rotate-180')}
          aria-hidden
        />
      </button>
      <Collapse open={open}>
        <div className="flex flex-col gap-5 pt-5">{children}</div>
      </Collapse>
    </div>
  );
}
