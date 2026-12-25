import type { BrewLog, Grinder, TempUnit } from '@dial/shared';
import { fromCelsius } from '@dial/shared';
import type { BrewHistory } from '@dial/shared/engine/history';
import { roundTo } from '@dial/shared/engine/rounding';
import { grindChange } from '@dial/shared/engine/session';
import { durationText, settingText } from './brewText';
import { gramsText } from './cellarText';

type Compared = {
  grinders: readonly Pick<Grinder, 'id' | 'scaleDirection'>[];
  burrs: BrewHistory['burrs'];
  tempUnit: TempUnit;
};

/** "3 s longer": two values as they are shown, or null when they read the same or one is missing. */
function apart(
  from: number | null,
  to: number | null,
  digits: number,
  text: (by: number) => string,
  [more, less]: readonly [string, string],
) {
  if (from === null || to === null) return null;
  const by = roundTo(roundTo(to, digits) - roundTo(from, digits), digits);
  return by === 0 ? null : `${text(Math.abs(by))} ${by > 0 ? more : less}`;
}

function grindText(from: BrewLog, to: BrewLog, { grinders, burrs }: Compared) {
  const read = ({ grinderId, grindSetting, brewedAt }: BrewLog) => ({
    grinderId,
    grind:
      grinderId === null || grindSetting === null
        ? null
        : burrs(grinderId).stitch({ brewedAt, grindSetting }),
  });
  const direction = grinders.find(({ id }) => id === to.grinderId)?.scaleDirection ?? null;
  const change = grindChange(read(from), read(to), direction);
  if (!change) return null;
  if (change.kind !== 'moved') {
    if (change.kind === 'burrs_swapped') return 'new burrs';
    return to.snapshotGrinderName ? `on ${to.snapshotGrinderName}` : 'without a grinder';
  }
  const moved = change.way && `${settingText(change.by)} ${change.way}`;
  if (!change.zeroMoved) return moved;
  return `${moved ?? 'same grind'} on the new zero`;
}

/**
 * What differs between two shots of a session, in words: "0.2 finer", "3 s longer". What was
 * changed comes before what came of it. Empty when they read the same.
 */
export function shotChanges(from: BrewLog, to: BrewLog, compared: Compared): string[] {
  const inUnit = (celsius: number | null) =>
    celsius === null ? null : fromCelsius(celsius, compared.tempUnit);
  const grams = (a: number | null, b: number | null, what: string) =>
    apart(a, b, 1, gramsText, [`more${what}`, `less${what}`]);
  return [
    grindText(from, to, compared),
    to.groundFrozen === from.groundFrozen ? null : to.groundFrozen ? 'from frozen' : 'not frozen',
    to.slowFed === from.slowFed ? null : to.slowFed ? 'slow-fed' : 'fed normally',
    grams(from.doseGrams, to.doseGrams, ' coffee'),
    grams(from.waterWeightGrams, to.waterWeightGrams, ' water'),
    grams(from.iceWeightGrams ?? 0, to.iceWeightGrams ?? 0, ' ice'),
    apart(inUnit(from.waterTempC), inUnit(to.waterTempC), 1, (by) => `${settingText(by)}°`, [
      'hotter',
      'cooler',
    ]),
    grams(from.yieldGrams, to.yieldGrams, ' in the cup'),
    apart(from.steepTimeSeconds, to.steepTimeSeconds, 0, durationText, [
      'longer steep',
      'shorter steep',
    ]),
    apart(from.brewTimeSeconds, to.brewTimeSeconds, 0, durationText, ['longer', 'shorter']),
  ].filter((change) => change !== null);
}

/** The same as a sentence of its own. */
export function changesText(changes: readonly string[]) {
  const said = changes.join(', ') || 'no change';
  return said.charAt(0).toUpperCase() + said.slice(1);
}
