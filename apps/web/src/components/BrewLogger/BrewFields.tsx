import type { Archetype, Grinder, GuidedField } from '@dial/shared';
import { MAX_BREW_SECONDS } from '@dial/shared';
import { roundTo } from '@dial/shared/engine/rounding';
import { snap } from '@dial/shared/engine/scale';
import { Plus, X } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import { Field } from '@/components/Field/Field';
import { IconButton } from '@/components/IconButton/IconButton';
import { Stepper } from '@/components/Stepper/Stepper';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  type BrewDraft,
  type BrewField,
  type BrewFormValues,
  isSteepInHours,
  isTyped,
  ratioOf,
  strengthOf,
} from '@/lib/brewForm';
import { decimalsOf, durationText, ratioText, settingText, TOTAL_TIME_NAMES } from '@/lib/brewText';
import { gramsText } from '@/lib/cellarText';
import { useTemperature } from '@/lib/userSettings';
import { LockedRow } from './StepCard';

const HOUR = 3600;
/** Where an empty time starts at the first tap, when the last brew has none. */
const USUAL_SECONDS: Record<Archetype, number> = {
  espresso: 28,
  pour_over: 180,
  immersion: 180,
  stovetop: 240,
  custom: 180,
};
const USUAL_STEEP = { hours: 16 * HOUR, seconds: 120 };
const USUAL_TEMP_C = 93;
const USUAL_PRE_INFUSION = 5;
const MOST_PARAMS = 20;

export const FIELD_NAMES: Record<GuidedField, string> = {
  doseGrams: 'Dose',
  grindSetting: 'Grind',
  yieldGrams: 'Yield',
};

/** Says why Guided keeps a field as it is, or null for one that is open. */
export type LockOf = (field: GuidedField, value: string) => string | null;

/**
 * The fields of a brew, one under another, each a name with what is known about it and a large
 * stepper. `held` is what its bag or portion has for it. Those that `lockOf` gives a reason for are
 * shown as they are, until `onUnlock`. `isInStep` is for the one in the step card, whose headline says
 * where its value comes from.
 */
