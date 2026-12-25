import type { Archetype, DrinkStyle, TemperatureMode } from '@dial/shared';
import type { GrindPrediction } from '@dial/shared/engine/predictor';
import { describe, expect, it } from 'vitest';
import {
  BAG,
  COMANDANTE,
  DRAFT,
  draft,
  filled,
  id,
  MACHINE,
  NICHE,
  OTHER_BAG,
  PORTION,
  V60,
} from '@/test/brewDraft';
import {
  type BrewFormValues,
  brewDraftSchema,
  correctBag,
  correctBrewer,
  correctGrinder,
  fieldsOf,
  groundInto,
  hasTyped,
  isSteepInHours,
  offeredStyle,
  ratioOf,
  refilled,
  strengthOf,
  timeInto,
  typeInto,
  valuesOf,
  withGrinder,
  withTemperatureMode,
} from './brewForm';

const pourOver = (values: Partial<BrewFormValues> = {}) =>
  draft(
    { drinkStyle: 'filter_black', yieldGrams: null, waterWeightGrams: 240, ...values },
    { archetype: 'pour_over' },
  );
const predict =
  (recommendedGrind: number, basisLabel = 'Based on a test') =>
  () =>
    ({ recommendedGrind, basisLabel }) as GrindPrediction;

it('survives being stored, with what is not finished in it', () => {
  const unfinished = typeInto(draft(), {
    pressureNote: '',
    extractionParams: [{ name: '', value: '45 s' }],
  });
  expect(brewDraftSchema.parse(JSON.parse(JSON.stringify(unfinished)))).toEqual(unfinished);
});

describe('the timer', () => {
  it('fills in what it settles, and takes back only that', () => {
    const typed = typeInto(draft(), { doseGrams: 18.5 });
    const timed = timeInto(typed, { brewTimeSeconds: 28.4, preInfusionSeconds: 6 });
    expect(valuesOf(timed)).toMatchObject({ brewTimeSeconds: 28.4, preInfusionSeconds: 6 });
    const reset = timeInto(timed, { brewTimeSeconds: null, preInfusionSeconds: null });
    expect(reset.typed).toEqual({ doseGrams: 18.5 });
    expect(
      hasTyped(timeInto(timeInto(draft(), { brewTimeSeconds: 3 }), { brewTimeSeconds: null })),
    ).toBe(false);
  });

  it('replaces a time set by hand at a pause, and leaves it at a split', () => {
    const byHand = { ...typeInto(draft(), { brewTimeSeconds: 30 }), timedByHand: 7 };
    expect(timeInto(byHand, { preInfusionSeconds: 5 }).timedByHand).toBe(7);
    expect(timeInto(byHand, { brewTimeSeconds: 31 }).timedByHand).toBeNull();
  });
});

describe('Hot and Iced', () => {
  it('moves a third of a pour-over to ice, and back', () => {
    const iced = withTemperatureMode(pourOver(), 'iced');
    expect(valuesOf(iced)).toMatchObject({ waterWeightGrams: 160, iceWeightGrams: 80 });
    const more = typeInto(iced, { iceWeightGrams: 90 });
    expect(valuesOf(withTemperatureMode(more, 'hot'))).toMatchObject({
      waterWeightGrams: 250,
      iceWeightGrams: null,
    });
  });

  it('moves none for an immersion, and saves none with a hot brew', () => {
    const immersion = { ...pourOver(), archetype: 'immersion' as const };
    expect(valuesOf(withTemperatureMode(immersion, 'iced')).waterWeightGrams).toBe(240);
    expect(valuesOf(pourOver({ iceWeightGrams: 80 })).iceWeightGrams).toBeNull();
  });

  it('gives a drink back that the other one does not have', () => {
    const iced = withTemperatureMode(typeInto(draft(), { drinkStyle: 'flat_white' }), 'iced');
    expect(valuesOf(iced).drinkStyle).toBe('latte');
    expect(valuesOf(withTemperatureMode(iced, 'hot')).drinkStyle).toBe('flat_white');
  });

  it.each<[DrinkStyle, Archetype, TemperatureMode, DrinkStyle]>([
    ['flat_white', 'espresso', 'iced', 'latte'],
    ['americano', 'espresso', 'iced', 'americano'],
    ['cold_brew', 'immersion', 'hot', 'filter_black'],
    ['custom', 'espresso', 'iced', 'custom'],
    ['americano', 'pour_over', 'hot', 'filter_black'],
    ['cortado', 'pour_over', 'hot', 'latte'],
  ])('makes %s of %s, %s, a %s', (style, archetype, mode, offered) => {
    expect(offeredStyle(style, archetype, mode)).toBe(offered);
  });
});

