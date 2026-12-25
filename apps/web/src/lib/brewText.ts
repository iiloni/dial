import type { Archetype, BrewLog, DrinkStyle } from '@dial/shared';
import { roundTo } from '@dial/shared/engine/rounding';
import type { BrewerRow } from './barView';
import { gramsText } from './cellarText';
import { settingText } from './gearText';

export { settingText };

/** A brew's recipe in words and numbers, the same wherever one is summed up. */

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2, useGrouping: false });

const pad = (value: number) => String(value).padStart(2, '0');

/** "29 s", "3:10", and "16 h" from two hours on. */
export function durationText(seconds: number) {
  if (seconds >= 7200) return `${number.format(roundTo(seconds / 3600, 1))} h`;
  const whole = roundTo(seconds, 0);
  return whole < 60 ? `${whole} s` : `${Math.floor(whole / 60)}:${pad(whole % 60)}`;
}

type Recipe = Pick<
  BrewLog,
  | 'archetype'
  | 'doseGrams'
  | 'yieldGrams'
  | 'waterWeightGrams'
  | 'iceWeightGrams'
  | 'grindSetting'
  | 'brewTimeSeconds'
  | 'steepTimeSeconds'
>;

/** What a recipe pours: the yield of an espresso, and the water of anything else. */
function poured(brew: Recipe) {
  const { yieldGrams, waterWeightGrams, iceWeightGrams } = brew;
  if (brew.archetype === 'espresso') return yieldGrams === null ? null : gramsText(yieldGrams);
  const water = waterWeightGrams ?? (brew.archetype === 'custom' ? yieldGrams : null);
  const parts = [
    water === null ? null : gramsText(water),
    iceWeightGrams ? `${gramsText(iceWeightGrams)} ice` : null,
  ].filter((part) => part !== null);
  return parts.length === 0 ? null : parts.join(' + ');
}

/** The time that matters to it: how long an immersion steeped, and the whole time of the rest. */
const timeOf = ({ archetype, brewTimeSeconds, steepTimeSeconds }: Recipe) =>
  archetype === 'immersion'
    ? (steepTimeSeconds ?? brewTimeSeconds)
    : (brewTimeSeconds ?? steepTimeSeconds);

/** "18 g → 36 g · 4.3 · 29 s", without what was not noted. */
export function recipeText(brew: Recipe) {
  const cup = poured(brew);
  const time = timeOf(brew);
  return [
    cup === null ? gramsText(brew.doseGrams) : `${gramsText(brew.doseGrams)} → ${cup}`,
    brew.grindSetting === null ? null : settingText(brew.grindSetting),
    time === null ? null : durationText(time),
  ]
    .filter((part) => part !== null)
    .join(' · ');
}

/** What an espresso machine does is called pulling. */
export const brewVerb = (archetype: Archetype) => (archetype === 'espresso' ? 'Pull' : 'Brew');

/**
 * What to know before the next brew of a pair, or null when it is the same again: everything that
 * Brew fills in otherwise than the last one, or where to start a pair that is new.
 */
export function nextText({ last, next }: BrewerRow) {
  const { values, prediction, burrsSwapped, recommended } = next;
  const start =
    prediction && `Start at ${settingText(prediction.recommendedGrind)} · ${prediction.basisLabel}`;
  if (!last) return start ?? 'No history yet';

  const { grindSetting, doseGrams, yieldGrams } = values;
  const changes: string[] = [];
  if (!prediction && grindSetting !== null && grindSetting !== last.grindSetting)
    changes.push(settingText(grindSetting));
  if (recommended === 'doseGrams') changes.push(`${gramsText(doseGrams)} of coffee`);
  if (recommended === 'yieldGrams' && yieldGrams !== null)
    changes.push(`${gramsText(yieldGrams)} in the cup`);
  // Its grinder is gone, and nothing says where the other one starts.
  const isUnset = grindSetting === null && last.grindSetting !== null;
  const said = [
    start,
    burrsSwapped ? 'Burrs swapped since' : null,
    isUnset ? 'Set the grind anew' : null,
    changes.length > 0 ? `Next: ${changes.join(' · ')}` : null,
  ].filter((part) => part !== null);
  return said.length === 0 ? null : said.join(' · ');
}

export const DRINK_STYLE_NAMES: Record<DrinkStyle, string> = {
  straight_espresso: 'Straight Espresso',
  americano: 'Americano',
  cortado: 'Cortado',
  flat_white: 'Flat White',
  cappuccino: 'Cappuccino',
  latte: 'Latte',
  filter_black: 'Filter/Black',
  cold_brew: 'Cold Brew',
  custom: 'Custom',
};

/** The whole time, by what a brewer calls it. */
export const TOTAL_TIME_NAMES: Record<Archetype, string> = {
  espresso: 'Shot time',
  pour_over: 'Brew time',
  immersion: 'Total time',
  stovetop: 'Brew time',
  custom: 'Brew time',
};

const oneDecimal = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
/** How a brew came out: "1:2.0", always with a decimal. What a brewer aims for is in `gearText`. */
export const ratioText = (ratio: number) => `1:${oneDecimal.format(roundTo(ratio, 1))}`;

/** For a grind as finely as its grinder reads, or as it already is: 4.35 is not shown as 4.4. */
export const decimalsOf = (value: number) => String(roundTo(value, 2)).split('.')[1]?.length ?? 0;
