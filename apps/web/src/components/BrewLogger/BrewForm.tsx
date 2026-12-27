import type { Grinder, GuidedField } from '@dial/shared';
import { ChevronDown } from 'lucide-react';
import { type ReactNode, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Collapse } from '@/components/Collapse/Collapse';
import { Button } from '@/components/ui/button';
import type { BagFacts } from '@/lib/bagFacts';
import {
  type BrewDraft,
  type BrewField,
  type BrewFormValues,
  fieldsOf,
  isTyped,
  ratioOf,
  typeInto,
  valuesOf,
} from '@/lib/brewForm';
import { ratioText } from '@/lib/brewText';
import { type GuidedPlan, lockedWhy } from '@/lib/guidedPlan';
import { haptics } from '@/lib/haptics';
import { useMode } from '@/lib/userSettings';
import { cn } from '@/lib/utils';
import { BrewFields, FIELD_NAMES, type LockOf } from './BrewFields';
import { BrewOptions, type Ground } from './BrewOptions';
import { StepCard } from './StepCard';

/**
 * Everything of a brew under its header: the fields of its archetype, how it was served and how it
 * was ground. Guided shows the essential fields, and the others behind More. With `plan`, the one
 * field to change stands first and the others of the steps are locked.
 */
export function BrewForm({
  draft,
  facts,
  grinder,
  takenBefore = 0,
  hasServings,
  plan = null,
  onAnswer,
  onUpdate,
  onGround,
  onType,
  children,
}: {
  draft: BrewDraft;
  /** Null for a bag that is not there any more. */
  facts: BagFacts | null;
  grinder: Grinder | null;
  /** What a saved brew has taken from the beans it still names. */
  takenBefore?: number;
  hasServings?: boolean;
  /** Left out in Streamlined, for other brewers and for a brew that was saved. */
  plan?: GuidedPlan | null;
  onAnswer?: (takes: boolean) => void;
  onUpdate: (change: (draft: BrewDraft) => BrewDraft) => void;
  onGround: (changes: Ground) => void;
  /** Instead of setting the fields alone. */
  onType?: (changes: Partial<BrewFormValues>) => void;
  /** At the end. */
  children?: ReactNode;
}) {
  const streamlined = useMode() === 'streamlined';
  const values = valuesOf(draft);
  const { essential, more } = fieldsOf(draft.archetype, values);
  const ratio = ratioOf(draft.archetype, values);
  const portion = facts?.portions.find(({ id }) => id === values.freezeIntervalId);
  const held =
    (portion ? portion.weightGrams : (facts?.bag.remainingWeightGrams ?? 0)) + takenBefore;
  // For this shot alone: another bag or brewer has its own steps.
  const shot = `${values.bagId} ${values.brewerId} ${values.previousBrewId}`;
  const [unlocked, setUnlocked] = useState<{ shot: string; fields: GuidedField[] }>();
  const box = useRef<HTMLDivElement>(null);
  const isUnlocked = (field: BrewField) =>
    unlocked?.shot === shot && unlocked.fields.some((each) => each === field);
  const lockOf: LockOf = (field, value) =>
    !plan || field === plan.field || isTyped(draft, field) || isUnlocked(field)
      ? null
      : lockedWhy(field, plan, value);
  function unlock(field: GuidedField) {
    flushSync(() =>
      setUnlocked({ shot, fields: [...(unlocked?.shot === shot ? unlocked.fields : []), field] }),
    );
    // Its button is gone. The number would open the keyboard, so the stepper's own takes the focus.
    box.current?.querySelector<HTMLElement>(`[aria-label="${FIELD_NAMES[field]}"] button`)?.focus();
  }
  // One that was unlocked stays where it is, under the finger: setting it can make it the main one.
  const main = essential.filter((field) => field === plan?.field && !isUnlocked(field));
  const fields = (shown: readonly BrewField[], isInStep = false) => (
    <BrewFields
      fields={shown}
      lockOf={lockOf}
      onUnlock={unlock}
      hasRatio={plan === null}
      isInStep={isInStep}
      draft={draft}
      values={values}
      grinder={grinder}
      held={held}
      onChange={onType ?? ((changes) => onUpdate((now) => typeInto(now, changes)))}
    />
  );
  return (
    <>
      <div ref={box} className="flex flex-col gap-3">
        {plan && onAnswer && (
          <StepCard plan={plan} grinder={grinder} onAnswer={onAnswer}>
            {main.length > 0 && fields(main, true)}
          </StepCard>
        )}
        {fields(
          streamlined
            ? [...essential, ...more]
            : essential.filter((field) => !main.includes(field)),
        )}
        {!streamlined && more.length > 0 && (
          <More>
            {plan && ratio !== null && (
              <p className="flex justify-between gap-3 px-1 pb-3">
                Ratio of coffee to cup
                <span className="font-semibold tabular-nums">{ratioText(ratio)}</span>
              </p>
            )}
            {fields(more)}
          </More>
        )}
      </div>
      <BrewOptions
        draft={draft}
        values={values}
        facts={facts}
        streamlined={streamlined}
        hasServings={hasServings}
        onUpdate={onUpdate}
        onGround={onGround}
      />
      {children}
    </>
  );
}

function More({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="flex flex-col">
      <Button
        type="button"
        variant="ghost"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        className="self-start rounded-xl text-brand"
        onClick={() => {
          haptics.selection();
          setOpen(!open);
        }}
      >
        More
        <ChevronDown
          className={cn('transition-transform duration-200', open && 'rotate-180')}
          aria-hidden
        />
      </Button>
      <Collapse open={open} id={id}>
        <div className="pt-3">{children}</div>
      </Collapse>
    </div>
  );
}