describe('another grinder', () => {
  it('has its own grind and feeding', () => {
    const typed = typeInto(draft({ slowFed: true }), { grindSetting: 4.1, doseGrams: 19 });
    const moved = withGrinder(
      typed,
      { id: COMANDANTE, defaultSlowFed: false },
      draft(),
      predict(22),
    );
    expect(valuesOf(moved)).toMatchObject({
      grinderId: COMANDANTE,
      grindSetting: 22,
      slowFed: false,
      doseGrams: 19,
    });
    expect(moved.basis).toBe('Based on a test');
  });

  it('gives the last grind back with the first one, and none without a grinder', () => {
    const none = withGrinder(draft(), null, draft(), () => null);
    expect(valuesOf(none)).toMatchObject({ grinderId: null, grindSetting: null });
    const again = withGrinder(
      none,
      { id: NICHE, defaultSlowFed: false },
      draft({}, { recommended: 'grindSetting' }),
      predict(9),
    );
    expect(valuesOf(again)).toMatchObject({ grinderId: NICHE, grindSetting: 4.3 });
    expect(again.recommended).toBe('grindSetting');
    expect(again.basis).toBeNull();
  });
});

describe('how it is ground', () => {
  const frozen = { groundFrozen: true, freezeIntervalId: PORTION };
  it('predicts again only a grind that was predicted', () => {
    const predicted = draft({ grindSetting: 4.4 }, { basis: 'Based on 3 brews' });
    expect(valuesOf(groundInto(predicted, frozen, predict(3.9)))).toMatchObject({
      ...frozen,
      grindSetting: 3.9,
    });
    // One that was read off a real brew stays, and so does one that was set.
    expect(valuesOf(groundInto(draft(), frozen, predict(3.9))).grindSetting).toBe(4.3);
    const set = typeInto(predicted, { grindSetting: 5 });
    expect(valuesOf(groundInto(set, frozen, predict(3.9))).grindSetting).toBe(5);
  });
});

describe('another bag or brewer', () => {
  const next = draft({ bagId: OTHER_BAG, grindSetting: 5.2, doseGrams: 17 });
  it('is filled in anew, with what was set', () => {
    const typed = timeInto(typeInto(draft(), { yieldGrams: 40, grindSetting: 4 }), {
      brewTimeSeconds: 27,
    });
    const moved = refilled(typed, { ...next, id: id(9) }, predict(1));
    expect(moved.id).toBe(DRAFT);
    expect(valuesOf(moved)).toMatchObject({
      bagId: OTHER_BAG,
      doseGrams: 17,
      yieldGrams: 40,
      grindSetting: 4,
      brewTimeSeconds: 27,
    });
  });

  it('leaves the portion behind with its bag, and keeps it for another brewer', () => {
    const typed = typeInto(draft(), { groundFrozen: true, freezeIntervalId: PORTION });
    expect(valuesOf(refilled(typed, next, predict(1)))).toMatchObject({
      groundFrozen: false,
      freezeIntervalId: null,
    });
    const other = draft({ brewerId: V60 });
    expect(valuesOf(refilled(typed, other, predict(1))).freezeIntervalId).toBe(PORTION);
  });

  it('leaves a grind behind with its grinder, and predicts for one that was picked', () => {
    const typed = typeInto(draft(), { grindSetting: 4 });
    const other = draft({ grinderId: COMANDANTE, grindSetting: 21 });
    expect(valuesOf(refilled(typed, other, predict(1))).grindSetting).toBe(21);
    const picked = typeInto(draft(), { grinderId: COMANDANTE });
    expect(valuesOf(refilled(picked, next, predict(23)))).toMatchObject({
      grinderId: COMANDANTE,
      grindSetting: 23,
    });
  });

  it('feeds the grinder that was picked as it is fed', () => {
    const picked = withGrinder(
      draft(),
      { id: COMANDANTE, defaultSlowFed: true },
      null,
      predict(22),
    );
    let asked: BrewFormValues | undefined;
    const moved = refilled(picked, next, (values) => {
      asked = values;
      return predict(23)();
    });
    expect(valuesOf(moved)).toMatchObject({ grinderId: COMANDANTE, slowFed: true });
    expect(asked?.slowFed).toBe(true);
  });

  it('moves the water of the new recipe for the Hot or Iced that was picked', () => {
    const iced = pourOver({
      brewerId: V60,
      temperatureMode: 'iced',
      waterWeightGrams: 160,
      iceWeightGrams: 80,
    });
    const hot = withTemperatureMode(draft({ temperatureMode: 'iced' }), 'hot');
    expect(valuesOf(refilled(hot, iced, predict(1)))).toMatchObject({
      temperatureMode: 'hot',
      waterWeightGrams: 240,
      iceWeightGrams: null,
    });
    // Water that was only moved is the recipe's, and not taken along.
    const moved = withTemperatureMode(pourOver(), 'iced');
    const larger = pourOver({ bagId: OTHER_BAG, waterWeightGrams: 300 });
    expect(valuesOf(refilled(moved, larger, predict(1)))).toMatchObject({
      waterWeightGrams: 200,
      iceWeightGrams: 100,
    });
  });

  it('hides a field the archetype has not, and has it back with the first brewer', () => {
    const typed = typeInto(draft(), { yieldGrams: 40 });
    const filter = refilled(typed, pourOver({ brewerId: V60 }), predict(1));
    expect(valuesOf(filter).yieldGrams).toBeNull();
    expect(valuesOf(refilled(filter, draft(), predict(1))).yieldGrams).toBe(40);
  });
});

