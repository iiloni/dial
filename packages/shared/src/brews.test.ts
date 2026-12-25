import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { createBrewSchema, updateBrewSchema } from './brews';
import {
  createCaffeineEntrySchema,
  suitsEntry,
  updateCaffeineEntrySchema,
} from './caffeineEntries';

const id = '01a2ac89-0000-7000-8000-000000000001';
const at = '2026-12-01T08:00:00.000Z';
const brew = { id, brewedAt: at, bagId: id, brewerId: id, doseGrams: 18 };
const drink = { id, source: 'preset', consumedAt: at, label: 'Matcha', caffeineMg: 70 };
const recommendation = {
  version: 1,
  action: 'grind_finer',
  field: 'grindSetting',
  from: 4,
  value: 3.7,
  steps: 3,
  nextStep: 2,
  dialedIn: false,
};

function refuses(schema: z.ZodType, values: unknown[]) {
  for (const value of values)
    expect(schema.safeParse(value).success, JSON.stringify(value)).toBe(false);
}
const issues = (schema: z.ZodType, value: unknown) => schema.safeParse(value).error?.issues;

describe('a brew that is logged', () => {
  it('needs its bag, brewer, dose and time, and has defaults for the rest', () => {
    expect(createBrewSchema.parse(brew)).toEqual({
      ...brew,
      grinderId: null,
      previousBrewId: null,
      groundFrozen: false,
      freezeIntervalId: null,
      temperatureMode: 'hot',
      drinkStyleCustom: null,
      grindSetting: null,
      slowFed: false,
      waterTempC: null,
      yieldGrams: null,
      waterWeightGrams: null,
      iceWeightGrams: null,
      dilutionWaterGrams: null,
      preInfusionSeconds: null,
      brewTimeSeconds: null,
      steepTimeSeconds: null,
      pressureNote: null,
      extractionParams: null,
      tasteBucket: null,
      rating: null,
      notes: null,
      guidedStep: null,
      guidedRecommendation: null,
      guidedAccepted: null,
      servings: 1,
    });
    for (const field of Object.keys(brew))
      refuses(createBrewSchema, [{ ...brew, [field]: undefined }]);
  });

  it('takes nothing that the server sets', () => {
    for (const field of [
      'barId',
      'loggedBy',
      'coffeeId',
      'archetype',
      'deductedGrams',
      'snapshotCoffeeName',
      'snapshotCostCents',
      'deletedAt',
      'deleted',
      'createdAt',
    ])
      refuses(createBrewSchema, [{ ...brew, [field]: null }]);
  });

  it('is kept within its limits, rounded first', () => {
    const values = {
      doseGrams: 18.04,
      grindSetting: 4.345,
      brewTimeSeconds: 28.06,
      servings: 0.333,
    };
    expect(createBrewSchema.parse({ ...brew, ...values })).toMatchObject({
      doseGrams: 18,
      grindSetting: 4.35,
      brewTimeSeconds: 28.1,
      servings: 0.33,
    });
    refuses(
      createBrewSchema,
      [
        { doseGrams: 0.04 },
        { doseGrams: 1000.1 },
        { grindSetting: 10_000 },
        { waterTempC: 100.1 },
        { yieldGrams: -1 },
        { waterWeightGrams: 10_001 },
        { preInfusionSeconds: 601 },
        { brewTimeSeconds: 259_201 },
        { steepTimeSeconds: 259_201 },
        { rating: 0 },
        { rating: 4.5 },
        { guidedStep: 5 },
        { servings: 21 },
        { servings: -1 },
        { brewedAt: '1999-12-31T00:00:00.000Z' },
      ].map((values) => ({ ...brew, ...values })),
    );
  });
});