export function BrewFields({
  fields,
  draft,
  values,
  grinder,
  held,
  onChange,
  lockOf,
  onUnlock,
  hasRatio = true,
  isInStep = false,
}: {
  fields: readonly BrewField[];
  draft: BrewDraft;
  values: BrewFormValues;
  grinder: Grinder | null;
  held: number;
  onChange: (changes: Partial<BrewFormValues>) => void;
  lockOf?: LockOf;
  onUnlock?: (field: GuidedField) => void;
  hasRatio?: boolean;
  isInStep?: boolean;
}) {
  const temperature = useTemperature();
  const { archetype, last } = draft;
  const ratio = ratioOf(archetype, values);
  const strength = strengthOf(archetype, values);
  const fromLast = (field: BrewField) =>
    !isInStep && draft.recommended === field && !isTyped(draft, field) && 'From the last shot';
  /** Under a time: how long the last one took while it is empty, and minutes once it has them. */
  const timeHint = (seconds: number | null, before: number | null) =>
    seconds === null
      ? before !== null && `Last ${durationText(before)}`
      : seconds >= 60 && durationText(seconds);

  const grams = (
    field: 'yieldGrams' | 'waterWeightGrams' | 'iceWeightGrams' | 'dilutionWaterGrams',
    label: string,
    { step = 1, max, start, hint }: { step?: number; max: number; start: number; hint?: ReactNode },
  ) => (
    <NumberRow key={field} label={label} hint={hint}>
      <Stepper
        large
        label={label}
        unit="g"
        step={step}
        digits={1}
        trim
        max={max}
        start={roundTo(start, 0)}
        value={values[field]}
        onChange={(value) => onChange({ [field]: value })}
        onEmpty={() => onChange({ [field]: null })}
      />
    </NumberRow>
  );
  const time = (
    field: 'brewTimeSeconds' | 'preInfusionSeconds' | 'steepTimeSeconds',
    label: string,
    { max = MAX_BREW_SECONDS, start, hint }: { max?: number; start: number; hint: ReactNode },
  ) => (
    <NumberRow key={field} label={label} hint={hint}>
      <Stepper
        large
        label={label}
        unit="s"
        step={1}
        digits={1}
        trim
        max={max}
        start={start}
        value={values[field]}
        onChange={(value) => onChange({ [field]: value })}
        onEmpty={() => onChange({ [field]: null })}
      />
    </NumberRow>
  );

  const ratioHint = [
    ratio !== null && ratioText(ratio),
    strength !== null && `${ratioText(strength)} diluted`,
  ]
    .filter(Boolean)
    .join(' · ');

  const hints: Record<GuidedField, string | false> = {
    doseGrams:
      values.doseGrams > held
        ? held > 0
          ? `Only ${gramsText(held)} left`
          : 'None left'
        : fromLast('doseGrams'),
    grindSetting:
      !isTyped(draft, 'grindSetting') &&
      (draft.basis ??
        (draft.burrsSwapped
          ? 'Burrs swapped since this brew'
          : draft.recommended === 'grindSetting'
            ? fromLast('grindSetting')
            : values.grindSetting === null && !draft.brew.edit && 'No history yet')),
    yieldGrams: [archetype === 'espresso' && hasRatio && ratioHint, fromLast('yieldGrams')]
      .filter(Boolean)
      .join(' · '),
  };

  const drawn: Record<BrewField, () => ReactNode> = {
    doseGrams: () => (
      <NumberRow key="doseGrams" label="Dose" hint={hints.doseGrams}>
        <Stepper
          large
          label="Dose"
          unit="g"
          step={0.1}
          min={0.1}
          max={1000}
          value={values.doseGrams}
          onChange={(doseGrams) => onChange({ doseGrams })}
        />
      </NumberRow>
    ),
    grindSetting: () => {
      if (!grinder) return null;
      const { scaleMin, scaleMax, scaleStep } = grinder;
      const { grindSetting } = values;
      return (
        <NumberRow key="grindSetting" label="Grind" hint={hints.grindSetting}>
          <Stepper
            large
            label="Grind"
            step={scaleStep}
            digits={Math.max(decimalsOf(scaleStep), decimalsOf(grindSetting ?? scaleMin))}
            min={scaleMin}
            max={snap(scaleMax, grinder)}
            start={snap((scaleMin + scaleMax) / 2, grinder)}
            value={grindSetting}
            onChange={(setting) => onChange({ grindSetting: snap(setting, grinder) })}
            onEmpty={() => onChange({ grindSetting: null })}
          />
        </NumberRow>
      );
    },
    yieldGrams: () =>
      grams('yieldGrams', 'Yield', {
        max: 5000,
        start: values.doseGrams * 2,
        hint: hints.yieldGrams,
      }),
    waterWeightGrams: () =>
      grams('waterWeightGrams', 'Water', {
        max: 10_000,
        start: values.doseGrams * 15,
        hint: ratioHint,
      }),
    iceWeightGrams: () =>
      grams('iceWeightGrams', 'Ice', { step: 5, max: 5000, start: values.doseGrams * 5 }),
    dilutionWaterGrams: () =>
      grams('dilutionWaterGrams', 'Dilution water', {
        max: 10_000,
        start: values.waterWeightGrams ?? 100,
      }),
    waterTempC: () => (
      <NumberRow key="waterTempC" label="Water temperature">
        <Stepper
          large
          label="Water temperature"
          unit={temperature.unit}
          step={1}
          digits={temperature.unit === '°C' ? 1 : 0}
          trim
          min={temperature.show(0)}
          max={temperature.show(100)}
          start={temperature.show(USUAL_TEMP_C)}
          value={values.waterTempC === null ? null : temperature.show(values.waterTempC)}
          onChange={(shown) => onChange({ waterTempC: temperature.store(shown) })}
          onEmpty={() => onChange({ waterTempC: null })}
        />
      </NumberRow>
    ),
    brewTimeSeconds: () =>
      time('brewTimeSeconds', TOTAL_TIME_NAMES[archetype], {
        start: Math.round(last.brewTimeSeconds ?? USUAL_SECONDS[archetype]),
        hint: timeHint(values.brewTimeSeconds, last.brewTimeSeconds),
      }),
    preInfusionSeconds: () =>
      time('preInfusionSeconds', 'Pre-infusion', {
        max: 600,
        start: Math.round(last.preInfusionSeconds ?? USUAL_PRE_INFUSION),
        hint: timeHint(values.preInfusionSeconds, last.preInfusionSeconds),
      }),
    steepTimeSeconds: () => {
      const { steepTimeSeconds: steep } = values;
      if (!isSteepInHours(values))
        return time('steepTimeSeconds', 'Steep time', {
          start: USUAL_STEEP.seconds,
          hint: timeHint(steep, null),
        });
      return (
        <NumberRow key="steepTimeSeconds" label="Steep time">
          <Stepper
            large
            label="Steep time"
            unit="h"
            step={1}
            digits={2}
            trim
            max={MAX_BREW_SECONDS / HOUR}
            start={USUAL_STEEP.hours / HOUR}
            value={steep === null ? null : steep / HOUR}
            onChange={(hours) => onChange({ steepTimeSeconds: roundTo(hours * HOUR, 1) })}
            onEmpty={() => onChange({ steepTimeSeconds: null })}
          />
        </NumberRow>
      );
    },
    pressureNote: () => (
      <Field key="pressureNote" label="Pressure or profile">
        {(ids) => (
          <Input
            {...ids}
            autoComplete="off"
            enterKeyHint="done"
            maxLength={200}
            placeholder="9 bar, declining"
            value={values.pressureNote ?? ''}
            onChange={(event) => onChange({ pressureNote: event.target.value })}
            className="rounded-xl"
          />
        )}
      </Field>
    ),
    extractionParams: () => (
      <NamedValues
        key="extractionParams"
        params={values.extractionParams ?? []}
        onChange={(extractionParams) => onChange({ extractionParams })}
      />
    ),
  };
  /** What Guided keeps as it is. An empty field has to be filled in, so it never does. */
  function locked(field: BrewField) {
    if (field !== 'doseGrams' && field !== 'grindSetting' && field !== 'yieldGrams') return null;
    const value = values[field];
    if (value === null || !onUnlock) return null;
    const text =
      field === 'grindSetting' ? settingText(value, grinder ?? undefined) : gramsText(value);
    const why = lockOf?.(field, text);
    return why ? (
      <LockedRow
        label={FIELD_NAMES[field]}
        hint={hints[field]}
        value={text}
        why={why}
        onUnlock={() => onUnlock(field)}
      />
    ) : null;
  }
  return (
    <div className="flex flex-col gap-3">
      {fields.map((field) => (
        <Fragment key={field}>{locked(field) ?? drawn[field]()}</Fragment>
      ))}
    </div>
  );
}

