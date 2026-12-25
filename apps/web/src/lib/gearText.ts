import type { Archetype, Brewer, BurrEventType, Grinder } from '@dial/shared';
import { usualExtraction } from '@dial/shared/engine/caffeine';
import type { GrinderScale } from '@dial/shared/engine/scale';

/** The words and numbers of the gear, the same wherever a grinder, a brewer or a setting shows. */

export const ARCHETYPE_NAMES: Record<Archetype, string> = {
  espresso: 'Espresso',
  pour_over: 'Pour-over',
  immersion: 'Immersion / Hybrid',
  stovetop: 'Stovetop / Moka',
  custom: 'Custom',
};

export const BURR_EVENT_NAMES: Record<BurrEventType, string> = {
  swap_burrs: 'Swapped burrs',
  adjust_zero: 'Adjusted zero point',
};

const decimalsOf = (value: number) => String(value).split('.')[1]?.length ?? 0;

const numberText = (value: number, least = 0) =>
  value.toLocaleString(undefined, {
    minimumFractionDigits: least,
    maximumFractionDigits: 2,
    useGrouping: false,
  });

/** A grind setting, with the decimals of its grinder's step as a `Stepper` has them: "4.0". */
export const settingText = (value: number, scale?: Pick<GrinderScale, 'scaleStep'>) =>
  numberText(value, scale ? decimalsOf(scale.scaleStep) : 0);

/** How far a zero point moved, always with its sign: "+1.5", "−0.4". */
export const offsetText = (delta: number) =>
  `${delta > 0 ? '+' : delta < 0 ? '−' : ''}${numberText(Math.abs(delta))}`;

/** "0 to 40 by 0.5". */
export const scaleText = ({
  scaleMin,
  scaleMax,
  scaleStep,
}: Omit<GrinderScale, 'scaleDirection'>) =>
  `${numberText(scaleMin)} to ${numberText(scaleMax)} by ${numberText(scaleStep)}`;

/** Coffee to water, or to what is in the cup: "1:16". */
export const ratioText = (ratio: number) => `1:${numberText(ratio)}`;

const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 0 });

/** The share of the caffeine that gets into the cup, and whether the brewer has its own. */
export function extractionText({
  archetype,
  extractionFactorOverride: own,
}: Pick<Brewer, 'archetype' | 'extractionFactorOverride'>) {
  return own === null
    ? `${percent.format(usualExtraction(archetype))}, as usual`
    : percent.format(own);
}

/** Who made a grinder, where its name does not say it already. */
export const madeByText = ({ name, brand, model }: Pick<Grinder, 'name' | 'brand' | 'model'>) =>
  [brand, model]
    .filter((part) => part && !name.toLowerCase().includes(part.toLowerCase()))
    .join(' ');

/** What a brewer starts a recipe with: "18 g · 1:2 · 93 °C". */
export const recipeText = (
  {
    defaultBasketGrams: basket,
    defaultTargetRatio: ratio,
    defaultWaterTempC: water,
  }: Pick<Brewer, 'defaultBasketGrams' | 'defaultTargetRatio' | 'defaultWaterTempC'>,
  temperature: (celsius: number) => string,
) =>
  [
    basket !== null && `${numberText(basket)} g`,
    ratio !== null && ratioText(ratio),
    water !== null && temperature(water),
  ]
    .filter(Boolean)
    .join(' · ');
