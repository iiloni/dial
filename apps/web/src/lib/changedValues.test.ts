import { expect, it } from 'vitest';
import { changedValues } from './changedValues';

const row = { id: 'a', name: 'Kenya', notes: ['Peach'], start: 6, end: 28 };

it('leaves only what differs, and null for nothing', () => {
  expect(changedValues({ name: 'Kenya', notes: ['Peach'] }, row)).toBeNull();
  expect(changedValues({ name: 'Kenia', notes: ['Peach'] }, row)).toEqual({ name: 'Kenia' });
  expect(changedValues({ notes: [] as string[] }, row)).toEqual({ notes: [] });
});

it('keeps the fields of a group together', () => {
  const groups = [['start', 'end']] as const;
  expect(changedValues({ name: 'Kenya', start: 6, end: 30 }, row, groups)).toEqual({
    start: 6,
    end: 30,
  });
});
