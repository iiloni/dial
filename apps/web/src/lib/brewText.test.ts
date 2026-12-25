import type { BrewLog } from '@dial/shared';
import type { NextBrew } from '@dial/shared/engine/nextBrew';
import { describe, expect, it } from 'vitest';
import type { BrewerRow } from './barView';
import { brewVerb, durationText, nextText, recipeText } from './brewText';

const shot = (values: Partial<BrewLog> = {}) =>
  ({
    archetype: 'espresso',
    doseGrams: 18,
    yieldGrams: 36,
    waterWeightGrams: null,
    iceWeightGrams: null,
    grindSetting: 4.3,
    brewTimeSeconds: 29,
    steepTimeSeconds: null,
    ...values,
  }) as BrewLog;

it.each([
  [29.4, '29 s'],
  [59.6, '1:00'],
  [190, '3:10'],
  [7199, '119:59'],
  [57_600, '16 h'],
])('says %d seconds as %s', (seconds, said) => {
  expect(durationText(seconds)).toBe(said);
});

describe('a recipe', () => {
  const pour = { archetype: 'pour_over', yieldGrams: null, waterWeightGrams: 240 } as const;
  it.each([
    ['18 g → 36 g · 4.3 · 29 s', shot()],
    ['18 g · 4.3', shot({ yieldGrams: null, brewTimeSeconds: null })],
    ['18 g → 240 g · 4.3 · 3:10', shot({ ...pour, brewTimeSeconds: 190 })],
    [
      '18 g → 160 g + 80 g ice · 4.3 · 29 s',
      shot({ ...pour, waterWeightGrams: 160, iceWeightGrams: 80 }),
    ],
    ['18 g → 80 g ice · 4.3 · 29 s', shot({ ...pour, waterWeightGrams: null, iceWeightGrams: 80 })],
    [
      '18 g → 240 g · 16 h',
      shot({ ...pour, archetype: 'immersion', grindSetting: null, steepTimeSeconds: 57_600 }),
    ],
  ])('is %s', (said, brew) => {
    expect(recipeText(brew)).toBe(said);
  });
});

it('calls it pulling on an espresso machine alone', () => {
  expect([brewVerb('espresso'), brewVerb('immersion')]).toEqual(['Pull', 'Brew']);
});

describe('what to know before the next', () => {
  const row = (
    values: Partial<NextBrew['values']>,
    next: Partial<Omit<NextBrew, 'values'>> = {},
    last: BrewLog | null = shot(),
  ) =>
    nextText({
      last,
      next: {
        prediction: null,
        burrsSwapped: false,
        recommended: null,
        ...next,
        values: { grindSetting: 4.3, doseGrams: 18, yieldGrams: 36, ...values },
      },
    } as BrewerRow);

  it('is nothing when it is the same again', () => {
    expect(row({})).toBeNull();
  });

  it('is the change that was accepted, or a grind that reads differently', () => {
    expect(row({ grindSetting: 4.1 }, { recommended: 'grindSetting' })).toBe('Next: 4.1');
    expect(row({ grindSetting: 4.8 })).toBe('Next: 4.8');
    expect(row({ yieldGrams: 40 }, { recommended: 'yieldGrams' })).toBe('Next: 40 g in the cup');
    expect(row({ doseGrams: 17.5 }, { recommended: 'doseGrams' })).toBe('Next: 17.5 g of coffee');
    expect(row({}, { burrsSwapped: true })).toBe('Burrs swapped since');
  });

  it('is all of what is different, not only the first', () => {
    const more = { yieldGrams: 40 };
    expect(row({ grindSetting: 4.8, ...more }, { recommended: 'yieldGrams' })).toBe(
      'Next: 4.8 · 40 g in the cup',
    );
    expect(row(more, { burrsSwapped: true, recommended: 'yieldGrams' })).toBe(
      'Burrs swapped since · Next: 40 g in the cup',
    );
    expect(row({ grindSetting: null })).toBe('Set the grind anew');
    const prediction = { recommendedGrind: 7, basisLabel: 'Same coffee · 1 brew' };
    expect(row({ grindSetting: 7 }, { prediction: prediction as NextBrew['prediction'] })).toBe(
      'Start at 7 · Same coffee · 1 brew',
    );
  });

  it('is where to start a new pair', () => {
    const prediction = { recommendedGrind: 4.3, basisLabel: 'Same coffee · 5 brews' };
    expect(row({}, { prediction: prediction as NextBrew['prediction'] }, null)).toBe(
      'Start at 4.3 · Same coffee · 5 brews',
    );
    expect(row({}, {}, null)).toBe('No history yet');
  });
});
