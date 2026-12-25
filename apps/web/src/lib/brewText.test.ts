import type { BrewLog } from '@dial/shared';
import { expect, it } from 'vitest';
import { recipeText, secondsText } from './brewText';

const brew = (changes: Partial<BrewLog>) =>
  ({
    archetype: 'espresso',
    doseGrams: 18,
    yieldGrams: null,
    waterWeightGrams: null,
    iceWeightGrams: null,
    brewTimeSeconds: null,
    steepTimeSeconds: null,
    ...changes,
  }) as BrewLog;

it('writes a time as it is timed', () => {
  expect([28, 59.5, 60, 165, 7199, 57_600].map(secondsText)).toEqual([
    '28 s',
    '59.5 s',
    '1:00',
    '2:45',
    '119:59',
    '16 h',
  ]);
});

it('writes a shot by its yield and the rest by their water', () => {
  expect(recipeText(brew({}))).toBe('18 g');
  expect(recipeText(brew({ yieldGrams: 36, brewTimeSeconds: 28 }))).toBe('18 g → 36 g · 28 s');
  const iced = { archetype: 'pour_over', waterWeightGrams: 180, iceWeightGrams: 120 } as const;
  expect(recipeText(brew({ ...iced, yieldGrams: 262, brewTimeSeconds: 155 }))).toBe(
    '18 g · 180 g water · 120 g ice · 2:35',
  );
  const steeped = { archetype: 'immersion', waterWeightGrams: 220 } as const;
  expect(recipeText(brew({ ...steeped, steepTimeSeconds: 120, brewTimeSeconds: 150 }))).toBe(
    '18 g · 220 g water · 2:00',
  );
});
