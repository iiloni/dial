import { type Archetype, archetypeSchema } from '@dial/shared';
import { z } from 'zod';
import { type BrewSearch, brewSearchSchema } from './brewSearch';

/**
 * The brew timer's state and its arithmetic (docs/spec.md, "Brew timer"), without a clock of its
 * own: every function takes the time. `lib/brewTimer.ts` keeps the state on the device.
 *
 * Time comes from the wall clock alone, so a locked screen, a sleeping tab or a reload costs
 * nothing. It also means that a clock set forward counts as time gone by: nothing tells it from
 * a device that slept. One set back is seen and made up for (`followClock`).
 */
export const brewTimerSchema = z.object({
  /** When it was first started, which tells one timer from the next. */
  id: z.number(),
  /** When it was last started or resumed, which tells one stretch of running from the next. */
  run: z.number(),
  archetype: archetypeSchema,
  /** The address of the brew it belongs to, where the dock leads back to. */
  brew: brewSearchSchema,
  /** Time gone by before `startedAt`. */
  accumulatedMs: z.number().min(0),
  /** What the running time counts from. Null while it is paused. */
  startedAt: z.number().nullable(),
  /** When it was last paused, which is when the brew was done (`brewedAt`). */
  pausedAt: z.number().nullable(),
  /** Elapsed time at the first drip or the release. */
  splitMs: z.number().min(0).nullable(),
});
export type BrewTimer = z.infer<typeof brewTimerSchema>;

const HOUR_MS = 3_600_000;

/** When a shot has reached the time most are done from, which has a cue of its own. */
export const ESPRESSO_CUE_MS = 25_000;

/** What the split marks. The other archetypes have none. */
export const SPLIT_LABELS: Partial<Record<Archetype, string>> = {
  espresso: 'First drip',
  immersion: 'Release',
};

/** Whether a pause has filled in the whole time, also when it was resumed since. */
export const wasPaused = (timer: BrewTimer) => !isRunning(timer) || timer.run !== timer.id;

export const isRunning = (timer: BrewTimer | null) => timer !== null && timer.startedAt !== null;

export function elapsedMs(timer: BrewTimer, now: number) {
  return timer.accumulatedMs + (timer.startedAt === null ? 0 : Math.max(0, now - timer.startedAt));
}

export function startTimer(archetype: Archetype, brew: BrewSearch, now: number): BrewTimer {
  return {
    id: now,
    run: now,
    archetype,
    brew,
    accumulatedMs: 0,
    startedAt: now,
    pausedAt: null,
    splitMs: null,
  };
}

export function pauseTimer(timer: BrewTimer, now: number): BrewTimer {
  if (!isRunning(timer)) return timer;
  return { ...timer, accumulatedMs: elapsedMs(timer, now), startedAt: null, pausedAt: now };
}

export function resumeTimer(timer: BrewTimer, now: number): BrewTimer {
  if (isRunning(timer)) return timer;
  return { ...timer, run: now, startedAt: now, pausedAt: null };
}

/** Marks the split now, or moves it here. */
export function splitTimer(timer: BrewTimer, now: number): BrewTimer {
  if (!isRunning(timer) || !SPLIT_LABELS[timer.archetype]) return timer;
  return { ...timer, splitMs: elapsedMs(timer, now) };
}

/** Follows its brew. A split goes with its archetype: a first drip is no release. */
export function moveTimer(
  timer: BrewTimer,
  {
    archetype = timer.archetype,
    brew = timer.brew,
  }: Partial<Pick<BrewTimer, 'archetype' | 'brew'>>,
): BrewTimer {
  const splitMs = archetype === timer.archetype ? timer.splitMs : null;
  return { ...timer, archetype, brew, splitMs };
}

/**
 * Counts what has gone by as done and the rest from now. The time shown stays the same, and a
 * clock set back while nobody looks can then only take what comes after, never what was timed.
 */
export function bankTime(timer: BrewTimer, now: number): BrewTimer {
  if (!isRunning(timer)) return timer;
  return { ...timer, accumulatedMs: elapsedMs(timer, now), startedAt: now };
}

/** The time by the wall clock, and by one that only ever goes forward but may stop in sleep. */
export type Reading = { wall: number; steady: number };
/** What a stretch of running had reached at a reading. */
export type Seen = { run: number; ms: number; steady: number };

/** Two clocks that count the same time still differ by a little. */
const CLOCK_SLACK_MS = 250;

