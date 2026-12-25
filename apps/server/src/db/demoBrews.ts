import {
  type CreateBrew,
  createBrewSchema,
  createCaffeineEntrySchema,
  type DrinkStyle,
  type GuidedStep,
  type TasteBucket,
} from '@dial/shared';
import type { BurrEvent } from '@dial/shared/engine/burrs';
import {
  diagnose,
  type GuidedRecommendation,
  needsAnswer,
  nextGuidedStep,
  previousShot,
} from '@dial/shared/engine/guided';
import type { GrinderScale } from '@dial/shared/engine/scale';
import { uuidv7 } from 'uuidv7';
import { addBrew, editBrew } from '../lib/brews';
import type { Transaction } from './client';
import { caffeineEntries } from './schema';

/**
 * A few weeks of coffee for the demo bar. The beans get older and the grind follows them, so the
 * drift shows in a chart, over a burr swap and a moved zero point too. Nothing here is random: the
 * same day gives the same brews.
 */

type Some<T, Required extends keyof T> = Partial<T> & Pick<T, Required>;
/** Everything a demo brew is logged with. Times are in days ago, with the hour as a share of one. */
type Demo = {
  tx: Transaction;
  barId: string;
  userId: string;
  now: Date;
  /** The instant of an hour of a day so long ago. */
  at: (daysAgo: number, hour: number) => string;
  grinders: Map<string, GrinderScale & { id: string }>;
  brewers: Map<string, string>;
  events: BurrEvent[];
};
/** Brews to run among the freezes and thaws of their bag, in order of time. */
type Timed = { at: string; run: () => Promise<unknown> };
type DemoBrew = Some<Omit<CreateBrew, 'id' | 'bagId' | 'brewerId' | 'grinderId'>, 'doseGrams'>;

/** What no two days of making coffee have in common, over and over. */
const JITTER = [0, -0.6, 0.8, 0.3, -0.9, 0.5, -0.2, 0.9, -0.4, 0.1, 0.6];
const jitter = (index: number) => JITTER[index % JITTER.length]!;

const ESPRESSO_STYLES: DrinkStyle[] = ['flat_white', 'straight_espresso', 'cappuccino', 'cortado'];
const TASTE_NOTES: Partial<Record<TasteBucket, string>> = {
  balanced: 'Sweet, hazelnut, long finish',
  sour: 'Thin and sharp',
  bitter: 'Dry at the end',
  both_sour_bitter: 'Sprayed from one side',
};

async function log(
  { tx, barId, userId, now, grinders, brewers }: Demo,
  bagId: string,
  { grinder, brewer, ...values }: DemoBrew & { grinder: string; brewer: string },
) {
  const brew = createBrewSchema.parse({
    ...values,
    id: uuidv7(),
    bagId,
    brewerId: brewers.get(brewer),
    grinderId: grinders.get(grinder)!.id,
  });
  await addBrew(tx, { barId, userId }, brew, now);
  return brew;
}

export type Shots = {
  /** Days ago. */
  roasted: number;
  first: number;
  last: number;
  /** The setting that would be right for beans of 8 days, on the zero point of today. */
  grind: number;
};

/** Finer by this much each day, as a bag of espresso ages. */
const DRIFT_PER_DAY = 0.12;
const NICHE = 'Niche Zero';
/** The burrs before the swap ground this much finer at the same reading. */
const OLD_BURRS = 3;

/**
 * Espresso every morning but some, dialed in as the guided flow says. The time a shot takes comes
 * from how far the setting is from the right one, and the taste from the time.
 */