/** A name and what is known about it, beside its stepper. */
export function NumberRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="@container">
      {/* In a narrow step card the stepper takes more of it, so that its buttons stay wide enough.
          A long word keeps its width, and very large text goes over its stepper. */}
      <div className="grid grid-cols-[minmax(min-content,1fr)_minmax(0,min(65%,17rem))] items-center gap-x-3 gap-y-1.5 @max-[17rem]/step:grid-cols-[minmax(0,1fr)_75%] @max-[10.5rlh]:grid-cols-1!">
        <div className="min-w-0 pl-1">
          {/* The stepper names itself. */}
          <p aria-hidden className="font-medium leading-tight">
            {label}
          </p>
          {hint && (
            <p className="text-muted-foreground text-sm tabular-nums leading-tight">{hint}</p>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}

type Param = { name: string; value: string };

/** Values that only this brewer has, as the user names them: "Bloom", "45 s". */
function NamedValues({
  params,
  onChange,
}: {
  params: readonly Param[];
  onChange: (params: Param[]) => void;
}) {
  const change = (index: number, changes: Partial<Param>) =>
    onChange(params.map((param, at) => (at === index ? { ...param, ...changes } : param)));
  const text = 'rounded-xl';
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-2 pl-1 font-medium">Your own values</legend>
      {params.map((param, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: They have no id, and are only added at the end.
        <div key={index} className="flex items-center gap-2">
          <Input
            aria-label={`Name of value ${index + 1}`}
            placeholder="Bloom"
            autoComplete="off"
            maxLength={40}
            value={param.name}
            onChange={(event) => change(index, { name: event.target.value })}
            className={text}
          />
          <Input
            aria-label={param.name.trim() || `Value ${index + 1}`}
            placeholder="45 s"
            autoComplete="off"
            maxLength={200}
            value={param.value}
            onChange={(event) => change(index, { value: event.target.value })}
            className={text}
          />
          <IconButton
            label={`Remove ${param.name.trim() || `value ${index + 1}`}`}
            className="shrink-0 text-muted-foreground"
            onClick={() => onChange(params.filter((_, at) => at !== index))}
          >
            <X />
          </IconButton>
        </div>
      ))}
      {params.length < MOST_PARAMS && (
        <Button
          type="button"
          variant="secondary"
          className="self-start rounded-xl"
          onClick={() => onChange([...params, { name: '', value: '' }])}
        >
          <Plus aria-hidden />
          Add a value
        </Button>
      )}
    </fieldset>
  );
}