/**
 * Makes up for a wall clock that was set back. The steady clock says how much time has gone by at
 * least; where the timer shows less, it takes that. It works from what this page last saw of the
 * same stretch, so two tabs that both notice do not make up for it twice.
 */
export function followClock(
  timer: BrewTimer,
  seen: Seen | null,
  { wall, steady }: Reading,
): { timer: BrewTimer; seen: Seen | null } {
  if (!isRunning(timer)) return { timer, seen: null };
  const ms = elapsedMs(timer, wall);
  if (seen?.run === timer.run) {
    const least = seen.ms + (steady - seen.steady);
    if (ms < least - CLOCK_SLACK_MS)
      return {
        timer: { ...timer, accumulatedMs: least, startedAt: wall },
        seen: { run: timer.run, ms: least, steady },
      };
    // Kept as it was, or a clock that is set back bit by bit would never be noticed.
    if (ms < least) return { timer, seen };
  }
  return { timer, seen: { run: timer.run, ms, steady } };
}

/** How long a timer can run before it looks forgotten. Cold brew steeps for longer than a day. */
export const forgottenAfterMs = (archetype: Archetype) =>
  (archetype === 'immersion' ? 72 : 24) * HOUR_MS;

/** Whether it was left running for so long that it is offered for discarding. */
export const isForgotten = (timer: BrewTimer, now: number) =>
  isRunning(timer) && elapsedMs(timer, now) > forgottenAfterMs(timer.archetype);

/** The fields of a brew that a timer fills in, in seconds. */
export type TimedFields = {
  preInfusionSeconds?: number | null;
  steepTimeSeconds?: number | null;
  brewTimeSeconds?: number | null;
};

/** The longest a brew can store (docs/data-model.md). */
const MAX_SECONDS = 72 * 3600;
const MAX_PRE_INFUSION_SECONDS = 600;

/** To 0.1 s, cut off rather than rounded: a field says what the timer showed. */
const seconds = (ms: number) => Math.floor(ms / 100) / 10;

/**
 * What the timer has to say about its brew: the split once it is marked, and the whole time while
 * it is paused. A time that a brew cannot store is left out.
 */
export function timedFields(timer: BrewTimer): TimedFields {
  const fields: TimedFields = {};
  const { archetype, splitMs } = timer;
  if (splitMs !== null) {
    const split = seconds(splitMs);
    if (archetype === 'espresso' && split <= MAX_PRE_INFUSION_SECONDS)
      fields.preInfusionSeconds = split;
    if (archetype === 'immersion' && split <= MAX_SECONDS) fields.steepTimeSeconds = split;
  }
  const total = seconds(timer.accumulatedMs);
  if (!isRunning(timer) && total <= MAX_SECONDS) fields.brewTimeSeconds = total;
  return fields;
}

/** The decimal mark of this device's language (docs/spec.md, "Platform"). */
const DECIMAL_MARK =
  new Intl.NumberFormat(undefined, { numberingSystem: 'latn' })
    .formatToParts(1.5)
    .find(({ type }) => type === 'decimal')?.value ?? '.';

const pad = (value: number) => String(value).padStart(2, '0');

/** "28.4", "3:05.2" or "12:04:33": tenths matter to a shot and not to a cold brew. */
export function clockText(ms: number) {
  const tenths = Math.floor(ms / 100);
  const whole = Math.floor(tenths / 10);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor(whole / 60) % 60;
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(whole % 60)}`;
  const rest = `${DECIMAL_MARK}${tenths % 10}`;
  return minutes > 0 ? `${minutes}:${pad(whole % 60)}${rest}` : `${whole}${rest}`;
}

/** For the dock, which has little room: "0:28", "3:05" or "12 h 04". */
export function shortClockText(ms: number) {
  const whole = Math.floor(ms / 1000);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor(whole / 60) % 60;
  return hours > 0 ? `${hours} h ${pad(minutes)}` : `${minutes}:${pad(whole % 60)}`;
}

/** For a screen reader: "3 minutes 5.2 seconds". */
export function spokenTime(ms: number) {
  const whole = Math.floor(ms / 1000);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor(whole / 60) % 60;
  const plural = (value: number, unit: string) => `${value} ${unit}${value === 1 ? '' : 's'}`;
  const parts = [
    hours > 0 && plural(hours, 'hour'),
    minutes > 0 && plural(minutes, 'minute'),
    `${whole % 60}${hours > 0 ? '' : `${DECIMAL_MARK}${Math.floor(ms / 100) % 10}`} seconds`,
  ];
  return parts.filter(Boolean).join(' ');
}
