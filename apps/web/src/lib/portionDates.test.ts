import { expect, it } from 'vitest';
import { onDate } from './portionDates';

const now = Date.parse('2026-12-25T06:00:00Z');

it('moves an instant to another day in the zone, at the same time of day', () => {
  const evening = '2026-12-10T22:30:00.000Z'; // 23:30 in Berlin, still the 10th
  expect(onDate(evening, '2026-12-03', 'Europe/Berlin', now)).toBe('2026-12-03T22:30:00.000Z');
});

it('never goes past now', () => {
  expect(onDate('2026-12-10T22:30:00.000Z', '2026-12-25', 'UTC', now)).toBe(
    '2026-12-25T06:00:00.000Z',
  );
});
