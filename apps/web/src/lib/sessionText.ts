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

/** The brewer's own values that differ, as the later shot has them: "Flow 3 ml/s". */
function ownValues({ extractionParams: from }: BrewLog, { extractionParams: to }: BrewLog) {
  const before = new Map((from ?? []).map(({ name, value }) => [name, value]));
  const after = new Set((to ?? []).map(({ name }) => name));
  return [
    ...(to ?? [])
      .filter(({ name, value }) => before.get(name) !== value)
      .map(({ name, value }) => `${name} ${value}`),
    ...[...before.keys()].filter((name) => !after.has(name)).map((name) => `no ${name}`),
  ];
}

/** What a shot can leave out, and then nothing is said of it. */
const NOTED = [
  'grindSetting',
  'waterWeightGrams',
  'waterTempC',
  'yieldGrams',
  'steepTimeSeconds',
  'brewTimeSeconds',
  'pressureNote',
] as const satisfies readonly (keyof BrewLog)[];

/**
 * What differs between two shots of a session, in words: "0.2 finer", "3 s longer". What was
 * changed comes before what came of it. Empty when they read the same. The drink made from a shot
 * is left out, since the shot is the same.
 */
export function shotChanges(from: BrewLog, to: BrewLog, compared: Compared): string[] {
  const inUnit = (celsius: number | null) =>
    celsius === null ? null : fromCelsius(celsius, compared.tempUnit);
  const grams = (a: number | null, b: number | null, what: string) =>
    apart(a, b, 1, gramsText, [`more${what}`, `less${what}`]);
  const changes = [
    to.brewerId === from.brewerId ? null : `on ${to.snapshotBrewerName}`,
    to.bagId === from.bagId ? null : 'another bag',
    grindText(from, to, compared),
    to.groundFrozen === from.groundFrozen ? null : to.groundFrozen ? 'from frozen' : 'not frozen',
    to.slowFed === from.slowFed ? null : to.slowFed ? 'slow-fed' : 'fed normally',
    grams(from.doseGrams, to.doseGrams, ' coffee'),
    grams(from.waterWeightGrams, to.waterWeightGrams, ' water'),
    to.temperatureMode === from.temperatureMode ? null : to.temperatureMode,
    grams(from.iceWeightGrams ?? 0, to.iceWeightGrams ?? 0, ' ice'),
    grams(from.dilutionWaterGrams ?? 0, to.dilutionWaterGrams ?? 0, ' dilution water'),
    apart(inUnit(from.waterTempC), inUnit(to.waterTempC), 1, (by) => `${settingText(by)}°`, [
      'hotter',
      'cooler',
    ]),
    apart(from.preInfusionSeconds ?? 0, to.preInfusionSeconds ?? 0, 0, durationText, [
      'more pre-infusion',
      'less pre-infusion',
    ]),
    to.pressureNote && from.pressureNote && to.pressureNote !== from.pressureNote
      ? to.pressureNote
      : null,
    ...ownValues(from, to),
    grams(from.yieldGrams, to.yieldGrams, ' in the cup'),
    apart(from.steepTimeSeconds, to.steepTimeSeconds, 0, durationText, [
      'longer steep',
      'shorter steep',
    ]),
    apart(from.brewTimeSeconds, to.brewTimeSeconds, 0, durationText, ['longer', 'shorter']),
  ].filter((change) => change !== null);
  const isPartly = NOTED.some((field) => (from[field] === null) !== (to[field] === null));
  return changes.length === 0 && isPartly ? ['the same, as far as noted'] : changes;
}

/** The same as a sentence of its own. */
export function changesText(changes: readonly string[]) {
  const said = changes.join(', ') || 'no change';
  return said.charAt(0).toUpperCase() + said.slice(1);
}
