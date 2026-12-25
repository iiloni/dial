import type { BurrEvent } from '@dial/shared/engine/burrs';
import { describe, expect, it } from 'vitest';
import { brewsAfterSwap, zeroPreview } from './logPreview';

const grinder = {
  id: 'g',
  scaleMin: 0,
  scaleMax: 10,
  scaleStep: 0.1,
  scaleDirection: 'lower_is_finer',
} as const;
const brew = (day: string, grindSetting: number | null) => ({
  brewedAt: `2026-12-${day}T08:00:00.000Z`,
  grindSetting,
});
const event = (
  day: string,
  delta: number | null,
  eventType: BurrEvent['eventType'] = 'adjust_zero',
) => ({
  grinderId: 'g',
  eventType,
  occurredAt: `2026-12-${day}T09:00:00.000Z`,
  zeroOffsetDelta: delta,
});
const preview = (rest: Partial<Parameters<typeof zeroPreview>[0]> = {}) =>
  zeroPreview({
    grinder,
    brews: [brew('20', 4.3), brew('10', 5)],
    events: [],
    occurredAt: '2026-12-25T09:00:00.000Z',
    delta: 1.5,
    ...rest,
  });

describe('what an adjusted zero makes of an old setting', () => {
  it('takes the last brew, without floating-point noise', () => {
    expect(preview()).toMatchObject({ from: 4.3, to: 5.8, isBrew: true, isCurrent: true });
    expect(preview({ delta: 0.1 }).to).toBe(4.4);
    expect(preview({ delta: -0.1 }).to).toBe(4.2);
  });

  it('adds what was adjusted since that brew already', () => {
    expect(preview({ events: [event('22', -0.4), event('23', null)] })).toMatchObject({
      from: 4.3,
      to: 5.4,
    });
  });

  it('passes over brews without a setting, and those made after it', () => {
    const brews = [brew('24', null), brew('20', 4.3), brew('10', 5)];
    expect(preview({ brews })).toMatchObject({ from: 4.3 });
    expect(preview({ brews, occurredAt: '2026-12-15T09:00:00.000Z' })).toMatchObject({
      from: 5,
      to: 6.5,
    });
  });

  it('never reaches across a burr swap', () => {
    const events = [event('15', null, 'swap_burrs')];
    // Between the burrs that went in on the 15th and now, only the brew of the 20th.
    expect(preview({ events })).toMatchObject({ from: 4.3, isCurrent: true });
    expect(preview({ events, brews: [brew('10', 5)] })).toMatchObject({ isBrew: false });
    expect(preview({ events, occurredAt: '2026-12-12T09:00:00.000Z' })).toMatchObject({
      from: 5,
      to: 6.5,
      isCurrent: false,
    });
  });

  it('takes the middle of the scale while there is no brew', () => {
    expect(preview({ brews: [] })).toMatchObject({ from: 5, to: 6.5, isBrew: false });
    // With what was adjusted after it, as for a brew.
    const events = [event('26', 2), event('27', null, 'swap_burrs'), event('28', 1)];
    expect(preview({ brews: [], events })).toMatchObject({ from: 5, to: 8.5, isCurrent: false });
  });

  it('notices an amount that takes a setting off the scale', () => {
    expect(preview({ delta: -4.5 }).isOffScale).toBe(true);
    expect(preview({ delta: 5.7 }).isOffScale).toBe(false);
    // The scale was corrected since this brew: the amount is not to blame.
    expect(preview({ brews: [brew('20', 14)] }).isOffScale).toBe(false);
  });
});

it('counts the brews of a swap only until the next one', () => {
  const swap = (occurredAt: string, events: BurrEvent[] = []) =>
    brewsAfterSwap({
      grinderId: 'g',
      brews: ['24', '20', '10', '05'].map((day) => brew(day, 4)),
      events,
      occurredAt,
    });
  expect(swap('2026-12-08T09:00:00.000Z')).toBe(3);
  expect(swap('2026-12-08T09:00:00.000Z', [event('15', null, 'swap_burrs')])).toBe(1);
  expect(swap('2026-12-25T09:00:00.000Z', [event('15', null, 'swap_burrs')])).toBe(0);
});
