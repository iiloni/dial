import type { BrewDraft, BrewFormValues } from '@/lib/brewForm';

/** An unsaved espresso, for tests of what happens to one. */

export const id = (last: number) => `0199f2aa-0000-7000-8000-00000000000${last}`;
export const [DRAFT, BAG, MACHINE, NICHE, PORTION, LAST, OTHER_BAG, V60, COMANDANTE] = [
  1, 2, 3, 4, 5, 6, 7, 8, 9,
].map(id) as [string, string, string, string, string, string, string, string, string];

export const filled: BrewFormValues = {
  bagId: BAG,
  brewerId: MACHINE,
  grinderId: NICHE,
  previousBrewId: LAST,
  groundFrozen: false,
  freezeIntervalId: null,
  temperatureMode: 'hot',
  drinkStyle: 'straight_espresso',
  drinkStyleCustom: null,
  doseGrams: 18,
  grindSetting: 4.3,
  slowFed: false,
  waterTempC: 93,
  yieldGrams: 36,
  waterWeightGrams: null,
  iceWeightGrams: null,
  dilutionWaterGrams: null,
  preInfusionSeconds: null,
  brewTimeSeconds: null,
  steepTimeSeconds: null,
  pressureNote: null,
  extractionParams: null,
  rating: null,
  notes: null,
  guidedStep: 1,
  servings: 1,
  brewedAt: null,
};
export const draft = (
  values: Partial<BrewFormValues> = {},
  rest: Partial<BrewDraft> = {},
): BrewDraft => ({
  id: DRAFT,
  brew: { bag: BAG, brewer: MACHINE },
  archetype: 'espresso',
  filled: { ...filled, ...values },
  typed: {},
  basis: null,
  burrsSwapped: false,
  recommended: null,
  last: { brewTimeSeconds: 29, preInfusionSeconds: null },
  timedByHand: null,
  ...rest,
});
