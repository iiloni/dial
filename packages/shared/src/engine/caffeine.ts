import type { Archetype, CaffeineClass } from '../lists';
import { dayNumber, type Instant, instantAt, instantMs, localDate } from './days';
import { CURVE_HOURS_AFTER_BEDTIME, CUSTOM_EXTRACTION, NEAR_LIMIT_SHARE } from './defaults';
import { fix6, roundTo } from './rounding';

const HOUR_MS = 3_600_000;
const CURVE_STEP_MS = HOUR_MS / 4;
/** A drink this old no longer counts as active. */
const WINDOW_MS = 48 * HOUR_MS;

/** Caffeine in green beans, as a share of their weight. */
const GREEN_CAFFEINE: Record<Exclude<CaffeineClass, 'custom'>, number> = {
  arabica: 0.013,
  robusta: 0.024,
  half_caf: 0.007,
  decaf: 0.001,
};
/** Beans lose water in the roaster, so a gram of roasted ones was more than a gram of green ones. */
const ROAST_LOSS = 1.15;
/** The share of the caffeine that ends up in the cup. */
const EXTRACTION: Record<Archetype, number> = {
  espresso: 0.7,
  stovetop: 0.8,
  pour_over: 0.9,
  immersion: 0.9,
  custom: CUSTOM_EXTRACTION,
};

/** B in docs/algorithms.md, "Caffeine", for a brewer without one of its own. */
export const usualExtraction = (archetype: Archetype) => EXTRACTION[archetype];

/** What a whole brew holds, in whole mg (docs/algorithms.md, "Caffeine"). Servings come later. */
export function estimateCaffeine({
  doseGrams,
  coffee,
  brewer,
}: {
  doseGrams: number;
  coffee: { caffeineClass: CaffeineClass; customCaffeineFraction: number | null };
  brewer: { archetype: Archetype; extractionFactorOverride: number | null };
}) {
  const { caffeineClass, customCaffeineFraction } = coffee;
  // A custom coffee always has its fraction. Without one, the usual bean is the best guess.
  const green =
    caffeineClass === 'custom'
      ? (customCaffeineFraction ?? GREEN_CAFFEINE.arabica)
      : GREEN_CAFFEINE[caffeineClass];
  const extraction = brewer.extractionFactorOverride ?? usualExtraction(brewer.archetype);
  return roundTo(1000 * doseGrams * green * ROAST_LOSS * extraction, 0);
}

export type CaffeineIntake = {
  consumedAt: Instant;
  /** Of one serving. */
  caffeineMg: number;
  servings: number;
  deletedAt: Instant | null;
};

type Drink = { ms: number; mg: number };

const drinksOf = (entries: readonly CaffeineIntake[]): Drink[] =>
  entries
    .filter(({ deletedAt }) => deletedAt === null)
    .map(({ consumedAt, caffeineMg, servings }) => ({
      ms: instantMs(consumedAt),
      mg: caffeineMg * servings,
    }));

function activeAt(drinks: readonly Drink[], ms: number, halfLifeHours: number) {
  let active = 0;
  for (const drink of drinks) {
    const since = ms - drink.ms;
    if (since < 0 || since >= WINDOW_MS) continue;
    active += drink.mg * 0.5 ** (since / HOUR_MS / halfLifeHours);
  }
  return active;
}

/** Caffeine still active at an instant, unrounded. A drink after it counts for nothing yet. */
export function activeMg(entries: readonly CaffeineIntake[], at: Instant, halfLifeHours: number) {
  return activeAt(drinksOf(entries), instantMs(at), halfLifeHours);
}

/** The next bedtime at or after now, in epoch milliseconds. `bedtime` is `HH:MM` in the zone. */
export function nextBedtime(now: Instant, bedtime: string, zone: string) {
  const [hours = 0, minutes = 0] = bedtime.split(':').map(Number);
  const timeOfDay = (hours * 60 + minutes) / 1440;
  const nowMs = instantMs(now);
  for (let day = dayNumber(localDate(now, zone)); ; day += 1) {
    const at = instantAt(day + timeOfDay, zone);
    if (at >= nowMs) return at;
  }
}

