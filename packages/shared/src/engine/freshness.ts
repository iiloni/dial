import type { BagStatus, RoastLevel } from '../lists';
import { PEAK_DAYS } from './defaults';
import { fix6 } from './rounding';

export type FreshnessPhase = 'resting' | 'peak' | 'aging';

export type FreshnessCoffee = {
  roastLevel: RoastLevel | null;
  peakStartDays: number | null;
  peakEndDays: number | null;
};

/** Where an effective age stands in the coffee's peak window (docs/algorithms.md, "Freshness"). */
export function freshness(age: number | null, coffee: FreshnessCoffee): FreshnessPhase | null {
  if (age === null) return null;
  const usual = PEAK_DAYS[coffee.roastLevel ?? 'medium'];
  const days = fix6(age);
  if (days < (coffee.peakStartDays ?? usual.start)) return 'resting';
  return days <= (coffee.peakEndDays ?? usual.end) ? 'peak' : 'aging';
}

/** An age as a badge shows it: whole days, rounded down. */
export function wholeDays(age: number) {
  return Math.floor(fix6(age));
}

export type FreshnessBadge = {
  kind: 'frozen' | FreshnessPhase | 'opened' | 'undated';
  label: string;
  /** The age to show beside the label, or null when there is none. */
  ageDays: number | null;
};

const PHASE_LABELS: Record<FreshnessPhase, string> = {
  resting: 'Resting',
  peak: 'Peak',
  aging: 'Aging',
};

/** A bag's badge. `age` is that of its shown lot. */
export function freshnessBadge({
  status,
  age,
  coffee,
  daysSinceOpened,
}: {
  status: BagStatus;
  age: number | null;
  coffee: FreshnessCoffee;
  daysSinceOpened: number | null;
}): FreshnessBadge {
  const ageDays = age === null ? null : wholeDays(age);
  if (status === 'frozen') return { kind: 'frozen', label: 'Frozen', ageDays };
  const phase = freshness(age, coffee);
  if (phase) return { kind: phase, label: PHASE_LABELS[phase], ageDays };
  if (daysSinceOpened !== null) {
    return { kind: 'opened', label: `Opened ${daysSinceOpened}d`, ageDays };
  }
  return { kind: 'undated', label: 'No roast date', ageDays };
}
