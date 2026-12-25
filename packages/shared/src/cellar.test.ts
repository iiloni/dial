import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { createBagSchema, updateBagSchema } from './bags';
import { createBrewerSchema, defaultBrewer, updateBrewerSchema } from './brewers';
import { createCoffeeSchema, updateCoffeeSchema } from './coffees';
import { createFreezeIntervalSchema, updateFreezeIntervalSchema } from './freezeIntervals';
import {
  createBurrZeroEventSchema,
  createGrinderSchema,
  defaultGrinder,
  suitsBurrEvent,
  updateBurrZeroEventSchema,
  updateGrinderSchema,
} from './grinders';

const id = '01a2ac89-0000-7000-8000-000000000001';
const other = '01a2ac89-0000-7000-8000-000000000002';
const at = '2026-12-01T08:00:00.000Z';

function refuses(schema: z.ZodType, values: unknown[]) {
  for (const value of values)
    expect(schema.safeParse(value).success, JSON.stringify(value)).toBe(false);
}
function takes(schema: z.ZodType, values: unknown[]) {
  for (const value of values)
    expect(schema.safeParse(value).error?.issues, JSON.stringify(value)).toBeUndefined();
}

describe('every write', () => {
  const updates = [
    updateGrinderSchema,
    updateBurrZeroEventSchema,
    updateBrewerSchema,
    updateCoffeeSchema,
    updateBagSchema,
    updateFreezeIntervalSchema,
  ];
  it('refuses an empty update, a bar, and what the server sets', () => {
    for (const schema of updates)
      refuses(schema, [
        {},
        { barId: id },
        { notes: 'x', note: 'x', name: 'x', barId: id },
        { id },
        { updatedAt: at },
        { createdAt: at },
        { archivedAt: at },
        { finishedAt: at },
        { status: 'active' },
        { weightGrams: 5 },
        { thawShare: 1 },
      ]);
  });

  it('adds no default to an update', () => {
    expect(updateGrinderSchema.parse({ name: 'A' })).toEqual({ name: 'A' });
    expect(updateBrewerSchema.parse({ name: 'A' })).toEqual({ name: 'A' });
    expect(updateCoffeeSchema.parse({ name: 'A' })).toEqual({ name: 'A' });
    expect(updateBagSchema.parse({ notes: '' })).toEqual({ notes: null });
    expect(updateFreezeIntervalSchema.parse({ note: null })).toEqual({ note: null });
    expect(updateBurrZeroEventSchema.parse({ note: 'A' })).toEqual({ note: 'A' });
  });
});

describe('a grinder', () => {
  const scale = { scaleMin: 0, scaleMax: 40, scaleStep: 1 };
  it('starts with the defaults, and tidies what was typed', () => {
    expect(
      createGrinderSchema.parse({
        id: id.toUpperCase(),
        name: ' Niche\u0000 ',
        ...scale,
        brand: ' ',
      }),
    ).toEqual({
      id,
      name: 'Niche',
      brand: null,
      model: null,
      burrNote: null,
      ...scale,
      scaleDirection: 'lower_is_finer',
      defaultSlowFed: false,
      isDefault: false,
    });
  });

  it('has a scale that makes sense, changed only as a whole', () => {
    const direction = { scaleDirection: 'higher_is_finer' };
    takes(updateGrinderSchema, [
      { ...scale, ...direction },
      // In floating point 0.3 - 0.1 falls short of 0.2.
      { ...direction, scaleMin: 0.1, scaleMax: 0.3, scaleStep: 0.2 },
    ]);
    refuses(updateGrinderSchema, [
      { scaleMin: 1 },
      scale,
      direction,
      { ...scale, ...direction, scaleMax: 0 },
      { ...scale, ...direction, scaleMin: 40 },
      { ...scale, ...direction, scaleStep: 41 },
      { ...scale, ...direction, scaleStep: 0.004 },
      { ...scale, ...direction, scaleMax: 10_000 },
    ]);
    refuses(createGrinderSchema, [
      { id, name: 'A', scaleMin: 5, scaleMax: 5, scaleStep: 1 },
      { id, name: ' ', ...scale },
      { name: 'A', ...scale },
    ]);
  });
});

