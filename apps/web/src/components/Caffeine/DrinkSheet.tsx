import type { CaffeineEntry } from '@dial/shared';
import { Trash2 } from 'lucide-react';
import { type FormEvent, useEffect, useId, useState } from 'react';
import { BottomSheet } from '@/components/BottomSheet/BottomSheet';
import {
  NameAndAmount,
  nameError,
  ServingsAndTime,
  useShowError,
} from '@/components/DrinkFields/DrinkFields';
import { Field } from '@/components/Field/Field';
import { FormActions } from '@/components/FormParts/FormParts';
import { ServingsStepper } from '@/components/ServingsStepper/ServingsStepper';
import { Button } from '@/components/ui/button';
import { changeDrink, removeDrink } from '@/lib/caffeineActions';
import { mgText, timeText } from '@/lib/caffeineText';
import { instantOf, type LocalTime, localTime } from '@/lib/caffeineView';
import { haptics } from '@/lib/haptics';
import { useBarZone, useToday } from '@/lib/useCellar';
import { holdUpdateReload } from '@/lib/useUpdateReloadBlocked';

type Draft = {
  label: string;
  caffeineMg: number | null;
  servings: number;
  /** Null leaves the time as it was, to the second. */
  when: LocalTime | null;
};
const draftOf = ({ label, caffeineMg, servings }: CaffeineEntry): Draft => ({
  label,
  caffeineMg,
  servings,
  when: null,
});

/**
 * Changes something that was drunk. Of a brew that is only how much of it: the rest is the brew's
 * own. A drink from outside can also be deleted.
 */
export function DrinkSheet({
  entry,
  onClose,
}: {
  entry: CaffeineEntry | null;
  onClose: () => void;
}) {
  const form = useId();
  const zone = useBarZone();
  const today = useToday();
  const [openedId, setOpenedId] = useState<string | null>(null);
  // As it was when it was opened, so that only what is changed here is sent. It also stays drawn
  // while the sheet closes.
  const [before, setBefore] = useState(entry);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [tried, setTried] = useState(false);
  if ((entry?.id ?? null) !== openedId) {
    setOpenedId(entry?.id ?? null);
    if (entry) {
      setBefore(entry);
      setDraft(draftOf(entry));
      setTried(false);
    }
  }
  const isDraft =
    entry !== null && before !== null && JSON.stringify(draft) !== JSON.stringify(draftOf(before));
  useEffect(() => (isDraft ? holdUpdateReload() : undefined), [isDraft]);
  useShowError(form, tried);
  if (!before || !draft) return null;

  const change = (changes: Partial<Draft>) => setDraft({ ...draft, ...changes });
  const isBrew = before.source === 'brew';
  const at = draft.when && instantOf(draft.when, zone);
  const isAhead = at !== null && at > Date.now();

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!before || !draft) return;
    const { label, caffeineMg, servings } = draft;
    if (!isBrew && (isAhead || nameError(draft) || caffeineMg === null)) {
      haptics.warning();
      setTried(true);
      return;
    }
    onClose();
    changeDrink(
      before,
      isBrew
        ? { servings }
        : {
            label: label.trim(),
            caffeineMg: caffeineMg ?? undefined,
            servings,
            consumedAt: at === null ? undefined : new Date(at).toISOString(),
          },
    );
  }

  return (
    <BottomSheet
      open={entry !== null}
      onOpenChange={(open) => !open && onClose()}
      title={isBrew ? before.label : 'Edit drink'}
      footer={<FormActions form={form} label="Save" onCancel={onClose} />}
    >
      <form id={form} noValidate onSubmit={submit} className="flex flex-col gap-5 pb-1">
        {isBrew ? (
          <>
            <Field
              label="How much of it you drank"
              hint={
                draft.servings === 0
                  ? 'Not for me'
                  : `${mgText(before.caffeineMg * draft.servings)} of the ${mgText(before.caffeineMg)} in this brew`
              }
            >
              <ServingsStepper
                value={draft.servings}
                onChange={(servings) => change({ servings })}
              />
            </Field>
            <p className="text-muted-foreground text-sm">
              Brewed at {timeText(before.consumedAt, zone)}. This changes only your caffeine, not
              the brew.
            </p>
          </>
        ) : (
          <>
            <NameAndAmount value={draft} onChange={change} tried={tried} />
            <ServingsAndTime
              servings={draft.servings}
              onServings={(servings) => change({ servings })}
              when={draft.when ?? localTime(before.consumedAt, zone)}
              onWhen={(when) => change({ when })}
              isAhead={isAhead}
              today={today}
            />
            <Button
              type="button"
              variant="ghost"
              className="self-start text-destructive"
              onClick={() => {
                onClose();
                removeDrink(before);
              }}
            >
              <Trash2 aria-hidden />
              Delete drink
            </Button>
          </>
        )}
      </form>
    </BottomSheet>
  );
}
