import type { BurrZeroEvent } from '@dial/shared';
import { expect, it } from 'vitest';
import { logChanges, logDraftOf, newLogDraft, occurredAtOf } from './logDraft';

const zone = 'Europe/Berlin';
const now = Date.parse('2026-12-25T07:30:00.000Z');
const entry: BurrZeroEvent = {
  id: 'e',
  grinderId: 'g',
  eventType: 'adjust_zero',
  occurredAt: '2026-12-20T23:30:00.000Z',
  zeroOffsetDelta: 1.5,
  burrLabel: null,
  note: null,
  createdAt: '2026-12-20T23:30:00.000Z',
  updatedAt: '2026-12-20T23:30:00.000Z',
};

it('happens now on the day it is logged, and at this time on another', () => {
  const draft = newLogDraft('2026-12-25');
  expect(occurredAtOf(draft, { zone, now })).toBe('2026-12-25T07:30:00.000Z');
  expect(occurredAtOf({ ...draft, date: '2026-12-01' }, { zone, now })).toBe(
    '2026-12-01T07:30:00.000Z',
  );
});

it('keeps the moment of an entry whose date stays', () => {
  // In the bar's zone it was the 21st already.
  const draft = logDraftOf(entry, zone);
  expect(draft.date).toBe('2026-12-21');
  expect(logChanges(draft, entry, { zone, now })).toBeNull();
  expect(logChanges({ ...draft, delta: null, note: ' Cleaned ' }, entry, { zone, now })).toEqual({
    zeroOffsetDelta: null,
    note: 'Cleaned',
  });
  expect(logChanges({ ...draft, date: '2026-12-19' }, entry, { zone, now })).toEqual({
    occurredAt: '2026-12-18T23:30:00.000Z',
  });
});