export function espressoShots(demo: Demo, bagId: string, shots: Shots): Timed[] {
  const grinder = demo.grinders.get(NICHE)!;
  const events = demo.events.filter(({ grinderId }) => grinderId === grinder.id);
  /** What the dial reads at an instant for a setting on the zero point and burrs of today. */
  const readingShift = (at: string) => {
    const after = events.filter(({ occurredAt }) => new Date(occurredAt) > new Date(at));
    if (after.some(({ eventType }) => eventType === 'swap_burrs')) return OLD_BURRS;
    return -after.reduce((sum, { zeroOffsetDelta }) => sum + (zeroOffsetDelta ?? 0), 0);
  };
  const rightAt = (day: number) => shots.grind - DRIFT_PER_DAY * (shots.roasted - day - 8);
  const oldBurrsAt = (at: string) => readingShift(at) === OLD_BURRS;

  type Pulled = {
    id: string;
    previousBrewId: string | null;
    brewedAt: string;
    deletedAt: null;
    grinderId: string;
    guidedStep: GuidedStep | null;
    guidedRecommendation: GuidedRecommendation | null;
    guidedAccepted: boolean | null;
    doseGrams: number;
    yieldGrams: number;
    brewTimeSeconds: number | null;
    tasteBucket: TasteBucket | null;
    grindSetting: number;
  };
  const pulled: Pulled[] = [];

  const pull = async (day: number, at: string, index: number, isLast: boolean) => {
    let previous = pulled.at(-1);
    // New burrs start over.
    if (previous && oldBurrsAt(previous.brewedAt) !== oldBurrsAt(at)) previous = undefined;
    const shift = readingShift(at);
    const doseGrams = 18;
    let setting = Math.round(rightAt(day)) + 2 + shift;
    let yieldGrams = 36;
    if (previous) {
      const { field, value } = previous.guidedRecommendation ?? { field: null, value: null };
      setting = field === 'grindSetting' ? value! : previous.grindSetting;
      setting += shift - readingShift(previous.brewedAt);
      yieldGrams = field === 'yieldGrams' ? value! : previous.yieldGrams;
    }
    const flow = 30 * Math.exp(0.17 * (rightAt(day) - (setting - shift))) + jitter(index);
    // One morning the scale was not on, and one puck cracked.
    const measured = index % 13 !== 11;
    const cracked = index % 13 === 8;
    const taste = cracked
      ? 'both_sour_bitter'
      : flow < 27.5
        ? 'sour'
        : flow > 32.5
          ? 'bitter'
          : 'balanced';
    const guidedStep = nextGuidedStep(previous ?? null);
    const shot = {
      previousBrewId: previous?.id ?? null,
      brewedAt: at,
      doseGrams,
      yieldGrams,
      brewTimeSeconds: measured ? Math.round((flow * yieldGrams) / (2 * doseGrams)) : null,
      tasteBucket: measured ? (taste as TasteBucket) : null,
      grindSetting: setting,
      guidedStep,
    };
    const recommendation =
      shot.tasteBucket &&
      diagnose({
        ...shot,
        tasteBucket: shot.tasteBucket,
        step: guidedStep,
        grinder,
        basketGrams: doseGrams,
        previous: previousShot({ ...shot, grinderId: grinder.id }, pulled, events),
      });
    const guided = {
      guidedRecommendation: recommendation,
      // The last one still waits for its answer.
      guidedAccepted: recommendation && !(isLast && needsAnswer(recommendation)) ? true : null,
    };
    const dialingIn = index < 3;
    const { id } = await log(demo, bagId, {
      ...shot,
      ...guided,
      grinder: NICHE,
      brewer: 'Espresso machine',
      drinkStyle: dialingIn
        ? 'straight_espresso'
        : ESPRESSO_STYLES[index % ESPRESSO_STYLES.length]!,
      waterTempC: 93,
      preInfusionSeconds: 5,
      rating: shot.tasteBucket && (taste === 'balanced' ? 4 + (index % 2) : 2 + (index % 2)),
      notes: (index % 4 === 0 && shot.tasteBucket && TASTE_NOTES[shot.tasteBucket]) || null,
      // Sips while dialing in, and now and then one for a guest.
      servings: dialingIn ? 0.25 : index % 9 === 6 ? 0 : 1,
    });
    pulled.push({ ...shot, ...guided, id, deletedAt: null, grinderId: grinder.id });
  };

  const days: [day: number, hour: number][] = [];
  for (let day = shots.first; day >= shots.last; day--) {
    if ((shots.first - day) % 8 === 6) continue;
    const hour = 7.6 + jitter(day) / 3;
    days.push([day, hour]);
    if (day === shots.first) days.push([day, hour + 0.15], [day, hour + 0.3]);
  }
  return days
    .map(([day, hour]) => ({ day, at: demo.at(day, hour) }))
    .filter(({ at }) => new Date(at) <= demo.now)
    .map(({ day, at }, index, all) => ({
      at,
      run: () => pull(day, at, index, index === all.length - 1),
    }));
}