describe('a Burr & Zero event', () => {
  const event = { id, grinderId: other, occurredAt: at };
  it('has only the fields of its type', () => {
    takes(createBurrZeroEventSchema, [
      { ...event, eventType: 'swap_burrs', burrLabel: 'SSP' },
      { ...event, eventType: 'adjust_zero', zeroOffsetDelta: -1.5, burrLabel: null },
      { ...event, eventType: 'adjust_zero' },
    ]);
    refuses(createBurrZeroEventSchema, [
      { ...event, eventType: 'swap_burrs', zeroOffsetDelta: 0 },
      { ...event, eventType: 'adjust_zero', burrLabel: 'SSP' },
      { ...event, eventType: 'clean' },
      { ...event, eventType: 'swap_burrs', occurredAt: undefined },
    ]);
    expect(suitsBurrEvent('swap_burrs', { zeroOffsetDelta: 0 })).toBe(false);
    expect(suitsBurrEvent('adjust_zero', { zeroOffsetDelta: 0 })).toBe(true);
    refuses(updateBurrZeroEventSchema, [{ eventType: 'swap_burrs' }, { grinderId: other }]);
  });

  it('refuses a time that is none, rather than throwing', () => {
    refuses(updateBurrZeroEventSchema, [
      { occurredAt: '' },
      { occurredAt: 'yesterday' },
      { occurredAt: '2026-02-30T08:00:00Z' },
      { occurredAt: '2026-12-01T25:00:00Z' },
      { occurredAt: 5 },
      { occurredAt: null },
    ]);
  });
});

describe('a brewer', () => {
  it('keeps its archetype', () => {
    refuses(updateBrewerSchema, [{ archetype: 'espresso' }, { name: 'A', archetype: 'custom' }]);
    refuses(createBrewerSchema, [{ id, name: 'A' }]);
    expect(
      createBrewerSchema.parse({ id, name: 'A', archetype: 'custom', defaultTargetRatio: 2.005 }),
    ).toMatchObject({ defaultTargetRatio: 2.01, isDefaultForArchetype: false });
  });
});

describe('a coffee', () => {
  it('drops empty and repeated items from its lists', () => {
    expect(
      createCoffeeSchema.parse({
        id,
        name: 'A',
        origins: [' Kenya', '', 'kenya', 'KENYA ', 'Peru', ' '],
        tastingNotes: ['Plum \ud83c'],
      }),
    ).toMatchObject({ origins: ['Kenya', 'Peru'], varietals: [], tastingNotes: ['Plum'] });
    const many = Array.from({ length: 11 }, (_, index) => `Farm ${index}`);
    refuses(updateCoffeeSchema, [{ origins: many }, { origins: ['x'.repeat(81)] }]);
    takes(updateCoffeeSchema, [{ origins: many.map(() => 'Same') }]);
  });

  it('needs a fraction for a custom caffeine class, and for no other', () => {
    takes(updateCoffeeSchema, [
      { caffeineClass: 'custom', customCaffeineFraction: 0 },
      { caffeineClass: 'decaf', customCaffeineFraction: null },
    ]);
    refuses(updateCoffeeSchema, [
      { caffeineClass: 'decaf' },
      { customCaffeineFraction: 0.02 },
      { caffeineClass: 'custom', customCaffeineFraction: null },
      { caffeineClass: 'arabica', customCaffeineFraction: 0.02 },
    ]);
    refuses(createCoffeeSchema, [
      { id, name: 'A', caffeineClass: 'custom' },
      { id, name: 'A', customCaffeineFraction: 0.02 },
    ]);
  });

  it('has a peak with a start and an end, or none', () => {
    takes(updateCoffeeSchema, [
      { peakStartDays: 0, peakEndDays: 1 },
      { peakStartDays: null, peakEndDays: null },
    ]);
    refuses(updateCoffeeSchema, [
      { peakStartDays: 5 },
      { peakStartDays: 5, peakEndDays: null },
      { peakStartDays: 5, peakEndDays: 5 },
      { peakStartDays: 5, peakEndDays: 366 },
    ]);
  });
});

