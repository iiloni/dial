import type { Archetype } from '@dial/shared';

export type CommonBrewer = {
  name: string;
  archetype: Archetype;
  basketGrams?: number;
  waterTempC?: number;
  ratio?: number;
  /** The share of the caffeine it gets out, where that is not its archetype's. */
  extraction?: number;
};

/** What New brewer offers to start from (docs/spec.md, "Gear"), in the order it shows them. */
export const COMMON_BREWERS: readonly CommonBrewer[] = [
  { name: 'Espresso machine', archetype: 'espresso', basketGrams: 18, waterTempC: 93, ratio: 2 },
  { name: 'V60', archetype: 'pour_over', waterTempC: 94, ratio: 16 },
  { name: 'Kalita Wave', archetype: 'pour_over', waterTempC: 94, ratio: 16 },
  { name: 'Chemex', archetype: 'pour_over', waterTempC: 94, ratio: 16 },
  { name: 'Origami', archetype: 'pour_over', waterTempC: 93, ratio: 16 },
  { name: 'AeroPress', archetype: 'immersion', waterTempC: 88, ratio: 14, extraction: 0.8 },
  { name: 'French Press', archetype: 'immersion', waterTempC: 94, ratio: 15 },
  { name: 'Hario Switch', archetype: 'immersion', waterTempC: 93, ratio: 15 },
  { name: 'Clever Dripper', archetype: 'immersion', waterTempC: 94, ratio: 16 },
  { name: 'Cold brew', archetype: 'immersion', waterTempC: 20, ratio: 8 },
  { name: 'Moka pot', archetype: 'stovetop', ratio: 10 },
  { name: 'Phin', archetype: 'stovetop', waterTempC: 94, ratio: 8 },
];
