import type { Archetype, BrewLog } from '@dial/shared';
import { roundTo } from '@dial/shared/engine/rounding';
import type { BrewerRow } from './barView';
import { gramsText } from './cellarText';

/** A brew's recipe in words and numbers, the same wherever one is summed up. */

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2, useGrouping: false });
/** A grind setting: "4.3", as finely as the grinder reads. */
export const settingText = (setting: number) => number.format(setting);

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
  if (water === null) return null;
  return iceWeightGrams
    ? `${gramsText(water)} + ${gramsText(iceWeightGrams)} ice`
    : gramsText(water);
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
 * What to know before the next brew of a pair, or null when it is the same again: the change that
 * was accepted for it, a grind that reads differently since the zero was adjusted, or where to
 * start a pair that is new.
 */
export function nextText({ last, next }: BrewerRow) {
  const { values, prediction, burrsSwapped, recommended } = next;
  if (prediction)
    return `Start at ${settingText(prediction.recommendedGrind)} · ${prediction.basisLabel}`;
  if (!last) return 'No history yet';
  if (burrsSwapped) return 'Burrs swapped since';
  if (recommended === 'doseGrams') return `Next: ${gramsText(values.doseGrams)} of coffee`;
  if (recommended === 'yieldGrams' && values.yieldGrams !== null)
    return `Next: ${gramsText(values.yieldGrams)} in the cup`;
  if (values.grindSetting !== null && values.grindSetting !== last.grindSetting)
    return `Next: ${settingText(values.grindSetting)}`;
  return null;
}
