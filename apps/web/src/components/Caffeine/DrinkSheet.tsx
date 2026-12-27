import type { CaffeineEntry } from '@dial/shared';
import { Trash2 } from 'lucide-react';
import { type FormEvent, useId, useState } from 'react';
import { BottomSheet } from '@/components/BottomSheet/BottomSheet';
import {
  DRINK_DRAFT,
  NameAndAmount,
  nameError,
  ServingsAndTime,
  useIsAhead,
  useShowError,
} from '@/components/DrinkFields/DrinkFields';
import { EachOpening } from '@/components/EachOpening/EachOpening';
import { Field } from '@/components/Field/Field';
import { FormActions } from '@/components/FormParts/FormParts';
import { ServingsStepper } from '@/components/ServingsStepper/ServingsStepper';
import { Button } from '@/components/ui/button';
import { changeDrink, removeDrink } from '@/lib/caffeineActions';
import { mgText, timeText } from '@/lib/caffeineText';
import { instantOf, type LocalTime, localTime } from '@/lib/caffeineView';
import { useHour12 } from '@/lib/clock';
import { openDetail } from '@/lib/detailView';
import { haptics } from '@/lib/haptics';
import { useBarZone, useToday } from '@/lib/useCellar';
import { useDraft } from '@/lib/useDraft';
import { useOnce } from '@/lib/useOnce';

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

/** Which drink is open, as it was then, so that only what is changed here is sent. */
export type OpenDrink = { before: CaffeineEntry; draft?: Draft };

type DrinkSheetProps = {
  onClose: () => void;
  /** Undo, after the form was closed with changes in it. */
  onReopen: (drink: OpenDrink) => void;
};

/**
 * Changes something that was drunk. Of a brew that is only how much of it: the rest is the brew's
 * own. A drink from outside can also be deleted.
 */
export function DrinkSheet({ drink, ...props }: DrinkSheetProps & { drink: OpenDrink | null }) {
  return (
    <EachOpening sheet={drink}>
      {(opened, open) => <DrinkForm {...props} open={open} drink={opened} />}
    </EachOpening>
  );
}

function DrinkForm({
  open,
  drink: { before, draft: restored },
  onClose,
  onReopen,
}: DrinkSheetProps & { open: boolean; drink: OpenDrink }) {
  const form = useId();
  const zone = useBarZone();
  const today = useToday();
  useHour12();
  const { draft, change, finish, discard } = useDraft(draftOf(before), restored, DRINK_DRAFT);
  const [refusals, setRefusals] = useState(0);
  const leave = useOnce(onClose);
  useShowError(form, refusals);
  const isBrew = before.source === 'brew';
  const at = draft.when && instantOf(draft.when, zone);
  const isAhead = useIsAhead(at);

  function close() {
    leave(() =>
      discard(`Discarded the changes to ${before.label}`, (kept) =>
        onReopen({ before, draft: kept }),
      ),
    );
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const { label, caffeineMg, servings } = draft;
    const isRefused =
      (at !== null && at > Date.now()) || nameError(draft) !== undefined || caffeineMg === null;
    if (!isBrew && isRefused) {
      haptics.warning();
      setRefusals(refusals + 1);
      return;
    }
    leave(() => {
      finish();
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
    });
  }

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => !next && close()}
      title={isBrew ? before.label : 'Edit drink'}
      footer={<FormActions form={form} label="Save" onCancel={close} />}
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
            <Button
              type="button"
              variant="secondary"
              className="rounded-xl"
              onClick={() => {
                haptics.toggle();
                close();
                // An entry of a brew has its brew's id.
                openDetail({ kind: 'brew', id: before.id });
              }}
            >
              Open the brew
            </Button>
          </>
        ) : (
          <>
            <NameAndAmount value={draft} onChange={change} tried={refusals > 0} />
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
              onClick={() =>
                leave(() => {
                  finish();
                  removeDrink(before);
                })
              }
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
