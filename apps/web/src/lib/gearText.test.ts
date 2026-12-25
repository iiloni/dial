import { expect, it } from 'vitest';
import {
  extractionText,
  madeByText,
  offsetText,
  ratioText,
  recipeText,
  scaleText,
  settingText,
} from './gearText';

it('writes a setting with the decimals of its step, and never with noise', () => {
  expect(settingText(4, { scaleStep: 0.1 })).toBe('4.0');
  expect(settingText(0.1 + 0.2, { scaleStep: 0.1 })).toBe('0.3');
  expect(settingText(4.300000001, { scaleStep: 0.1 })).toBe('4.3');
  // Logged on another step.
  expect(settingText(4.25, { scaleStep: 1 })).toBe('4.25');
  expect(settingText(1200)).toBe('1200');
});

it('writes scales, offsets, ratios and recipes', () => {
  expect(scaleText({ scaleMin: 0, scaleMax: 10, scaleStep: 0.1 })).toBe('0 to 10 by 0.1');
  expect([1.5, -0.4, 0].map(offsetText)).toEqual(['+1.5', '−0.4', '0']);
  expect(ratioText(16)).toBe('1:16');
  const none = { defaultBasketGrams: null, defaultTargetRatio: null, defaultWaterTempC: null };
  const celsius = (value: number) => `${value} °C`;
  expect(recipeText(none, celsius)).toBe('');
  expect(recipeText({ ...none, defaultBasketGrams: 18, defaultTargetRatio: 2 }, celsius)).toBe(
    '18 g · 1:2',
  );
});

it('says whose share of the caffeine it is', () => {
  expect(extractionText({ archetype: 'immersion', extractionFactorOverride: null })).toBe(
    '90%, as usual',
  );
  expect(extractionText({ archetype: 'immersion', extractionFactorOverride: 0.8 })).toBe('80%');
});

it('leaves out of the maker what the name says already', () => {
  expect(madeByText({ name: 'Niche Zero', brand: 'Niche', model: 'Zero' })).toBe('');
  expect(madeByText({ name: 'Comandante', brand: 'Comandante', model: 'C40' })).toBe('C40');
});