describe('a bag', () => {
  const bag = { id, coffeeId: other, initialWeightGrams: 250, currency: 'EUR' };
  it('has real dates, and a price with its currency', () => {
    takes(createBagSchema, [bag, { ...bag, roastDate: '2028-02-29', remainingWeightGrams: 0 }]);
    refuses(createBagSchema, [
      { ...bag, roastDate: '2026-02-29' },
      { ...bag, roastDate: '1999-12-31' },
      { ...bag, openedDate: at },
      { ...bag, initialWeightGrams: 0 },
      { ...bag, currency: 'eur' },
      { ...bag, status: 'active' },
    ]);
    refuses(updateBagSchema, [
      { priceCents: 100 },
      { currency: 'USD' },
      { coffeeId: other },
      { remainingWeightGrams: -1 },
      { remainingWeightGrams: null },
    ]);
    expect(updateBagSchema.parse({ remainingWeightGrams: 12.35 })).toEqual({
      remainingWeightGrams: 12.4,
    });
  });
});

describe('a frozen portion', () => {
  it('is made by freezing, or by thawing some of another', () => {
    const freeze = { id, bagId: other, frozenAt: '2026-12-01T08:00:00Z' };
    const part = { id, splitFrom: other, thawedAt: at, weightGrams: 10 };
    expect(createFreezeIntervalSchema.parse(freeze)).toEqual({
      ...freeze,
      frozenAt: at,
      note: null,
    });
    takes(createFreezeIntervalSchema, [part, { ...freeze, weightGrams: 0.1, note: 'Jar' }]);
    refuses(createFreezeIntervalSchema, [
      { ...freeze, weightGrams: 0 },
      { ...freeze, thawedAt: at },
      { ...freeze, frozenAt: '1999-12-31T23:59:59.999Z' },
      { ...freeze, frozenAt: '2026-12-01T08:00:00+01:00' },
      { ...freeze, splitFrom: other },
      { ...part, weightGrams: undefined },
      { ...part, note: 'Jar' },
    ]);
  });

  it('is thawed no earlier than it was frozen, with both dates', () => {
    takes(updateFreezeIntervalSchema, [
      { frozenAt: at, thawedAt: at },
      { frozenAt: at, thawedAt: null },
    ]);
    refuses(updateFreezeIntervalSchema, [
      { frozenAt: at },
      { thawedAt: at },
      { frozenAt: at, thawedAt: '2026-12-01T07:59:59.999Z' },
      { frozenAt: null, thawedAt: null },
      { bagId: other },
    ]);
  });
});

describe('the default', () => {
  const row = (name: string, isDefault = false, archivedAt: string | null = null) => ({
    id: name,
    isDefault,
    archivedAt,
    createdAt: `2026-01-0${name}T00:00:00.000Z`,
  });
  it('is the marked grinder, else the oldest, and never an archived one', () => {
    expect(defaultGrinder([row('2'), row('1'), row('3', true)])?.id).toBe('3');
    expect(defaultGrinder([row('2'), row('1'), row('3', true, at)])?.id).toBe('1');
    expect(defaultGrinder([row('2'), row('1', false, at)])?.id).toBe('2');
    expect(defaultGrinder([row('1', true, at)])).toBeNull();
    expect(defaultGrinder([])).toBeNull();
  });
  it('is picked among the brewers of one archetype', () => {
    const brewers = [
      { ...row('1'), archetype: 'espresso' as const, isDefaultForArchetype: true },
      { ...row('2'), archetype: 'pour_over' as const, isDefaultForArchetype: false },
      { ...row('3'), archetype: 'pour_over' as const, isDefaultForArchetype: true },
    ];
    expect(defaultBrewer(brewers, 'pour_over')?.id).toBe('3');
    expect(defaultBrewer(brewers, 'stovetop')).toBeNull();
  });
});