/** Filter coffee in the afternoon, by hand, on a grinder whose clicks are whole. */
export function filterBrews(demo: Demo, bagId: string, shots: Shots): Timed[] {
  let previousBrewId: string | null = null;
  const brews: Timed[] = [];
  for (let day = shots.first; day >= shots.last; day--) {
    if ((shots.first - day) % 7 === 5) continue;
    const at = demo.at(day, 14.2 + jitter(day) / 2);
    if (new Date(at) > demo.now) continue;
    const index = brews.length;
    const grindSetting = Math.round(shots.grind - DRIFT_PER_DAY * (shots.roasted - day - 8));
    const tasteBucket = index === 0 ? 'watery' : index % 6 === 4 ? null : 'balanced';
    const run = async () => {
      const brew = await log(demo, bagId, {
        previousBrewId,
        brewedAt: at,
        grinder: 'Comandante',
        brewer: 'V60',
        doseGrams: 15,
        // Too coarse the first time.
        grindSetting: grindSetting + (index === 0 ? 3 : 0),
        waterTempC: 94,
        waterWeightGrams: 240,
        yieldGrams: 208 + Math.round(jitter(index) * 4),
        brewTimeSeconds: 165 + Math.round(jitter(index) * 10) - (index === 0 ? 30 : 0),
        extractionParams:
          index === 0
            ? null
            : [
                { name: 'Bloom', value: '45 g, 40 s' },
                { name: 'Pours', value: '3' },
              ],
        tasteBucket,
        rating: tasteBucket && (index === 0 ? 2 : 4 + (index % 2)),
        notes: index % 5 === 2 ? 'Peach, black tea' : null,
        servings: index % 4 === 3 ? 0.5 : 1,
      });
      previousBrewId = brew.id;
    };
    brews.push({ at, run });
  }
  return brews;
}

/** One brew of its own. A `mistake` is deleted again. */
export function oneBrew(
  demo: Demo,
  bagId: string,
  {
    day,
    hour,
    mistake,
    ...values
  }: DemoBrew & { day: number; hour: number; mistake?: boolean; grinder: string; brewer: string },
): Timed[] {
  const at = demo.at(day, hour);
  if (new Date(at) > demo.now) return [];
  const run = async () => {
    const { id } = await log(demo, bagId, { ...values, brewedAt: at });
    if (mistake) await editBrew(demo.tx, demo.barId, id, { deleted: true }, demo.now);
  };
  return [{ at, run }];
}

/** What was drunk besides: tea most weeks, a soda now and then, and coffee somewhere else. */
export async function outsideDrinks({ tx, barId, userId, now, at }: Demo) {
  const drinks = [
    { every: 4, hour: 16.1, source: 'preset', label: 'Black Tea', caffeineMg: 47 },
    { every: 7, hour: 12.8, source: 'preset', label: 'Soda', caffeineMg: 34 },
    { every: 9, hour: 10.5, source: 'custom', label: 'Flat white, café', caffeineMg: 130 },
  ];
  for (const { every, hour, ...drink } of drinks)
    for (let day = every - 3; day < 50; day += every) {
      const consumedAt = at(day, hour + jitter(day));
      if (new Date(consumedAt) > now) continue;
      const servings = drink.label === 'Black Tea' && day % 3 === 0 ? 2 : 1;
      const entry = createCaffeineEntrySchema.parse({
        ...drink,
        id: uuidv7(),
        consumedAt,
        servings,
      });
      await tx
        .insert(caffeineEntries)
        .values({ ...entry, barId, userId, consumedAt: new Date(consumedAt) });
    }
}

export type { Demo, DemoBrew, Timed };
