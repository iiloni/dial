import {
  type CreateBag,
  type CreateBrewer,
  type CreateBurrZeroEvent,
  type CreateCoffee,
  type CreateGrinder,
  createBagSchema,
  createBrewerSchema,
  createBurrZeroEventSchema,
  createCoffeeSchema,
  createGrinderSchema,
} from '@dial/shared';
import { dayNumber, instantAt, localDate } from '@dial/shared/engine/days';
import { uuidv7 } from 'uuidv7';
import { addBag, editBag, editPortion, freeze } from '../lib/cellar';
import type { Transaction } from './client';
import {
  type Demo,
  type DemoBrew,
  espressoShots,
  filterBrews,
  oneBrew,
  outsideDrinks,
  type Shots,
  type Timed,
} from './demoBrews';
import { brewers, burrZeroEvents, coffees, grinders } from './schema';

type Some<T, Required extends keyof T> = Partial<T> & Pick<T, Required>;
type DemoGrinder = Some<CreateGrinder, 'name' | 'scaleMin' | 'scaleMax' | 'scaleStep'> & {
  archived?: boolean;
  log?: (Some<CreateBurrZeroEvent, 'eventType'> & { daysAgo: number })[];
};
type DemoBrewer = Some<CreateBrewer, 'name' | 'archetype'> & { archived?: boolean };
type DemoBag = Pick<CreateBag, 'initialWeightGrams'> & {
  priceCents?: number;
  notes?: string;
  // Days ago.
  roasted?: number;
  purchased?: number;
  opened?: number;
  finished?: boolean;
  /** Frozen in this order, then thawed. Without a weight, everything there is by then. */
  portions?: { frozen: number; thawed?: number; weightGrams?: number; note?: string }[];
  /** What the scale says in the end, when that is not what the brews left. */
  left?: number;
  espresso?: Omit<Shots, 'roasted'>;
  filter?: Omit<Shots, 'roasted'>;
  /** Others, with the place of the portion they were ground from, if any. */
  brews?: (Omit<DemoBrew, 'freezeIntervalId'> & {
    day: number;
    hour: number;
    grinder: string;
    brewer: string;
    portion?: number;
    mistake?: boolean;
  })[];
};
type DemoCoffee = Some<CreateCoffee, 'name'> & { archived?: boolean; bags: DemoBag[] };

const GRINDERS: DemoGrinder[] = [
  {
    name: 'Niche Zero',
    brand: 'Niche',
    model: 'Zero',
    burrNote: '63 mm conical, Kony',
    scaleMin: 0,
    scaleMax: 50,
    scaleStep: 0.5,
    isDefault: true,
    log: [
      { eventType: 'swap_burrs', daysAgo: 70, burrLabel: 'Kony', note: 'New set' },
      { eventType: 'adjust_zero', daysAgo: 40, zeroOffsetDelta: 1.5 },
      { eventType: 'adjust_zero', daysAgo: 12, note: 'After a deep clean, not measured' },
    ],
  },
  {
    name: 'Comandante',
    brand: 'Comandante',
    model: 'C40 MK4',
    scaleMin: 0,
    scaleMax: 40,
    scaleStep: 1,
    scaleDirection: 'lower_is_finer',
    log: [{ eventType: 'adjust_zero', daysAgo: 25, zeroOffsetDelta: -0.4 }],
  },
  {
    name: 'Old Encore',
    brand: 'Baratza',
    scaleMin: 1,
    scaleMax: 40,
    scaleStep: 1,
    archived: true,
  },
];

const BREWERS: DemoBrewer[] = [
  {
    name: 'Espresso machine',
    archetype: 'espresso',
    defaultBasketGrams: 18,
    defaultWaterTempC: 93,
    defaultTargetRatio: 2,
    isDefaultForArchetype: true,
  },
  {
    name: 'V60',
    archetype: 'pour_over',
    defaultWaterTempC: 94,
    defaultTargetRatio: 16,
    isDefaultForArchetype: true,
  },
  { name: 'Chemex', archetype: 'pour_over', defaultWaterTempC: 94, defaultTargetRatio: 16 },
  {
    name: 'AeroPress',
    archetype: 'immersion',
    defaultWaterTempC: 88,
    defaultTargetRatio: 14,
    extractionFactorOverride: 0.8,
    isDefaultForArchetype: true,
  },
  { name: 'Moka pot', archetype: 'stovetop', defaultTargetRatio: 10, archived: true },
];

