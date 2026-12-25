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
  /** What the scale says in the end, once some has been brewed. */
  left?: number;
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
        left: 142,
        priceCents: 1650,
      },
      {
        initialWeightGrams: 250,
        roasted: 80,
        opened: 66,
        left: 0,
        priceCents: 1650,
        finished: true,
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
        left: 118,
        priceCents: 2900,
        portions: [
          { frozen: 26, thawed: 6, weightGrams: 250 },
          { frozen: 26, weightGrams: 250, note: 'Second jar' },
          { frozen: 26, weightGrams: 180.5 },
        ],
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
      { initialWeightGrams: 200, roasted: 50, portions: [{ frozen: 38 }], priceCents: 2400 },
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
    bags: [{ initialWeightGrams: 340, opened: 5, left: 290, notes: 'No roast date on the bag' }],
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

/** Gear and a cellar to try the app on, dated back from now, with a bag in every state. */
export async function addDemoCellar(
  tx: Transaction,
  { barId, zone, now }: { barId: string; zone: string; now: Date },
) {
  const today = dayNumber(localDate(now, zone));
  const daysAgo = (days: number) => new Date(instantAt(today - days + 0.375, zone)).toISOString();
  const dateAgo = (days?: number) => (days === undefined ? null : localDate(daysAgo(days), zone));
  const archivedAt = (archived?: boolean) => (archived ? now : null);

  for (const { archived, log = [], ...values } of GRINDERS) {
    const grinder = createGrinderSchema.parse({ ...values, id: uuidv7() });
    await tx.insert(grinders).values({ ...grinder, barId, archivedAt: archivedAt(archived) });
    for (const { daysAgo: days, ...rest } of log) {
      const event = createBurrZeroEventSchema.parse({
        ...rest,
        id: uuidv7(),
        grinderId: grinder.id,
        occurredAt: daysAgo(days),
      });
      const occurredAt = new Date(event.occurredAt);
      await tx.insert(burrZeroEvents).values({ ...event, barId, occurredAt });
    }
  }

  for (const { archived, ...values } of BREWERS) {
    const brewer = createBrewerSchema.parse({ ...values, id: uuidv7() });
    await tx.insert(brewers).values({ ...brewer, barId, archivedAt: archivedAt(archived) });
  }

  for (const { archived, bags, ...values } of COFFEES) {
    const coffee = createCoffeeSchema.parse({ ...values, id: uuidv7() });
    await tx.insert(coffees).values({ ...coffee, barId, archivedAt: archivedAt(archived) });
    for (const { roasted, purchased, opened, finished, portions = [], left, ...rest } of bags) {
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
      const thaws = [];
      for (const { frozen, thawed, weightGrams, note = null } of portions) {
        const id = uuidv7();
        const frozenAt = daysAgo(frozen);
        await freeze(tx, barId, { id, bagId: bag.id, frozenAt, weightGrams, note });
        if (thawed !== undefined) thaws.push({ id, frozenAt, thawedAt: daysAgo(thawed) });
      }
      for (const { id, ...dates } of thaws) await editPortion(tx, barId, id, dates);
      if (left !== undefined) await editBag(tx, barId, bag.id, { remainingWeightGrams: left });
      if (finished) await editBag(tx, barId, bag.id, { finished });
    }
  }
}