describe('the fields of a brew that are one field', () => {
  it('name a portion only for a brew that was ground frozen', () => {
    const frozen = { groundFrozen: true, freezeIntervalId: id };
    expect(issues(createBrewSchema, { ...brew, ...frozen })).toBeUndefined();
    expect(issues(updateBrewSchema, frozen)).toBeUndefined();
    expect(
      issues(updateBrewSchema, { groundFrozen: true, freezeIntervalId: null }),
    ).toBeUndefined();
    refuses(createBrewSchema, [{ ...brew, freezeIntervalId: id }]);
    refuses(updateBrewSchema, [
      { freezeIntervalId: id },
      { groundFrozen: true },
      { groundFrozen: false, freezeIntervalId: id },
    ]);
  });

  it('name a drink style only when it is the user’s own', () => {
    const own = { drinkStyle: 'custom', drinkStyleCustom: ' Bon bon ' };
    expect(createBrewSchema.parse({ ...brew, ...own }).drinkStyleCustom).toBe('Bon bon');
    expect(updateBrewSchema.parse({ drinkStyle: 'latte', drinkStyleCustom: '' })).toEqual({
      drinkStyle: 'latte',
      drinkStyleCustom: null,
    });
    refuses(createBrewSchema, [
      { ...brew, drinkStyleCustom: 'Bon bon' },
      { ...brew, ...own, drinkStyle: 'latte' },
    ]);
    refuses(updateBrewSchema, [{ drinkStyle: 'latte' }, { ...own, drinkStyle: 'latte' }]);
  });
});

describe('an edit of a brew', () => {
  it('adds no defaults, and refuses what never changes', () => {
    expect(updateBrewSchema.parse({ rating: 4 })).toEqual({ rating: 4 });
    refuses(updateBrewSchema, [
      {},
      { id },
      { previousBrewId: id },
      { servings: 1 },
      { deletedAt: at },
      { bagId: null },
      { brewerId: null },
      { deductedGrams: 0 },
      { snapshotCostCents: 1 },
    ]);
  });

  it('stores only a recommendation it knows', () => {
    const stored = { guidedRecommendation: recommendation };
    expect(updateBrewSchema.parse(stored)).toEqual(stored);
    refuses(updateBrewSchema, [{ guidedRecommendation: { ...recommendation, text: 'Finer' } }]);
  });
});

it('named values keep their order, without empty ones', () => {
  const read = (extractionParams: unknown) =>
    updateBrewSchema.parse({ extractionParams }).extractionParams;
  const params = read([
    { name: ' Swirl ', value: ' yes ' },
    { name: '2', value: '45 s\u0000' },
    { name: 'Empty', value: ' ' },
    { name: '', value: 'x' },
    { name: '1', value: '30 s' },
  ]);
  expect(params).toEqual([
    { name: 'Swirl', value: 'yes' },
    { name: '2', value: '45 s' },
    { name: '1', value: '30 s' },
  ]);
  expect(read([])).toBeNull();
  expect(read(null)).toBeNull();
  const many = (count: number) => Array.from({ length: count }, () => ({ name: 'n', value: 'x' }));
  expect(read(many(20))).toHaveLength(20);
  refuses(updateBrewSchema, [
    { extractionParams: many(21) },
    { extractionParams: [{ name: 'n'.repeat(41), value: 'x' }] },
    { extractionParams: [{ name: 'n', value: 'x'.repeat(201) }] },
    { extractionParams: [{ name: 'n', value: 1 }] },
    { extractionParams: { n: 'x' } },
  ]);
});

describe('a caffeine entry', () => {
  it('is made only for a drink from outside', () => {
    expect(createCaffeineEntrySchema.parse(drink)).toEqual({ ...drink, servings: 1 });
    refuses(
      createCaffeineEntrySchema,
      [
        { source: 'brew' },
        { brewLogId: id },
        { userId: 'someone' },
        { label: ' ' },
        { label: 'x'.repeat(61) },
        { caffeineMg: 2001 },
        { caffeineMg: 1.5 },
        { servings: 20.01 },
      ].map((values) => ({ ...drink, ...values })),
    );
  });

  it('of a brew changes only in its servings', () => {
    refuses(updateCaffeineEntrySchema, [{}, { source: 'custom' }, { userId: 'someone' }]);
    const all = [{ consumedAt: at }, { label: 'Tea' }, { caffeineMg: 5 }, { deleted: true }];
    for (const changes of all) {
      expect(suitsEntry({ source: 'custom' }, changes)).toBe(true);
      expect(suitsEntry({ source: 'brew' }, changes)).toBe(false);
      expect(suitsEntry({ source: 'brew' }, { ...changes, servings: 1 })).toBe(false);
    }
    expect(suitsEntry({ source: 'brew' }, { servings: 0 })).toBe(true);
  });
});