const COFFEES: DemoCoffee[] = [
  {
    name: 'Worka Sakaro',
    roaster: 'Lantern Coffee',
    origins: ['Ethiopia'],
    varietals: ['Heirloom'],
    process: 'washed',
    roastLevel: 'light',
    tastingNotes: ['Jasmine', 'Peach', 'Black tea'],
    bags: [
      {
        initialWeightGrams: 250,
        roasted: 24,
        purchased: 20,
        opened: 8,
        priceCents: 1650,
        filter: { first: 8, last: 0, grind: 24.6 },
        brews: [
          {
            day: 5,
            hour: 10.4,
            grinder: 'Comandante',
            brewer: 'AeroPress',
            doseGrams: 16,
            grindSetting: 20,
            waterTempC: 88,
            waterWeightGrams: 220,
            yieldGrams: 196,
            steepTimeSeconds: 120,
            tasteBucket: 'balanced',
            rating: 4,
          },
          {
            day: 3,
            hour: 15.6,
            grinder: 'Comandante',
            brewer: 'V60',
            doseGrams: 20,
            temperatureMode: 'iced',
            grindSetting: 20,
            waterTempC: 94,
            waterWeightGrams: 180,
            iceWeightGrams: 120,
            yieldGrams: 262,
            brewTimeSeconds: 155,
            tasteBucket: 'balanced',
            rating: 5,
            notes: 'Iced tea with peach',
          },
          {
            day: 2,
            hour: 16.5,
            grinder: 'Comandante',
            brewer: 'V60',
            doseGrams: 15,
            notes: 'Logged twice',
            mistake: true,
          },
        ],
      },
      {
        initialWeightGrams: 250,
        roasted: 80,
        opened: 66,
        priceCents: 1650,
        finished: true,
        filter: { first: 66, last: 49, grind: 24.6 },
      },
      { initialWeightGrams: 250, roasted: 120, opened: 104, left: 0, finished: true },
      { initialWeightGrams: 250, roasted: 160, opened: 140, left: 4.5, finished: true },
    ],
  },
  {
    name: 'House Espresso',
    roaster: 'Corner Roastery',
    origins: ['Brazil', 'Guatemala'],
    process: 'natural',
    roastLevel: 'medium_dark',
    tastingNotes: ['Chocolate', 'Hazelnut'],
    peakStartDays: 6,
    peakEndDays: 28,
    bags: [
      {
        initialWeightGrams: 1000,
        roasted: 35,
        purchased: 30,
        opened: 26,
        priceCents: 2900,
        portions: [
          { frozen: 26, thawed: 13, weightGrams: 250 },
          { frozen: 26, weightGrams: 250, note: 'Second jar' },
          { frozen: 26, weightGrams: 180.5 },
        ],
        espresso: { first: 26, last: 0, grind: 15.2 },
        brews: [
          {
            day: 5,
            hour: 18,
            grinder: 'Niche Zero',
            brewer: 'AeroPress',
            drinkStyle: 'cold_brew',
            temperatureMode: 'iced',
            doseGrams: 60,
            grindSetting: 40,
            waterTempC: 20,
            waterWeightGrams: 700,
            yieldGrams: 610,
            steepTimeSeconds: 57_600,
            tasteBucket: 'balanced',
            rating: 4,
            servings: 0.35,
          },
          ...[17, 4].map((day) => ({
            day,
            hour: 11,
            grinder: 'Niche Zero',
            brewer: 'Espresso machine',
            portion: 2,
            groundFrozen: true,
            doseGrams: 18,
            grindSetting: 12.5,
            waterTempC: 93,
            yieldGrams: 38,
            brewTimeSeconds: 29,
            tasteBucket: 'balanced' as const,
            rating: 5,
            notes: 'Straight from the freezer',
          })),
        ],
      },
      {
        initialWeightGrams: 340,
        roasted: 56,
        purchased: 50,
        opened: 48,
        priceCents: 1200,
        finished: true,
        espresso: { first: 48, last: 32, grind: 15.2 },
      },
      {
        initialWeightGrams: 500,
        roasted: 84,
        purchased: 78,
        opened: 76,
        priceCents: 1600,
        finished: true,
        espresso: { first: 76, last: 53, grind: 15.2 },
      },
    ],
  },
  {
    name: 'Finca La Esperanza',
    roaster: 'Lantern Coffee',
    origins: ['Colombia'],
    varietals: ['Pink Bourbon'],
    process: 'anaerobic',
    processNote: '96 h, whole cherry',
    roastLevel: 'medium_light',
    tastingNotes: ['Red wine', 'Raspberry'],
    bags: [
      { initialWeightGrams: 200, roasted: 4, purchased: 1, priceCents: 2400 },
      {
        initialWeightGrams: 200,
        roasted: 50,
        portions: [{ frozen: 38 }],
        priceCents: 2400,
        brews: [20, 9].map((day) => ({
          day,
          hour: 9.5,
          grinder: 'Comandante',
          brewer: 'Chemex',
          portion: 0,
          groundFrozen: true,
          doseGrams: 30,
          grindSetting: 26,
          waterTempC: 94,
          waterWeightGrams: 500,
          yieldGrams: 440,
          brewTimeSeconds: 270,
          tasteBucket: 'balanced' as const,
          rating: 5,
          notes: 'Raspberry, for two',
          servings: 0.5,
        })),
      },
    ],
  },
  {
    name: 'Night Shift',
    roaster: 'Corner Roastery',
    origins: ['Peru'],
    process: 'washed',
    roastLevel: 'medium',
    caffeineClass: 'decaf',
    tastingNotes: ['Caramel'],
    bags: [
      {
        initialWeightGrams: 340,
        opened: 5,
        notes: 'No roast date on the bag',
        brews: [5, 3, 1].map((day, index) => ({
          day,
          hour: 20.2,
          grinder: 'Niche Zero',
          brewer: 'Espresso machine',
          doseGrams: 17,
          grindSetting: 13 - index * 0.5,
          waterTempC: 92,
          yieldGrams: 36,
          brewTimeSeconds: 24 + index * 3,
          tasteBucket: index === 0 ? ('sour' as const) : ('balanced' as const),
          rating: 3 + index / 2 > 3.5 ? 4 : 3,
        })),
      },
    ],
  },
  { name: 'Yellow Label', roaster: 'Harbor', roastLevel: 'dark', bags: [] },
  {
    name: 'Holiday Blend',
    roaster: 'Harbor',
    roastLevel: 'medium',
    archived: true,
    bags: [{ initialWeightGrams: 340, roasted: 200, opened: 190, left: 0, finished: true }],
  },
];

