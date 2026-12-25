import type { Grinder } from '@dial/shared';
import { ChevronDown } from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import type { BagFacts } from '@/lib/bagFacts';
import {
  type BrewDraft,
  type BrewField,
  type BrewFormValues,
  fieldsOf,
  typeInto,
  valuesOf,
} from '@/lib/brewForm';
import { haptics } from '@/lib/haptics';
import { useMode } from '@/lib/userSettings';
import { cn } from '@/lib/utils';
import { BrewFields } from './BrewFields';
import { BrewOptions, type Ground } from './BrewOptions';

/**
 * Everything of a brew under its header: the fields of its archetype, how it was served and how it
 * was ground. Guided shows the essential fields, and the others behind More.
 */
export function BrewForm({
  draft,
  facts,
  grinder,
  takenBefore = 0,
  hasServings,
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
  const portion = facts?.portions.find(({ id }) => id === values.freezeIntervalId);
  const held =
    (portion ? portion.weightGrams : (facts?.bag.remainingWeightGrams ?? 0)) + takenBefore;
  const fields = (shown: readonly BrewField[]) => (
    <BrewFields
      fields={shown}
      draft={draft}
      values={values}
      grinder={grinder}
      held={held}
      onChange={onType ?? ((changes) => onUpdate((now) => typeInto(now, changes)))}
    />
  );
  return (
    <>
      <div className="flex flex-col gap-3">
        {fields(streamlined ? [...essential, ...more] : essential)}
        {!streamlined && more.length > 0 && <More>{fields(more)}</More>}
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
    <>
      <Button
        type="button"
        variant="ghost"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        className="h-12 self-start rounded-xl text-brand"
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
      {open && <div id={id}>{children}</div>}
    </>
  );
}
