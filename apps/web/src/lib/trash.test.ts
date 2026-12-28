import type { BrewLog, CaffeineEntry } from '@dial/shared';
import { expect, it } from 'vitest';
import { trashDays, trashed } from './trash';

const brew = (id: string, deletedAt: string | null) => ({ id, deletedAt }) as BrewLog;
const drink = (id: string, deletedAt: string | null, source = 'custom') =>
  ({ id, deletedAt, source }) as CaffeineEntry;

it('has deleted brews and drinks, the last deleted first, and a brew once', () => {
  const found = trashed(
    [brew('a', '2026-12-01T10:00:00.000Z'), brew('b', null), brew('c', '2026-12-03T10:00:00.000Z')],
    [
      drink('a', '2026-12-01T10:00:00.000Z', 'brew'),
      drink('tea', '2026-12-02T10:00:00.000Z', 'preset'),
      drink('mate', null),
    ],
  );
  expect(found.map(({ kind, id }) => [kind, id])).toEqual([
    ['brew', 'c'],
    ['drink', 'tea'],
    ['brew', 'a'],
  ]);
});

it('groups them by the day of the deletion where the bar is', () => {
  const found = trashed(
    [brew('late', '2026-12-02T04:30:00.000Z'), brew('later', '2026-12-02T05:30:00.000Z')],
    [],
  );
  const days = trashDays(found, 'America/New_York');
  expect(days.map(({ date, items }) => [date, items.map(({ id }) => id)])).toEqual([
    ['2026-12-02', ['later']],
    ['2026-12-01', ['late']],
  ]);
});