describe('a saved brew', () => {
  const saved = (values: Partial<BrewFormValues> = {}) =>
    draft({ groundFrozen: true, freezeIntervalId: PORTION, ...values }, { brew: { edit: DRAFT } });

  it('changes only its brewer, and a drink that one does not make', () => {
    const moved = correctBrewer(saved({ drinkStyle: 'cappuccino' }), {
      id: V60,
      archetype: 'pour_over',
    });
    expect(moved.typed).toEqual({ brewerId: V60 });
    expect(valuesOf(moved).drinkStyle).toBe('latte');
    const back = correctBrewer(moved, { id: MACHINE, archetype: 'espresso' });
    expect(back).toEqual(saved({ drinkStyle: 'cappuccino' }));
  });

  it('is as it was once the first bag and grinder are picked again', () => {
    const moved = correctBag(saved(), OTHER_BAG);
    expect(valuesOf(moved)).toMatchObject({ groundFrozen: false, freezeIntervalId: null });
    expect(correctBag(moved, BAG)).toEqual(saved());
    const none = correctGrinder(saved(), null);
    expect(valuesOf(none).grindSetting).toBeNull();
    expect(correctGrinder(none, NICHE)).toEqual(saved());
    expect(valuesOf(correctGrinder(none, COMANDANTE)).grindSetting).toBe(4.3);
  });

  it('keeps a drink that is not offered while nothing about it changes', () => {
    const odd = typeInto(saved({ drinkStyle: 'cold_brew' }), { doseGrams: 19 });
    expect(valuesOf(odd).drinkStyle).toBe('cold_brew');
  });
});

it('shows ice only for an iced brew, and no grind without a grinder', () => {
  expect(fieldsOf('pour_over', valuesOf(pourOver())).essential).not.toContain('iceWeightGrams');
  const iced = valuesOf(withTemperatureMode(pourOver(), 'iced'));
  expect(fieldsOf('pour_over', iced).essential).toContain('iceWeightGrams');
  expect(fieldsOf('espresso', { ...filled, grinderId: null }).essential).toEqual([
    'doseGrams',
    'yieldGrams',
    'brewTimeSeconds',
  ]);
});

it('works out the ratio with the ice, and the strength of a diluted immersion', () => {
  expect(ratioOf('espresso', filled)).toBe(2);
  expect(ratioOf('espresso', { ...filled, yieldGrams: null })).toBeNull();
  const poured = { ...filled, doseGrams: 15, waterWeightGrams: 160, iceWeightGrams: 80 };
  expect(ratioOf('pour_over', { ...poured, temperatureMode: 'iced' })).toBe(16);
  // Left over from Iced, and not in the cup.
  expect(ratioOf('immersion', { ...poured, iceWeightGrams: 80 })).toBeCloseTo(160 / 15, 5);
  expect(strengthOf('immersion', { ...poured, dilutionWaterGrams: 140 })).toBe(20);
  expect(strengthOf('pour_over', { ...poured, dilutionWaterGrams: 140 })).toBeNull();
});

it('steeps in hours from two, or for a cold brew', () => {
  const steep = (steepTimeSeconds: number | null, drinkStyle: DrinkStyle = 'filter_black') =>
    isSteepInHours({ ...filled, steepTimeSeconds, drinkStyle });
  expect([steep(null), steep(7199), steep(7200), steep(null, 'cold_brew')]).toEqual([
    false,
    false,
    true,
    true,
  ]);
});
