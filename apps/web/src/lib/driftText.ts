import type { Bag, BurrZeroEvent, Grinder } from '@dial/shared';
import { driftOf, type TrendLine } from '@dial/shared/engine/trend';
import { TASTE_LABELS } from '@/components/TasteMark/TasteMark';
import { recipeText, settingText } from './brewText';
import { dateText, daysText, instantText, plural } from './cellarText';
import type { DriftView, EventMark, LeftOut, Mark } from './driftView';

/** The drift chart in words. */

export type Dates = { zone: string; today: string };

/** Whose burrs a baseline is: "Current burrs", or "Burrs until Nov 20" for earlier ones. */
export function baselineText(
  baseline: number,
  swaps: readonly BurrZeroEvent[],
  { zone, today }: Dates,
) {
  const swap = swaps[baseline];
  return swap ? `Burrs until ${instantText(swap.occurredAt, zone, today)}` : 'Current burrs';
}

/** The bags, any of them more than once, each by its roast date, with a number where two of a coffee share one. */
export function bagTexts(bags: readonly Bag[], today: string) {
  const texts = new Map<string, string>();
  const seen = new Map<string, number>();
  // Oldest first, so a new bag does not rename one that has its name already.
  const each = [...new Map(bags.map((bag) => [bag.id, bag])).values()];
  for (const { id, roastDate } of each.sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const text = roastDate ? `Roasted ${dateText(roastDate, today)}` : 'No roast date';
    const count = (seen.get(text) ?? 0) + 1;
    seen.set(text, count);
    texts.set(id, count > 1 ? `${text}, no. ${count}` : text);
  }
  return texts;
}

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** What each trend line shows, for those with enough to say. Only what tells them apart is named. */
export function trendTexts(
  lines: readonly TrendLine[],
  grinder: Grinder,
  swaps: readonly BurrZeroEvent[],
  dates: Dates,
) {
  return lines.flatMap((line) => {
    const drift = driftOf(line, grinder);
    if (!drift) return [];
    const said =
      drift.way === null
        ? 'Stays about the same as the beans age'
        : `About ${settingText(drift.amount)} ${drift.way} every ${drift.days === 1 ? 'day' : `${drift.days} days`}`;
    const name = lineText(line, lines, swaps, dates);
    return [name ? `${name}: ${lower(said)}` : said];
  });
}

/** What sets a line apart from the others: its burrs, its feeding or both. Empty for the only one. */
export function lineText(
  { baseline, slowFed }: TrendLine,
  lines: readonly TrendLine[],
  swaps: readonly BurrZeroEvent[],
  dates: Dates,
) {
  const parts = [
    lines.some((other) => other.baseline !== baseline) && baselineText(baseline, swaps, dates),
    lines.some((other) => other.slowFed !== slowFed) && (slowFed ? 'Slow-fed' : 'Normal-fed'),
  ].filter((part) => part !== false);
  return parts.map((part, index) => (index ? lower(part) : part)).join(', ');
}

/** "4.1 (logged as 4.3)". */
export const readingText = ({ raw, adjusted }: Pick<Mark, 'raw' | 'adjusted'>) =>
  raw === adjusted
    ? settingText(adjusted)
    : `${settingText(adjusted)} (logged as ${settingText(raw)})`;

export const tasteText = ({ brew }: Mark) =>
  brew.tasteBucket ? TASTE_LABELS[brew.tasteBucket] : 'Not tasted';

/** Its recipe without the grind, which `readingText` says. */
export const markRecipe = ({ brew }: Mark) => recipeText({ ...brew, grindSetting: null });

/** The rest of what is known of a mark, a line each. `burrs` only where there are several. */
export function markLines(
  mark: Mark,
  { bag, burrs }: { bag: string; burrs?: string | undefined },
  { zone, today }: Dates,
) {
  const { brew, age } = mark;
  return [
    markRecipe(mark),
    `${instantText(brew.brewedAt, zone, today)} · ${daysText(age)}`,
    [bag, burrs, brew.slowFed && 'Slow-fed', brew.groundFrozen && 'Ground from frozen']
      .filter(Boolean)
      .join(' · '),
  ];
}

const signed = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 2,
  signDisplay: 'exceptZero',
});

/** "Zero point moved by +1.5", "Burrs swapped: Kony". */
export function eventText({ eventType, zeroOffsetDelta, burrLabel }: BurrZeroEvent) {
  if (eventType === 'swap_burrs')
    return burrLabel ? `Burrs swapped: ${burrLabel}` : 'Burrs swapped';
  return zeroOffsetDelta === null
    ? 'Zero point moved, not measured'
    : `Zero point moved by ${signed.format(zeroOffsetDelta)}`;
}

export const eventLines = ({ event, age }: EventMark, bagText: string, { zone, today }: Dates) => [
  `${instantText(event.occurredAt, zone, today)} · ${daysText(age)}`,
  bagText,
  ...(event.note ? [event.note] : []),
];

const REASONS: Record<LeftOut, string> = {
  date: 'no roast date',
  grind: 'no grind',
  grinder: 'no grinder',
  deleted: 'deleted',
};

/** "4 brews left out: no roast date", with a count for each reason where there are more. */
export function leftOutText(leftOut: Record<LeftOut, number>) {
  const reasons = (Object.keys(REASONS) as LeftOut[]).filter((reason) => leftOut[reason] > 0);
  if (reasons.length === 0) return null;
  const total = reasons.reduce((sum, reason) => sum + leftOut[reason], 0);
  const why =
    reasons.length === 1
      ? reasons.map((reason) => REASONS[reason])
      : reasons.map((reason) => `${leftOut[reason]} ${REASONS[reason]}`);
  return `${plural(total, 'brew')} left out: ${why.join(', ')}`;
}

/** What is on show, in a line: "Espresso · Niche Zero · Current burrs · 22 brews". */
export function shownText(
  { baseline, feeding, hasBothFeedings, marks }: DriftView,
  names: { archetype: string; grinder: string },
  swaps: readonly BurrZeroEvent[],
  dates: Dates,
) {
  return [
    names.archetype,
    names.grinder,
    swaps.length > 0 && (baseline === 'all' ? 'All burrs' : baselineText(baseline, swaps, dates)),
    // Said also when all are slow-fed, which is not what a grind usually means.
    feeding === 'slow' ? 'Slow-fed' : hasBothFeedings && feeding === 'normal' && 'Normal-fed',
    marks.length > 0 && plural(marks.length, 'brew'),
  ]
    .filter(Boolean)
    .join(' · ');
}
