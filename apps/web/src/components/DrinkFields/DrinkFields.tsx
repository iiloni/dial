import { type RefObject, useEffect } from 'react';
import { toast } from 'sonner';
import { DateField } from '@/components/DateField/DateField';
import { Field } from '@/components/Field/Field';
import { ServingsStepper } from '@/components/ServingsStepper/ServingsStepper';
import { Stepper } from '@/components/Stepper/Stepper';
import { Input } from '@/components/ui/input';
import type { LocalTime } from '@/lib/caffeineView';
import { discardedToast } from '@/lib/useDraft';
import { useMinuteWhile } from '@/lib/useMinute';

/** The fields of a drink from outside, for adding one and for changing one. */

export type NamedAmount = { label: string; caffeineMg: number | null };

export const nameError = ({ label }: NamedAmount) => (label.trim() ? undefined : 'Give it a name.');
export const amountError = ({ caffeineMg }: NamedAmount) =>
  caffeineMg === null ? 'Say how much caffeine it has.' : undefined;

/** Which discarded forms Undo brings back here: see `useDraft`. */
export const DRINK_DRAFT = 'drink';

/** Undo opens the form where it was, so it goes with the page. */
export const useForgetDrinkDraft = () =>
  useEffect(() => () => void toast.dismiss(discardedToast(DRINK_DRAFT)), []);

/** Whether that time is still to come, until it has. */
export function useIsAhead(at: number | null) {
  const isAhead = at !== null && at > Date.now();
  useMinuteWhile(isAhead);
  return isAhead;
}

/** Brings what is wrong into sight each time a form is refused: a short screen shows only some of it. */
export function useShowError(form: string, refusals: number) {
  useEffect(() => {
    if (refusals > 0)
      document
        .getElementById(form)
        ?.querySelector('[role=alert]')
        ?.scrollIntoView({ block: 'center' });
  }, [form, refusals]);
}

export function NameAndAmount({
  value,
  onChange,
  tried,
  nameRef,
}: {
  value: NamedAmount;
  onChange: (value: NamedAmount) => void;
  /** Says what is missing once it was tried without. */
  tried: boolean;
  nameRef?: RefObject<HTMLInputElement | null>;
}) {
  return (
    <>
      <Field label="Name" error={tried ? nameError(value) : undefined}>
        {(ids) => (
          <Input
            {...ids}
            ref={nameRef}
            autoComplete="off"
            maxLength={60}
            value={value.label}
            onChange={(event) => onChange({ ...value, label: event.target.value })}
          />
        )}
      </Field>
      <Field label="Caffeine in one" error={tried ? amountError(value) : undefined}>
        <Stepper
          label="Caffeine in one"
          unit="mg"
          step={5}
          max={2000}
          value={value.caffeineMg}
          onChange={(caffeineMg) => onChange({ ...value, caffeineMg })}
        />
      </Field>
    </>
  );
}

/** How many, and when: what holding a preset sets. */
export function ServingsAndTime({
  servings,
  onServings,
  when,
  onWhen,
  isAhead,
  today,
}: {
  servings: number;
  onServings: (servings: number) => void;
  when: LocalTime;
  onWhen: (when: LocalTime) => void;
  /** The time has not come yet. */
  isAhead: boolean;
  /** In the bar's zone. */
  today: string;
}) {
  return (
    <>
      <Field label="Servings">
        {/* None at all is not a drink: Undo and Delete are for that. */}
        <ServingsStepper value={servings} onChange={onServings} min={0.25} />
      </Field>
      <Field label="Time" error={isAhead ? 'That time is still to come.' : undefined}>
        {(ids) => (
          <Input
            {...ids}
            type="time"
            required
            value={when.time}
            // Empty while it is half typed, which is not kept.
            onChange={({ target }) => target.value && onWhen({ ...when, time: target.value })}
            className="h-12 rounded-2xl text-center font-semibold text-lg tabular-nums md:text-lg"
          />
        )}
      </Field>
      <DateField
        required
        label="Day"
        value={when.date}
        today={today}
        onChange={(date) => date && onWhen({ ...when, date })}
      />
    </>
  );
}
