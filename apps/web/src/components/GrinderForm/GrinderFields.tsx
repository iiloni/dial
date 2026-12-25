import type { ScaleDirection } from '@dial/shared';
import { snap, turnGrind } from '@dial/shared/engine/scale';
import { type RefObject, useState } from 'react';
import { ChoicePills } from '@/components/ChoicePills/ChoicePills';
import { MoreDetails } from '@/components/CoffeeForm/CoffeeFields';
import { Field } from '@/components/Field/Field';
import { ScaleEnds } from '@/components/ScaleEnds/ScaleEnds';
import {
  SegmentedChoice,
  type SegmentedOption,
} from '@/components/SegmentedChoice/SegmentedChoice';
import { Stepper } from '@/components/Stepper/Stepper';
import { SwitchField } from '@/components/SwitchField/SwitchField';
import { Input } from '@/components/ui/input';
import { settingText } from '@/lib/gearText';
import { useMode } from '@/lib/userSettings';
import { type GrinderDraft, type GrinderErrors, scaleErrors } from './grinderDraft';

/** The steps that most grinders have. Any other is typed. */
const STEPS = [1, 0.5, 0.25, 0.1];
const OTHER = 'other';
const STEP_OPTIONS = [
  ...STEPS.map((step) => ({ value: String(step), label: settingText(step) })),
  { value: OTHER, label: 'Other' },
];

const DIRECTIONS: SegmentedOption<ScaleDirection>[] = [
  { value: 'lower_is_finer', label: 'Lower is finer' },
  { value: 'higher_is_finer', label: 'Higher is finer' },
];

type Props = {
  draft: GrinderDraft;
  onChange: (changes: Partial<GrinderDraft>) => void;
};

/**
 * The fields of a grinder. A new one needs its name and its scale, which starts at what many have;
 * the rest is behind More when `folded`.
 */
export function GrinderFields({
  draft,
  onChange,
  errors,
  nameRef,
  folded = false,
}: Props & {
  errors: GrinderErrors;
  nameRef?: RefObject<HTMLInputElement | null>;
  folded?: boolean;
}) {
  const details = <GrinderDetails draft={draft} onChange={onChange} />;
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
            placeholder="Niche Zero"
            value={draft.name}
            onChange={(event) => onChange({ name: event.target.value })}
          />
        )}
      </Field>
      <ScaleFields draft={draft} onChange={onChange} errors={errors} />
      {folded ? <MoreDetails label="More about the grinder">{details}</MoreDetails> : details}
    </>
  );
}

function ScaleFields({ draft, onChange, errors }: Props & { errors: GrinderErrors }) {
  const { scaleMin, scaleMax, scaleStep } = draft;
  const [typesStep, setTypesStep] = useState(!STEPS.includes(scaleStep));
  const isScale = Object.keys(scaleErrors(draft)).length === 0;
  const last = isScale ? snap(scaleMax, draft) : scaleMax;
  const end = { step: 1, digits: 2, trim: true, max: 9999 };
  return (
    <>
      <div className="grid grid-cols-1 gap-x-3 gap-y-5 min-[22rem]:grid-cols-2">
        <Field label="Lowest number">
          <Stepper
            {...end}
            label="Lowest number"
            value={scaleMin}
            onChange={(value) => onChange({ scaleMin: value })}
          />
        </Field>
        <Field
          label="Highest number"
          error={errors.scaleMax}
          hint={last !== scaleMax && `With this step it stops at ${settingText(last)}.`}
        >
          <Stepper
            {...end}
            label="Highest number"
            value={scaleMax}
            onChange={(value) => onChange({ scaleMax: value })}
          />
        </Field>
      </div>
      <div className="flex flex-col gap-2">
        <ChoicePills
          legend="One step"
          options={STEP_OPTIONS}
          chosen={[typesStep ? OTHER : String(scaleStep)]}
          onToggle={(value) => {
            setTypesStep(value === OTHER);
            if (value !== OTHER) onChange({ scaleStep: Number(value) });
          }}
        />
        {typesStep && (
          <Stepper
            label="One step"
            step={0.05}
            digits={2}
            trim
            min={0.01}
            max={9999}
            value={scaleStep}
            onChange={(value) => onChange({ scaleStep: value })}
          />
        )}
        {errors.scaleStep ? (
          <p role="alert" className="text-destructive text-sm">
            {errors.scaleStep}
          </p>
        ) : (
          <p className="text-muted-foreground text-sm">
            One click, or the smallest change you can read on a dial without clicks.
          </p>
        )}
      </div>
      <Field label="Which way is finer?">
        <div className="flex flex-col gap-3">
          <SegmentedChoice
            legend="Which way is finer?"
            options={DIRECTIONS}
            value={draft.scaleDirection}
            onChange={(scaleDirection) => onChange({ scaleDirection })}
          />
          {isScale && (
            <div className="flex flex-col gap-2 rounded-2xl border bg-card px-4 py-3">
              <ScaleEnds scale={draft} />
              <OneStepFiner draft={draft} />
            </div>
          )}
        </div>
      </Field>
    </>
  );
}

/** The scale put to use, to see that it is the right way round. */
function OneStepFiner({ draft }: { draft: GrinderDraft }) {
  const from = snap((draft.scaleMin + draft.scaleMax) / 2, draft);
  const to = turnGrind(from, 'finer', 1, draft);
  if (to === null) return null;
  return (
    <p className="text-muted-foreground text-sm tabular-nums">
      {`One step finer than ${settingText(from, draft)} is ${settingText(to, draft)}.`}
    </p>
  );
}

function GrinderDetails({ draft, onChange }: Props) {
  const isStreamlined = useMode() === 'streamlined';
  const text = (field: 'brand' | 'model' | 'burrNote', label: string, rest: object) => (
    <Field label={label}>
      {(ids) => (
        <Input
          {...ids}
          autoComplete="off"
          maxLength={100}
          value={draft[field]}
          onChange={(event) => onChange({ [field]: event.target.value })}
          {...rest}
        />
      )}
    </Field>
  );
  return (
    <>
      {text('brand', 'Brand', { autoCapitalize: 'words' })}
      {text('model', 'Model', { autoCapitalize: 'words' })}
      {text('burrNote', 'Burrs', { maxLength: 200, placeholder: '63 mm conical' })}
      {isStreamlined && (
        <SwitchField
          label="Usually slow-fed"
          hint="You drop the beans in a few at a time. New brews start that way."
          checked={draft.defaultSlowFed}
          onChange={(defaultSlowFed) => onChange({ defaultSlowFed })}
        />
      )}
    </>
  );
}
