import { type FreezeInterval, freezeFromCounter, splitPortion } from '@dial/shared';
import { localDate } from '@dial/shared/engine/days';
import { roundTo } from '@dial/shared/engine/rounding';
import { type ReactNode, useId, useState } from 'react';
import { BottomSheet } from '@/components/BottomSheet/BottomSheet';
import { ChoicePills } from '@/components/ChoicePills/ChoicePills';
import { DateField } from '@/components/DateField/DateField';
import { Field } from '@/components/Field/Field';
import { FormActions } from '@/components/FormParts/FormParts';
import { SegmentedChoice } from '@/components/SegmentedChoice/SegmentedChoice';
import { Stepper } from '@/components/Stepper/Stepper';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { adjustWeight, freeze, thaw } from '@/lib/bagActions';
import type { BagFacts } from '@/lib/bagFacts';
import { updatePortion } from '@/lib/bags';
import { beansText, gramsText, instantText } from '@/lib/cellarText';
import { haptics } from '@/lib/haptics';
import { onDate } from '@/lib/portionDates';
import { useBarZone, useToday } from '@/lib/useCellar';

type Props = { open: boolean; facts: BagFacts; onClose: () => void };

/**
 * The frame of a sheet about grams: what it does to the bag is in words before it is done, and the
 * one button says it again. Both stay in sight on a short screen.
 */
function GramsSheet({
  open,
  onClose,
  title,
  after,
  action,
  onAction,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  /** What the bag has once it is done: "150 g + 100 g frozen". Null while there is no weight. */
  after: string | null;
  action: string;
  onAction: () => void;
  children: ReactNode;
}) {
  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={title}
      footer={
        <div className="flex flex-col gap-3">
          <p aria-live="polite" className="text-center text-muted-foreground text-sm tabular-nums">
            {after === null ? (
              'Set a weight first.'
            ) : (
              <>
                Leaves <span className="font-semibold text-foreground">{after}</span>
              </>
            )}
          </p>
          <Button
            className="h-14 w-full rounded-2xl text-base tabular-nums"
            disabled={after === null}
            onClick={() => {
              onClose();
              onAction();
            }}
          >
            {action}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4 pb-1">{children}</div>
    </BottomSheet>
  );
}

/** All of a weight, half of it, or any other. */
function Share({
  label,
  most,
  value,
  onChange,
}: {
  label: string;
  most: number;
  value: number | null;
  onChange: (grams: number) => void;
}) {
  const half = roundTo(most / 2, 1);
  return (
    <>
      <SegmentedChoice
        legend="How much"
        options={[
          { value: most, label: `All ${gramsText(most)}` },
          { value: half, label: `Half, ${gramsText(half)}` },
        ]}
        value={value}
        onChange={onChange}
      />
      <Stepper
        large
        label={label}
        unit="g"
        step={5}
        digits={1}
        trim
        min={0.1}
        max={most}
        value={value}
        onChange={onChange}
      />
    </>
  );
}

/** Sets the counter to what the scale says. */
export function AdjustSheet({ open, facts, onClose }: Props) {
  const { bag, frozen } = facts;
  const [grams, setGrams] = useState<number | null>(bag.remainingWeightGrams);
  return (
    <GramsSheet
      open={open}
      onClose={onClose}
      title="Adjust weight"
      after={grams === null ? null : beansText(grams, frozen)}
      action={grams === null ? 'Set weight' : `Set to ${gramsText(grams)}`}
      onAction={() => grams !== null && adjustWeight(bag.id, grams)}
    >
      <p className="text-muted-foreground text-sm">
        What the scale says is on the counter, without the bag.
        {frozen > 0 && ' What is in the freezer stays as it is.'}
      </p>
      <Stepper
        large
        label="On the counter"
        unit="g"
        step={1}
        digits={1}
        trim
        max={50_000}
        value={grams}
        onChange={setGrams}
      />
    </GramsSheet>
  );
}

/** Puts what is on the counter in the freezer, or some of it. */
export function FreezeSheet({ open, facts, onClose }: Props) {
  const { bag, open: portions, frozen } = facts;
  const [part, setPart] = useState<number | null>(null);
  // All of it is all there is by now: an Undo or another device can change that meanwhile.
  const most = bag.remainingWeightGrams;
  const grams = part === null ? most : Math.min(part, most);
  const [note, setNote] = useState('');
  const after = freezeFromCounter(bag, portions, grams);
  return (
    <GramsSheet
      open={open}
      onClose={onClose}
      title="Freeze"
      after={
        after &&
        beansText(after.bag.remainingWeightGrams, roundTo(frozen + after.portion.weightGrams, 1))
      }
      action={`Freeze ${gramsText(grams)}`}
      onAction={() => freeze(bag.id, grams >= most ? undefined : grams, note)}
    >
      <Share label="To freeze" most={most} value={grams} onChange={setPart} />
      <Field label="Note">
        {(ids) => (
          <Input
            {...ids}
            autoComplete="off"
            enterKeyHint="done"
            maxLength={500}
            placeholder="Second jar"
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        )}
      </Field>
    </GramsSheet>
  );
}

