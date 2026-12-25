import type { Archetype, BrewLog } from '@dial/shared';
import { roundTo } from '@dial/shared/engine/rounding';
import { gramsText } from './cellarText';

/** The words and numbers of a brew, the same wherever one shows. */

export const ARCHETYPE_NAMES: Record<Archetype, string> = {
  espresso: 'Espresso',
  pour_over: 'Pour-over',
  immersion: 'Immersion',
  stovetop: 'Stovetop',
  custom: 'Custom',
};

const grind = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
/** A grind as its dial reads: "4.3", "24". */
export const grindText = (setting: number) => grind.format(setting);

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const two = (value: number) => String(value).padStart(2, '0');

/** "28 s", "2:45" from a minute on, and "16 h" from two hours on. */
export function secondsText(seconds: number) {
  if (seconds < 60) return `${number.format(seconds)} s`;
  if (seconds >= 7200) return `${number.format(seconds / 3600)} h`;
  const whole = roundTo(seconds, 0);
  return `${Math.floor(whole / 60)}:${two(whole % 60)}`;
}

/** What went in, what came out and how long it took: "18 g → 36 g · 28 s". */
export function recipeText(brew: BrewLog) {
  const { doseGrams, yieldGrams, waterWeightGrams, iceWeightGrams } = brew;
  const time = brew.archetype === 'immersion' ? brew.steepTimeSeconds : null;
  const seconds = time ?? brew.brewTimeSeconds ?? brew.steepTimeSeconds;
  const isShot = brew.archetype === 'espresso' || waterWeightGrams === null;
  return [
    isShot && yieldGrams !== null
      ? `${gramsText(doseGrams)} → ${gramsText(yieldGrams)}`
      : gramsText(doseGrams),
    !isShot && `${gramsText(waterWeightGrams)} water`,
    !isShot && iceWeightGrams && `${gramsText(iceWeightGrams)} ice`,
    seconds !== null && secondsText(seconds),
  ]
    .filter(Boolean)
    .join(' · ');
}
