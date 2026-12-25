import type { BrewLog } from '@dial/shared';
import { dayNumber } from '@dial/shared/engine/days';
import { fix6 } from '@dial/shared/engine/rounding';
import { mgText } from './caffeineText';
import { agoText, dateText } from './cellarText';
import { moneyText } from './money';

/** The words of a logged brew, all from its snapshots: they never change with what it was made of. */

/** "Today", "Yesterday", and "Dec 3" for days before. */
export function dayText(date: string, today: string) {
  const ago = dayNumber(today) - dayNumber(date);
  return ago === 0 || ago === 1 ? agoText(date, today) : dateText(date, today);
}

/** How old the beans were: "12d", or "Opened 5d" for a bag without a roast date. */
export function brewAgeText({
  snapshotEffectiveAgeDays: age,
  snapshotDaysSinceOpened: opened,
}: Pick<BrewLog, 'snapshotEffectiveAgeDays' | 'snapshotDaysSinceOpened'>) {
  if (age !== null) return `${Math.floor(fix6(age))}d`;
  return opened === null ? null : `Opened ${opened}d`;
}

/** Age, cost and caffeine: "12d · $1.58 · 188 mg", without what was not known. */
export function brewFactsText(brew: BrewLog, currency: string | undefined) {
  const cost = brew.snapshotCostCents;
  return [
    brewAgeText(brew),
    cost !== null && currency ? moneyText(cost, currency) : null,
    mgText(brew.snapshotEstimatedCaffeineMg),
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Facts joined with dots, which break after a dot and never between a number and its unit. */
export const unbroken = (facts: string) =>
  facts
    .split(' · ')
    .map((fact) => fact.replaceAll(' ', '\u00a0'))
    .join('\u00a0· ');
