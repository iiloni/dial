import type { BurrEventType, BurrZeroEvent, Grinder } from '@dial/shared';
import { Trash2 } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { DateField } from '@/components/DateField/DateField';
import { Field } from '@/components/Field/Field';
import { FormSheet, type FormSheetProps } from '@/components/GearSheets/FormSheet';
import { OptionalStepper } from '@/components/OptionalStepper/OptionalStepper';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useBrewsWith } from '@/lib/brews';
import { cellarSheet } from '@/lib/cellarSheets';
import { plural } from '@/lib/cellarText';
import { logBurrEvent, removeLogEntry } from '@/lib/gearActions';
import { scaleText, settingText } from '@/lib/gearText';
import { updateBurrZeroEvent, useBurrZeroEvents } from '@/lib/grinders';
import { haptics } from '@/lib/haptics';
import { useBarZone, useToday } from '@/lib/useCellar';
import { useDraft } from '@/lib/useDraft';
import { zeroPreview } from '@/lib/zeroPreview';
import {
  type LogDraft,
  logChanges,
  logDraftOf,
  logValues,
  newLogDraft,
  occurredAtOf,
} from './logDraft';

/**
 * Swap burrs, Adjust zero point, or an entry of either to correct. Each says what becomes of old
 * readings before it is saved, for someone who has never done it. No brew ever changes.
 */
export function LogSheet({
  open,
  grinder,
  eventType,
  entry,
  restored,
  onClose,
}: FormSheetProps & {
  grinder: Grinder;
  eventType: BurrEventType;
  /** The one to correct. Without it, this logs a new one. */
  entry?: BurrZeroEvent;
  restored?: { draft: LogDraft; before?: BurrZeroEvent };
}) {
  const zone = useBarZone();
  const today = useToday();
  const isSwap = eventType === 'swap_burrs';
  // As it was when the form opened, so that only what is changed here is sent.
  const [before] = useState(restored?.before ?? entry);
  const { draft, change, finish, discard } = useDraft(
    before ? logDraftOf(before, zone) : newLogDraft(today),
    restored?.draft,
  );
  const occurredAt = occurredAtOf(draft, { zone, now: Date.now(), before: before?.occurredAt });

  function close() {
    discard(before ? 'Discarded the changes' : 'Discarded the entry', (kept) =>
      cellarSheet.set(
        before
          ? { kind: 'editLogEntry', id: before.id, kept: { draft: kept, before } }
          : { kind: isSwap ? 'swapBurrs' : 'adjustZero', id: grinder.id, draft: kept },
      ),
    );
    onClose();
  }

  function submit() {
    finish();
    onClose();
    if (!before) {
      logBurrEvent({ ...logValues(draft), grinderId: grinder.id, eventType, occurredAt });
      return;
    }
    const changes = logChanges(draft, before, { zone, now: Date.now() });
    if (!changes) return;
    updateBurrZeroEvent(before.id, changes);
    haptics.success();
  }

  return (
    <FormSheet
      open={open}
      title={isSwap ? 'Swap burrs' : 'Adjust zero point'}
      label={before ? 'Save' : isSwap ? 'Log the swap' : 'Log it'}
      isValid
      summary={
        isSwap ? undefined : (
          <ZeroSummary
            grinder={grinder}
            entry={before}
            occurredAt={occurredAt}
            delta={draft.delta}
          />
        )
      }
      onSubmit={submit}
      onCancel={close}
    >
      {() => (
        <>
          {isSwap ? (
            <SwapWords grinder={grinder} occurredAt={occurredAt} />
          ) : (
            <p className="text-sm">
              For when the same grind shows another number than before, such as after you cleaned
              the grinder or set its zero again. Brews keep the number you logged: the chart and
              suggested grinds show it moved.
            </p>
          )}
          {isSwap ? (
            <Field label="The new burrs">
              {(ids) => (
                <Input
                  {...ids}
                  autoComplete="off"
                  maxLength={100}
                  placeholder="SSP Multipurpose"
                  value={draft.burrLabel}
                  onChange={(event) => change({ burrLabel: event.target.value })}
                />
              )}
            </Field>
          ) : (
            <Field
              label="The same grind now reads"
              hint="Compared with before. Leave it empty if you didn't measure it."
            >
              <OptionalStepper
                signed
                label="The same grind now reads"
                step={grinder.scaleStep}
                digits={2}
                trim
                min={-9999}
                max={9999}
                start={0}
                value={draft.delta}
                onChange={(delta) => change({ delta })}
              />
            </Field>
          )}
          <DateField
            required
            label="When"
            value={draft.date}
            onChange={(date) => date && change({ date })}
            today={today}
          />
          <Field label="Note">
            {(ids) => (
              <Input
                {...ids}
                autoComplete="off"
                maxLength={500}
                value={draft.note}
                onChange={(event) => change({ note: event.target.value })}
              />
            )}
          </Field>
          {before && (
            <Button
              type="button"
              variant="ghost"
              className="self-center text-muted-foreground"
              onClick={() => {
                finish();
                onClose();
                removeLogEntry(before.id);
              }}
            >
              <Trash2 aria-hidden />
              Take it out of the log
            </Button>
          )}
        </>
      )}
    </FormSheet>
  );
}

