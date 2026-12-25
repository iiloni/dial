import type { BurrZeroEvent } from '@dial/shared';
import { localDate } from '@dial/shared/engine/days';
import { changedValues } from '@/lib/changedValues';
import { onDate } from '@/lib/portionDates';

/** What the form of an entry in the Burr & Zero Log holds while it is filled in. */
export type LogDraft = {
  /** In the bar's zone. */
  date: string;
  /** How much higher the same grind reads from then on. Null when nobody measured it. */
  delta: number | null;
  burrLabel: string;
  note: string;
};

export const newLogDraft = (today: string): LogDraft => ({
  date: today,
  delta: null,
  burrLabel: '',
  note: '',
});

export const logDraftOf = (entry: BurrZeroEvent, zone: string): LogDraft => ({
  date: localDate(entry.occurredAt, zone),
  delta: entry.zeroOffsetDelta,
  burrLabel: entry.burrLabel ?? '',
  note: entry.note ?? '',
});

/**
 * When it happened: now for one logged on the day, since brews of that morning came before it.
 * Another day keeps the time of day, and an entry whose date stays keeps its moment.
 */
export function occurredAtOf(
  { date }: LogDraft,
  { zone, now, before }: { zone: string; now: number; before?: string },
): string {
  const from = before ?? new Date(now).toISOString();
  return localDate(from, zone) === date ? from : onDate(from, date, zone, now);
}

export const logValues = (draft: LogDraft) => ({
  zeroOffsetDelta: draft.delta,
  burrLabel: draft.burrLabel.trim() || null,
  note: draft.note.trim() || null,
});

/** What a draft changes of the entry it was made from, or null for nothing. */
export const logChanges = (
  draft: LogDraft,
  entry: BurrZeroEvent,
  { zone, now }: { zone: string; now: number },
) =>
  changedValues(
    {
      ...logValues(draft),
      occurredAt: occurredAtOf(draft, { zone, now, before: entry.occurredAt }),
    },
    entry,
  );
