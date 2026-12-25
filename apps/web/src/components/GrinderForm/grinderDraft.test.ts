import { createGrinderSchema, type Grinder } from '@dial/shared';
import { describe, expect, it } from 'vitest';
import {
  grinderChanges,
  grinderDraftOf,
  grinderErrors,
  grinderValues,
  newGrinderDraft,
} from './grinderDraft';

const grinder: Grinder = {
  id: '01a24457-c7a3-798a-8910-aaa9ac981e9a',
  name: 'Niche Zero',
  brand: 'Niche',
  model: null,
  burrNote: null,
  scaleMin: 0,
  scaleMax: 50,
  scaleStep: 0.5,
  scaleDirection: 'lower_is_finer',
  defaultSlowFed: true,
  isDefault: true,
  archivedAt: null,
  createdAt: '2026-12-01T08:00:00.000Z',
  updatedAt: '2026-12-01T08:00:00.000Z',
};

it('needs nothing but a name', () => {
  expect(Object.keys(grinderErrors(newGrinderDraft()))).toEqual(['name']);
  const values = grinderValues({ ...newGrinderDraft(), name: ' Niche ' });
  expect(createGrinderSchema.parse({ ...values, id: grinder.id })).toMatchObject({
    name: 'Niche',
    brand: null,
    scaleMin: 0,
    scaleMax: 40,
    scaleStep: 1,
    scaleDirection: 'lower_is_finer',
  });
});

describe('a scale', () => {
  const errors = (scaleMin: number, scaleMax: number, scaleStep: number) =>
    Object.keys(grinderErrors({ ...newGrinderDraft(), name: 'a', scaleMin, scaleMax, scaleStep }));

  it('goes up, in steps that fit', () => {
    expect(errors(10, 10, 1)).toEqual(['scaleMax']);
    expect(errors(10, 5, 1)).toEqual(['scaleMax']);
    expect(errors(0, 5, 6)).toEqual(['scaleStep']);
    expect(errors(0, 5, 5)).toEqual([]);
  });

  it('is refused here exactly where the server refuses it', () => {
    for (const [min, max, step] of [
      [0.1, 0.3, 0.2],
      [0.1, 0.3, 0.21],
      [1.1, 1.2, 0.1],
      [2, 1, 1],
      [0, 40, 0.01],
    ] as const) {
      const scale = { scaleMin: min, scaleMax: max, scaleStep: step };
      const draft = { ...newGrinderDraft(), ...scale, name: 'a' };
      const { success } = createGrinderSchema.safeParse({
        ...grinderValues(draft),
        id: grinder.id,
      });
      expect(errors(min, max, step).length === 0).toBe(success);
    }
  });
});

describe('an edit', () => {
  it('sends only what changed', () => {
    const draft = grinderDraftOf(grinder);
    expect(grinderChanges(draft, grinder)).toBeNull();
    expect(grinderChanges({ ...draft, model: 'Zero' }, grinder)).toEqual({ model: 'Zero' });
  });

  it('sends a scale whole', () => {
    expect(grinderChanges({ ...grinderDraftOf(grinder), scaleStep: 0.1 }, grinder)).toEqual({
      scaleMin: 0,
      scaleMax: 50,
      scaleStep: 0.1,
      scaleDirection: 'lower_is_finer',
    });
  });
});