function SwapWords({ grinder, occurredAt }: { grinder: Grinder; occurredAt: string }) {
  const brews = useBrewsWith('grinderId', grinder.id);
  const since = brews.filter(
    ({ brewedAt }) => Date.parse(brewedAt) >= Date.parse(occurredAt),
  ).length;
  return (
    <div className="flex flex-col gap-2 text-sm">
      <p>
        For when other burrs go in. They grind differently at the same number, so Dial starts a
        fresh baseline:
      </p>
      <ul className="flex list-disc flex-col gap-1 pl-5 marker:text-muted-foreground">
        <li>
          Earlier brews stay in the drift chart as their own line, with the numbers they have.
        </li>
        <li>Suggested grinds start over, from what you brew after the swap.</li>
        {since > 0 && (
          <li>{`${plural(since, 'brew')} since then ${since === 1 ? 'counts' : 'count'} as made with the new burrs.`}</li>
        )}
      </ul>
    </div>
  );
}

const strong = (text: string): ReactNode => <strong className="font-semibold">{text}</strong>;

/** How an old setting reads with the entry, from the last brew it is about. */
function ZeroSummary({
  grinder,
  entry,
  occurredAt,
  delta,
}: {
  grinder: Grinder;
  entry: BurrZeroEvent | undefined;
  occurredAt: string;
  delta: number | null;
}) {
  const brews = useBrewsWith('grinderId', grinder.id);
  const { events } = useBurrZeroEvents(grinder.id);
  if (!delta)
    return (
      <p className="text-muted-foreground">
        {delta === null
          ? 'Without an amount, the log only notes that the zero moved. Old settings read as they do now.'
          : 'At 0, old settings read as they do now.'}
      </p>
    );
  const others = events.filter(({ id }) => id !== entry?.id);
  const preview = zeroPreview({ grinder, brews, events: others, occurredAt, delta });
  const from = settingText(preview.from, grinder);
  const to = settingText(preview.to, grinder);
  return (
    <div className="flex flex-col gap-1">
      <p>
        {preview.isBrew ? 'Your last brew before it was ground at ' : 'A grind that was '}
        {strong(from)}
        {preview.isCurrent ? '. The same grind is now ' : '. In the chart it shows at '}
        {strong(to)}.
      </p>
      {preview.isOffScale && (
        <p role="alert" className="text-destructive">
          {`That is off this grinder's scale, ${scaleText(grinder)}. Should it be the other way round?`}
        </p>
      )}
    </div>
  );
}
