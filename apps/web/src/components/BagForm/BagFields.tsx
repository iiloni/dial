import type { ReactNode } from 'react';
import { DateField } from '@/components/DateField/DateField';
import { Field } from '@/components/Field/Field';
import { Stepper } from '@/components/Stepper/Stepper';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { BagDraft, BagErrors } from './bagDraft';

type Props = {
  draft: BagDraft;
  onChange: (changes: Partial<BagDraft>) => void;
  today: string;
};

/** What every bag is asked for: its weight, its roast date and its price. */
export function BagFields({
  draft,
  onChange,
  today,
  errors,
  weightHint,
}: Props & { errors: BagErrors; weightHint?: ReactNode }) {
  return (
    <>
      <Field label="Weight" hint={weightHint} error={errors.weightGrams}>
        <Stepper
          label="Weight"
          unit="g"
          step={10}
          digits={1}
          trim
          min={1}
          max={50_000}
          start={250}
          value={draft.weightGrams}
          onChange={(weightGrams) => onChange({ weightGrams })}
        />
      </Field>
      <DateField
        label="Roast date"
        value={draft.roastDate}
        onChange={(roastDate) => onChange({ roastDate })}
        today={today}
      />
      <Field label="Price" error={errors.price}>
        {(ids) => (
          <div className="relative">
            <Input
              {...ids}
              inputMode="decimal"
              autoComplete="off"
              enterKeyHint="done"
              maxLength={20}
              value={draft.price}
              onChange={(event) => onChange({ price: event.target.value })}
              className="pr-14 tabular-nums"
            />
            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-muted-foreground text-sm">
              {draft.currency}
            </span>
          </div>
        )}
      </Field>
    </>
  );
}

/** The rest of a bag, which most are fine without. */
export function BagDetails({ draft, onChange, today }: Props) {
  return (
    <>
      <DateField
        label="Bought on"
        value={draft.purchaseDate}
        onChange={(purchaseDate) => onChange({ purchaseDate })}
        today={today}
      />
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
}