/** Gear, a cellar and what was drunk, dated back from now, with a bag in every state. */
export async function addDemoCellar(
  tx: Transaction,
  { barId, userId, zone, now }: { barId: string; userId: string; zone: string; now: Date },
) {
  const today = dayNumber(localDate(now, zone));
  const at = (days: number, hour: number) =>
    new Date(instantAt(today - days + hour / 24, zone)).toISOString();
  const daysAgo = (days: number) => at(days, 9);
  const dateAgo = (days?: number) => (days === undefined ? null : localDate(daysAgo(days), zone));
  const archivedAt = (archived?: boolean) => (archived ? now : null);
  const demo: Demo = {
    tx,
    barId,
    userId,
    now,
    at,
    grinders: new Map(),
    brewers: new Map(),
    events: [],
  };

  for (const { archived, log = [], ...values } of GRINDERS) {
    const grinder = createGrinderSchema.parse({ ...values, id: uuidv7() });
    await tx.insert(grinders).values({ ...grinder, barId, archivedAt: archivedAt(archived) });
    demo.grinders.set(grinder.name, grinder);
    for (const { daysAgo: days, ...rest } of log) {
      const event = createBurrZeroEventSchema.parse({
        ...rest,
        id: uuidv7(),
        grinderId: grinder.id,
        occurredAt: daysAgo(days),
      });
      const occurredAt = new Date(event.occurredAt);
      await tx.insert(burrZeroEvents).values({ ...event, barId, occurredAt });
      demo.events.push(event);
    }
  }

  for (const { archived, ...values } of BREWERS) {
    const brewer = createBrewerSchema.parse({ ...values, id: uuidv7() });
    await tx.insert(brewers).values({ ...brewer, barId, archivedAt: archivedAt(archived) });
    demo.brewers.set(brewer.name, brewer.id);
  }

  for (const { archived, bags, ...values } of COFFEES) {
    const coffee = createCoffeeSchema.parse({ ...values, id: uuidv7() });
    await tx.insert(coffees).values({ ...coffee, barId, archivedAt: archivedAt(archived) });
    for (const demoBag of bags) {
      const { roasted, purchased, opened, finished, portions = [], left, ...others } = demoBag;
      const { espresso, filter, brews = [], ...rest } = others;
      const bag = createBagSchema.parse({
        currency: 'USD',
        ...rest,
        id: uuidv7(),
        coffeeId: coffee.id,
        roastDate: dateAgo(roasted),
        purchaseDate: dateAgo(purchased),
        openedDate: dateAgo(opened),
      });
      await addBag(tx, barId, bag);

      const timed: Timed[] = [];
      const portionIds = portions.map(({ frozen, thawed, weightGrams, note = null }) => {
        const id = uuidv7();
        const frozenAt = at(frozen, 7);
        const jar = { id, bagId: bag.id, frozenAt, weightGrams, note };
        timed.push({ at: frozenAt, run: () => freeze(tx, barId, jar) });
        if (thawed !== undefined) {
          const dates = { frozenAt, thawedAt: at(thawed, 7) };
          timed.push({ at: dates.thawedAt, run: () => editPortion(tx, barId, id, dates) });
        }
        return id;
      });
      if (espresso)
        timed.push(...espressoShots(demo, bag.id, { ...espresso, roasted: roasted ?? 0 }));
      if (filter) timed.push(...filterBrews(demo, bag.id, { ...filter, roasted: roasted ?? 0 }));
      for (const { portion, ...brew } of brews) {
        const freezeIntervalId = portion === undefined ? null : portionIds[portion]!;
        timed.push(...oneBrew(demo, bag.id, { ...brew, freezeIntervalId }));
      }
      for (const { run } of timed.sort((a, b) => a.at.localeCompare(b.at))) await run();

      if (left !== undefined) await editBag(tx, barId, bag.id, { remainingWeightGrams: left });
      if (finished) await editBag(tx, barId, bag.id, { finished });
    }
  }
  await outsideDrinks(demo);
}
