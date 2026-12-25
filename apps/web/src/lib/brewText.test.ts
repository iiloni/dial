import type { BrewLog } from '@dial/shared';
import { describe, expect, it } from 'vitest';
import { durationText, recipeText } from './brewText';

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
