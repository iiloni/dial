import type { TemperatureMode } from '@dial/shared';
import { ChoicePills } from '@/components/ChoicePills/ChoicePills';
import { SegmentedChoice } from '@/components/SegmentedChoice/SegmentedChoice';
import { ServingsStepper } from '@/components/ServingsStepper/ServingsStepper';
import { SwitchField } from '@/components/SwitchField/SwitchField';
import { Input } from '@/components/ui/input';
import type { BagFacts } from '@/lib/bagFacts';
import {
  type BrewDraft,
  type BrewFormValues,
  drinkStylesOf,
  typeInto,
  withTemperatureMode,
} from '@/lib/brewForm';
import { DRINK_STYLE_NAMES } from '@/lib/brewText';
import { gramsText, instantText } from '@/lib/cellarText';
import { useBarZone, useToday } from '@/lib/useCellar';
import { NumberRow } from './BrewFields';

/** How it is ground, which a predicted grind follows. */
export type Ground = Partial<Pick<BrewFormValues, 'slowFed' | 'groundFrozen' | 'freezeIntervalId'>>;

const TEMPERATURES: { value: TemperatureMode; label: string }[] = [
  { value: 'hot', label: 'Hot' },
  { value: 'iced', label: 'Iced' },
];

/** How much of it the user drank, which only their caffeine follows. */
const servingsHint = (servings: number) =>
  servings === 0
    ? 'Not for me'
    : servings === 0.5
      ? 'Half of it'
      : servings === 1
        ? 'All of it'
        : undefined;

/** What every brew has beside its recipe: how it was served, how it was ground and who drank it. */
export function BrewOptions({
  draft,
  values,
  facts,
  streamlined,
  hasServings = true,
  onUpdate,
  onGround,
}: {
  draft: BrewDraft;
  values: BrewFormValues;
  facts: BagFacts | null;
  streamlined: boolean;
  /** Left out for a brew of another member: what they drank is theirs. */
  hasServings?: boolean;
  onUpdate: (change: (draft: BrewDraft) => BrewDraft) => void;
  onGround: (changes: Ground) => void;
}) {
  const today = useToday();
  const zone = useBarZone();
  const { temperatureMode, drinkStyle, groundFrozen, freezeIntervalId } = values;
  const portions = facts?.open ?? [];
  const portion = portions.find(({ id }) => id === freezeIntervalId);
  return (
    <div className="flex flex-col gap-5">
      <SegmentedChoice
        legend="Hot or iced"
        options={TEMPERATURES}
        value={temperatureMode}
        onChange={(mode) => onUpdate((now) => withTemperatureMode(now, mode))}
      />
      <div className="flex flex-col gap-3">
        <ChoicePills
          legend="Drink style"
          options={drinkStylesOf(draft.archetype, temperatureMode).map((style) => ({
            value: style,
            label: DRINK_STYLE_NAMES[style],
          }))}
          chosen={[drinkStyle]}
          onToggle={(style) =>
            style !== drinkStyle &&
            onUpdate((now) => typeInto(now, { drinkStyle: style, drinkStyleCustom: null }))
          }
        />
        {drinkStyle === 'custom' && (
          <Input
            aria-label="Name of the drink"
            placeholder="Its name"
            autoComplete="off"
            enterKeyHint="done"
            maxLength={60}
            value={values.drinkStyleCustom ?? ''}
            onChange={(event) =>
              onUpdate((now) =>
                typeInto(now, { drinkStyle: 'custom', drinkStyleCustom: event.target.value }),
              )
            }
            className="h-12 rounded-xl"
          />
        )}
      </div>
      {(streamlined || portions.length > 0 || groundFrozen) && (
        <div className="flex flex-col gap-3">
          <SwitchField
            label="Ground from frozen"
            hint={
              portion
                ? `${gramsText(portion.weightGrams)} in the freezer`
                : 'Straight from the freezer, not thawed'
            }
            checked={groundFrozen}
            onChange={(checked) =>
              onGround({
                groundFrozen: checked,
                freezeIntervalId: checked ? (portions[0]?.id ?? null) : null,
              })
            }
          />
          {groundFrozen && portions.length > 1 && (
            <ChoicePills
              legend="Which portion"
              options={portions.map(({ id, weightGrams, frozenAt, note }) => ({
                value: id,
                label: `${gramsText(weightGrams)} · ${note ?? instantText(frozenAt, zone, today)}`,
              }))}
              chosen={freezeIntervalId ? [freezeIntervalId] : []}
              onToggle={(id) => onGround({ groundFrozen: true, freezeIntervalId: id })}
            />
          )}
        </div>
      )}
      {streamlined && values.grinderId !== null && (
        <SwitchField
          label="Slow-fed"
          hint="A few beans at a time"
          checked={values.slowFed}
          onChange={(slowFed) => onGround({ slowFed })}
        />
      )}
      {hasServings && (
        <NumberRow label="Servings" hint={servingsHint(values.servings) ?? 'What you drank'}>
          <ServingsStepper
            large
            value={values.servings}
            onChange={(servings) => onUpdate((now) => typeInto(now, { servings }))}
          />
        </NumberRow>
      )}
    </div>
  );
}
