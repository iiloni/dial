import type { BrewLog } from '@dial/shared';
import { instantAt, localDate, localDay } from '@dial/shared/engine/days';
import { Coffee } from 'lucide-react';
import { useMemo, useRef } from 'react';
import { BrewFrame } from '@/components/BrewFrame/BrewFrame';
import { ChoicePills } from '@/components/ChoicePills/ChoicePills';
import { DateField } from '@/components/DateField/DateField';
import { EmptyState } from '@/components/EmptyState/EmptyState';
import { Field } from '@/components/Field/Field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { compareBags } from '@/lib/bagFacts';
import {
  getBrewDraft,
  offerUnsaved,
  putBrewDraft,
  takeUnsaved,
  useBrewDraft,
  useOpenLogger,
} from '@/lib/brewDraft';
import {
  type BrewDraft,
  type BrewFormValues,
  draftOfBrew,
  hasTyped,
  typeInto,
  valuesOf,
  withBrewer,
} from '@/lib/brewForm';
import { useCaffeineEntries } from '@/lib/caffeine';
import { onDate } from '@/lib/portionDates';
import { saveBrewEdit } from '@/lib/saveBrew';
import { useBrewHistory } from '@/lib/useBrewHistory';
import { useToday } from '@/lib/useCellar';
import { BrewForm } from './BrewForm';
import { BrewHeader } from './BrewHeader';
import { finishTyping, useFinishTyping, useLeaveLogger } from './useLeaveLogger';

const RATINGS = ['1', '2', '3', '4', '5'].map((value) => ({ value, label: value }));

/**
 * The logger of a brew that was saved (`/brew?edit=`). Every field is what was logged, so nothing is
 * filled in anew or predicted, and there is no timer: that one is the next brew's.
 */
export function EditBrew({ id }: { id: string }) {
  const { bags, brewers, history, zone, isAwaited } = useBrewHistory();
  const { entries } = useCaffeineEntries();
  const today = useToday();
  const openLogger = useOpenLogger();
  const leave = useLeaveLogger();
  useFinishTyping();
  const stored = useBrewDraft('edit');
  const row = history.brew(id);
  const entry = entries.find((each) => each.id === id);

  // What was not changed here follows the row: another device may have corrected it meanwhile.
  const base = useMemo(() => row && draftOfBrew(row, entry?.servings ?? 1), [row, entry?.servings]);
  const kept = stored?.id === id ? stored : null;
  const shown: BrewDraft | undefined = base && kept ? { ...kept, filled: base.filled } : base;

  function update(change: (draft: BrewDraft) => BrewDraft) {
    if (!base) return;
    const now = getBrewDraft('edit');
    if (now && now.id !== id)
      offerUnsaved(takeUnsaved('edit'), 'Put away the changes to another brew', openLogger);
    putBrewDraft('edit', change(now?.id === id ? { ...now, filled: base.filled } : base));
  }
  const type = (changes: Partial<BrewFormValues>) => update((now) => typeInto(now, changes));

  const save = useRef(() => {});
  save.current = () => {
    finishTyping();
    const now = getBrewDraft('edit');
    if (base && saveBrewEdit(now?.id === id ? now : base)) leave();
  };
  const values = shown && valuesOf(shown);
  const facts = bags.find(({ bag }) => bag.id === values?.bagId) ?? null;
  const canSave = shown !== undefined;
  const action = useMemo(
    () => ({ label: 'Save', onPress: () => save.current(), disabled: !canSave }),
    [canSave],
  );

  if (!shown || !values || !row)
    return (
      <BrewFrame title="Edit brew">
        {!isAwaited && <EmptyState icon={Coffee} title="That brew is not here any more" />}
      </BrewFrame>
    );

  const brewer = brewers.find((each) => each.id === values.brewerId) ?? null;
  const grinder = history.grinders.find((each) => each.id === values.grinderId) ?? null;
  const isSameSource =
    values.bagId === row.bagId && values.freezeIntervalId === row.freezeIntervalId;
  return (
    <BrewFrame title="Edit brew" action={action}>
      <BrewHeader
        facts={facts}
        brewer={brewer}
        grinder={grinder}
        bags={bags
          .filter(({ bag }) => bag.status !== 'finished' || bag.id === facts?.bag.id)
          .sort(compareBags)}
        brewers={brewers.filter((each) => each.archivedAt === null || each === brewer)}
        grinders={history.grinders.filter((each) => each.archivedAt === null || each === grinder)}
        onBag={({ bag }) => type({ bagId: bag.id, groundFrozen: false, freezeIntervalId: null })}
        onBrewer={(picked) => update((now) => withBrewer(now, picked))}
        onGrinder={(picked) =>
          type({ grinderId: picked?.id ?? null, ...(!picked && { grindSetting: null }) })
        }
      />
      <BrewForm
        draft={shown}
        facts={facts}
        grinder={grinder}
        takenBefore={isSameSource ? row.deductedGrams : 0}
        hasServings={entry !== undefined}
        onUpdate={update}
        onGround={type}
      >
        <WhenAndWhat values={values} row={row} zone={zone} today={today} onType={type} />
        {kept && hasTyped(kept) && (
          <Button
            type="button"
            variant="ghost"
            className="h-12 self-center rounded-xl px-5 text-muted-foreground"
            onClick={() => {
              finishTyping();
              offerUnsaved(takeUnsaved('edit'), 'Changes discarded', openLogger);
              leave();
            }}
          >
            Discard changes
          </Button>
        )}
      </BrewForm>
    </BrewFrame>
  );
}

/** What only a saved brew has: when it was made, and what its drinker thought of it. */
function WhenAndWhat({
  values,
  row,
  zone,
  today,
  onType,
}: {
  values: BrewFormValues;
  row: BrewLog;
  zone: string;
  today: string;
  onType: (changes: Partial<BrewFormValues>) => void;
}) {
  const brewedAt = values.brewedAt ?? row.brewedAt;
  const day = localDay(brewedAt, zone);
  const minutes = Math.floor((day - Math.floor(day)) * 1440 + 1e-6);
  const time = [Math.floor(minutes / 60), minutes % 60]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');
  function setTime(text: string) {
    const [hours, rest] = text.split(':').map(Number);
    if (hours === undefined || rest === undefined || text === time) return;
    const moved = instantAt(Math.floor(day) + (hours * 60 + rest) / 1440, zone);
    onType({ brewedAt: new Date(Math.min(moved, Date.now())).toISOString() });
  }
  return (
    <>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(7rem,auto)] items-start gap-3">
        <DateField
          label="Brewed"
          value={localDate(brewedAt, zone)}
          today={today}
          required
          onChange={(date) =>
            date && onType({ brewedAt: onDate(brewedAt, date, zone, Date.now()) })
          }
        />
        <Field label="Time">
          {(ids) => (
            <Input
              {...ids}
              type="time"
              required
              value={time}
              onChange={(event) => event.target.value && setTime(event.target.value)}
              className="h-12 rounded-2xl px-4 tabular-nums"
            />
          )}
        </Field>
      </div>
      <ChoicePills
        legend="Rating"
        options={RATINGS}
        chosen={values.rating === null ? [] : [String(values.rating)]}
        onToggle={(value) =>
          onType({ rating: Number(value) === values.rating ? null : Number(value) })
        }
      />
      <Field label="Notes">
        {(ids) => (
          <Textarea
            {...ids}
            maxLength={2000}
            value={values.notes ?? ''}
            onChange={(event) => onType({ notes: event.target.value })}
          />
        )}
      </Field>
    </>
  );
}