type Outlook = {
  entries: readonly CaffeineIntake[];
  now: Instant;
  zone: string;
  /** `HH:MM`. */
  bedtime: string;
  halfLifeHours: number;
};

/** `at` is in epoch milliseconds. */
export type ActiveCaffeine = { at: number; mg: number };

const drunkBy = (entries: readonly CaffeineIntake[], ms: number) =>
  drinksOf(entries).filter((drink) => drink.ms <= ms);

/** What will be left of what has been drunk so far at the next bedtime. */
export function bedtimeProjection({
  entries,
  now,
  zone,
  bedtime,
  halfLifeHours,
  cutoffMg,
}: Outlook & { cutoffMg: number }): ActiveCaffeine & { over: boolean } {
  const at = nextBedtime(now, bedtime, zone);
  const mg = activeAt(drunkBy(entries, instantMs(now)), at, halfLifeHours);
  return { at, mg, over: fix6(mg) > cutoffMg };
}

export type CaffeineDay = {
  totalMg: number;
  /** What is left of the limit, at least 0. */
  remainingMg: number;
  /** How far past the limit it is, at least 0. */
  overMg: number;
  state: 'under' | 'near' | 'over';
};

/** What was drunk on a date in the zone, against the daily limit, unrounded ("The day"). */
export function caffeineDay(
  entries: readonly CaffeineIntake[],
  date: string,
  zone: string,
  limitMg: number,
): CaffeineDay {
  const totalMg = fix6(
    drinksOf(entries)
      .filter(({ ms }) => localDate(ms, zone) === date)
      .reduce((sum, { mg }) => sum + mg, 0),
  );
  const near = totalMg > 0 && totalMg >= fix6(NEAR_LIMIT_SHARE * limitMg);
  return {
    totalMg,
    remainingMg: Math.max(0, limitMg - totalMg),
    overMg: Math.max(0, totalMg - limitMg),
    state: totalMg > limitMg ? 'over' : near ? 'near' : 'under',
  };
}

export type CaffeineCurve = {
  /** In order of time. A drink has two at its instant, before and after it. */
  points: ActiveCaffeine[];
  now: ActiveCaffeine;
  bedtime: ActiveCaffeine;
};

/** Active caffeine from the start of today until after bedtime ("The curve"). */
export function caffeineCurve({
  entries,
  now,
  zone,
  bedtime,
  halfLifeHours,
}: Outlook): CaffeineCurve {
  const nowMs = instantMs(now);
  const bedtimeMs = nextBedtime(now, bedtime, zone);
  const start = instantAt(dayNumber(localDate(now, zone)), zone);
  const end = bedtimeMs + CURVE_HOURS_AFTER_BEDTIME * HOUR_MS;
  const drinks = drunkBy(entries, nowMs).filter(({ ms, mg }) => mg > 0 && ms > start - WINDOW_MS);

  const rises = new Set(drinks.map(({ ms }) => ms).filter((ms) => ms >= start));
  const times = new Set([nowMs, bedtimeMs, end, ...rises]);
  for (let ms = start; ms < end; ms += CURVE_STEP_MS) times.add(ms);

  const pointAt = (at: number) => ({ at, mg: activeAt(drinks, at, halfLifeHours) });
  const points = [...times]
    .sort((a, b) => a - b)
    .flatMap((at) => {
      if (!rises.has(at)) return [pointAt(at)];
      const others = drinks.filter(({ ms }) => ms !== at);
      return [{ at, mg: activeAt(others, at, halfLifeHours) }, pointAt(at)];
    });
  return { points, now: pointAt(nowMs), bedtime: pointAt(bedtimeMs) };
}
