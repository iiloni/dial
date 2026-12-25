import { describe, expect, it } from 'vitest';
import { type FreshnessCoffee, freshness, freshnessBadge, wholeDays } from './freshness';

const coffee = (changes: Partial<FreshnessCoffee> = {}): FreshnessCoffee => ({
  roastLevel: 'medium',
  peakStartDays: null,
  peakEndDays: null,
  ...changes,
});

describe('freshness', () => {
  it.each([
    [6.99, 'resting'],
    [7, 'peak'],
    [30, 'peak'],
    [30.01, 'aging'],
  ])('a medium roast of %d days is %s', (age, phase) => {
    expect(freshness(age, coffee())).toBe(phase);
  });

  it.each([
    ['light', 14, 45],
    ['medium_light', 10, 40],
    ['medium', 7, 30],
    [null, 7, 30],
    ['medium_dark', 5, 25],
    ['dark', 3, 20],
  ] as const)('a %s roast peaks from %d to %d days', (roastLevel, start, end) => {
    const phases = [start - 0.01, start, end, end + 0.01].map((age) =>
      freshness(age, coffee({ roastLevel })),
    );
    expect(phases).toEqual(['resting', 'peak', 'peak', 'aging']);
  });

  it("puts the coffee's own window first, also one that starts at 0", () => {
    const own = coffee({ roastLevel: 'light', peakStartDays: 0, peakEndDays: 10 });
    expect(freshness(0, own)).toBe('peak');
    expect(freshness(10.1, own)).toBe('aging');
  });

  it('is not moved over an edge by floating-point noise', () => {
    expect(freshness(7 - 1e-12, coffee())).toBe('peak');
    expect(freshness(30 + 1e-12, coffee())).toBe('peak');
    expect(wholeDays(17 - 1e-12)).toBe(17);
    expect(wholeDays(17.99)).toBe(17);
  });

  it('has no phase without an age', () => {
    expect(freshness(null, coffee())).toBeNull();
  });
});

describe('the badge', () => {
  const badge = (changes: Partial<Parameters<typeof freshnessBadge>[0]>) =>
    freshnessBadge({
      status: 'active',
      age: 12.7,
      coffee: coffee(),
      daysSinceOpened: 5,
      ...changes,
    });

  it('is the first that applies', () => {
    expect(badge({ status: 'frozen' })).toEqual({ kind: 'frozen', label: 'Frozen', ageDays: 12 });
    expect(badge({})).toEqual({ kind: 'peak', label: 'Peak', ageDays: 12 });
    expect(badge({ age: 2 })).toEqual({ kind: 'resting', label: 'Resting', ageDays: 2 });
    expect(badge({ age: 31 })).toEqual({ kind: 'aging', label: 'Aging', ageDays: 31 });
    expect(badge({ age: null })).toEqual({ kind: 'opened', label: 'Opened 5d', ageDays: null });
    expect(badge({ age: null, daysSinceOpened: null })).toEqual({
      kind: 'undated',
      label: 'No roast date',
      ageDays: null,
    });
  });

  it('says Frozen for a frozen bag without a roast date', () => {
    expect(badge({ status: 'frozen', age: null })).toMatchObject({
      label: 'Frozen',
      ageDays: null,
    });
  });
});