/** Puts a portion back on the counter, or some of it. With several, it asks which. */
export function ThawSheet({ open, facts, portionId, onClose }: Props & { portionId: string }) {
  const { bag, open: portions, frozen } = facts;
  const zone = useBarZone();
  const today = useToday();
  const [chosen, setChosen] = useState(portionId);
  const portion = portions.find(({ id }) => id === chosen) ?? portions[0];
  const [part, setPart] = useState<number | null>(null);
  if (!portion) return null;
  const most = portion.weightGrams;
  const grams = part === null ? most : Math.min(part, most);
  const after = splitPortion(bag, portions, portion, grams);
  return (
    <GramsSheet
      open={open}
      onClose={onClose}
      title="Thaw"
      after={
        after &&
        beansText(after.bag.remainingWeightGrams, roundTo(frozen - after.portion.weightGrams, 1))
      }
      action={`Thaw ${gramsText(grams)}`}
      onAction={() => thaw(portion.id, grams >= most ? undefined : grams)}
    >
      {portions.length > 1 && (
        <ChoicePills
          legend="Which portion"
          options={portions.map(({ id, weightGrams, frozenAt, note }) => ({
            value: id,
            label: [gramsText(weightGrams), note ?? instantText(frozenAt, zone, today)].join(' · '),
          }))}
          chosen={[portion.id]}
          onToggle={(id) => {
            setChosen(id);
            setPart(null);
          }}
        />
      )}
      <Share key={portion.id} label="To thaw" most={most} value={grams} onChange={setPart} />
    </GramsSheet>
  );
}

/** Corrects when a portion went into the freezer and came out, and its note. */
export function PortionSheet({
  open,
  portion,
  onClose,
}: {
  open: boolean;
  portion: FreezeInterval;
  onClose: () => void;
}) {
  const form = useId();
  const zone = useBarZone();
  const today = useToday();
  const [before] = useState(portion);
  const dates = {
    frozen: localDate(before.frozenAt, zone),
    thawed: before.thawedAt && localDate(before.thawedAt, zone),
  };
  const [frozen, setFrozen] = useState(dates.frozen);
  const [thawed, setThawed] = useState(dates.thawed);
  const [note, setNote] = useState(before.note ?? '');

  function submit() {
    onClose();
    const now = Date.now();
    // Where the beans are is as it is by now: a date corrects when, and moves nothing.
    const frozenAt =
      frozen === dates.frozen ? portion.frozenAt : onDate(portion.frozenAt, frozen, zone, now);
    const out =
      portion.thawedAt && thawed && thawed !== dates.thawed
        ? onDate(portion.thawedAt, thawed, zone, now)
        : portion.thawedAt;
    // Both on one day can come out the wrong way round.
    const thawedAt = out !== null && out < frozenAt ? frozenAt : out;
    const moved = frozenAt !== portion.frozenAt || thawedAt !== portion.thawedAt;
    const renamed = note.trim() !== (before.note ?? '');
    if (!moved && !renamed) return;
    updatePortion(portion.id, { ...(moved && { frozenAt, thawedAt }), ...(renamed && { note }) });
    haptics.success();
  }

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={`${gramsText(portion.weightGrams)} ${portion.thawedAt ? 'thawed' : 'frozen'}`}
      footer={<FormActions form={form} label="Save" onCancel={onClose} />}
    >
      <form
        id={form}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        className="flex flex-col gap-5 pb-1"
      >
        <DateField
          required
          label="Frozen on"
          value={frozen}
          onChange={(date) => date && setFrozen(date)}
          today={today}
          max={(portion.thawedAt && thawed) ?? today}
        />
        {portion.thawedAt && thawed && (
          <DateField
            required
            label="Thawed on"
            value={thawed}
            onChange={(date) => date && setThawed(date)}
            today={today}
            min={frozen}
          />
        )}
        <Field label="Note">
          {(ids) => (
            <Input
              {...ids}
              autoComplete="off"
              maxLength={500}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          )}
        </Field>
      </form>
    </BottomSheet>
  );
}
