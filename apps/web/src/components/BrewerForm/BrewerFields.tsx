import type { Archetype } from '@dial/shared';
import { usualExtraction } from '@dial/shared/engine/caffeine';
import { roundTo } from '@dial/shared/engine/rounding';
import type { RefObject } from 'react';
import { MoreDetails } from '@/components/CoffeeForm/CoffeeFields';
import { Field } from '@/components/Field/Field';
import { OptionalStepper } from '@/components/OptionalStepper/OptionalStepper';
import { Input } from '@/components/ui/input';
import { useTemperature } from '@/lib/userSettings';
import type { BrewerDraft, BrewerErrors } from './brewerDraft';
import { COMMON_BREWERS } from './commonBrewers';

/** Where the numbers of an archetype start once somebody steps an empty one. */
function startsOf(archetype: Archetype) {
  const of = COMMON_BREWERS.filter((brewer) => brewer.archetype === archetype);
  const first = <K extends 'basketGrams' | 'waterTempC' | 'ratio'>(field: K) =>
    of.find((brewer) => brewer[field] !== undefined)?.[field];
  return {
    basketGrams: first('basketGrams') ?? 18,
    waterTempC: first('waterTempC') ?? 94,
    ratio: first('ratio') ?? 16,
  };
}

/** The fields of a brewer: its name, and what its first recipe starts with. */
export function BrewerFields({
  archetype,
  draft,
  onChange,
  errors,
  nameRef,
  folded = false,
}: {
  archetype: Archetype;
  draft: BrewerDraft;
  onChange: (changes: Partial<BrewerDraft>) => void;
  errors: BrewerErrors;
  nameRef?: RefObject<HTMLInputElement | null>;
  folded?: boolean;
}) {
  const temperature = useTemperature();
  const starts = startsOf(archetype);
  const isEspresso = archetype === 'espresso';
  const usual = roundTo(usualExtraction(archetype) * 100, 0);
  const extraction = (
    <Field
      label="Caffeine it gets out of the beans"
      hint={`For the caffeine estimate. Left empty, it counts as ${usual}%, as usual.`}
    >
      <OptionalStepper
        label="Caffeine it gets out of the beans"
        unit="%"
        step={5}
        digits={0}
        min={10}
        max={100}
        start={usual}
        value={draft.extractionPercent}
        onChange={(extractionPercent) => onChange({ extractionPercent })}
      />
    </Field>
  );
  return (
    <>
      <Field label="Name" error={errors.name}>
        {(ids) => (
          <Input
            {...ids}
            ref={nameRef}
            autoComplete="off"
            autoCapitalize="words"
            maxLength={100}
            value={draft.name}
            onChange={(event) => onChange({ name: event.target.value })}
          />
        )}
      </Field>
      <p className="text-muted-foreground text-sm">
        A first brew starts with these. Later ones start with your last recipe.
      </p>
      {/* Only an espresso's dose follows the basket. */}
      {(isEspresso || draft.basketGrams !== null) && (
        <Field label="Basket" hint="How much coffee its basket is made for.">
          <OptionalStepper
            label="Basket"
            unit="g"
            step={1}
            digits={1}
            trim
            min={1}
            max={200}
            start={starts.basketGrams}
            value={draft.basketGrams}
            onChange={(basketGrams) => onChange({ basketGrams })}
          />
        </Field>
      )}
      <Field
        label="Ratio"
        hint={
          isEspresso
            ? 'Grams in the cup for each gram of coffee.'
            : 'Grams of water for each gram of coffee.'
        }
      >
        <OptionalStepper
          label="Ratio"
          step={isEspresso ? 0.1 : 0.5}
          digits={2}
          trim
          min={0.5}
          max={50}
          start={starts.ratio}
          value={draft.ratio}
          onChange={(ratio) => onChange({ ratio })}
        />
      </Field>
      <Field label="Water temperature">
        <OptionalStepper
          label="Water temperature"
          unit={temperature.unit}
          step={1}
          digits={temperature.unit === '°C' ? 1 : 0}
          trim
          min={temperature.show(0)}
          max={temperature.show(100)}
          start={temperature.show(starts.waterTempC)}
          value={draft.waterTempC === null ? null : temperature.show(draft.waterTempC)}
          onChange={(shown) =>
            onChange({ waterTempC: shown === null ? null : temperature.store(shown) })
          }
        />
      </Field>
      {folded ? <MoreDetails label="More about the brewer">{extraction}</MoreDetails> : extraction}
    </>
  );
}
