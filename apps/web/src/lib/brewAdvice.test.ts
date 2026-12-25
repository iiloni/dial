import { act } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { bagOf, emptyBar, gear, pull, setMode } from '@/test/barRows';
import { adviceFor, answerAdvice, nextGrindOf, setNextGrind, setTaste } from './brewAdvice';
import { deleteBrew, updateBrew } from './brews';
import { addGrinder } from './grinders';
import { brewLogs } from './synced/brewLogs';

vi.mock('@/lib/auth', async (original) => ({
  ...(await original<typeof import('@/lib/auth')>()),
  getSignedInUser: () => ({ id: 'ada' }),
}));
vi.mock('@/lib/syncedCollection', async () =>
  (await import('@/test/memoryCollections')).syncedCollectionMock(),
);
vi.mock('@/lib/collections', async () =>
  (await import('@/test/memoryCollections')).collectionsMock(),
);

beforeEach(() => act(emptyBar));

const get = (id: string) => {
  const brew = brewLogs.get(id);
  if (!brew) throw new Error('No such brew');
  return brew;
};
function shot(values: object = {}) {
  const { grinderId, machine, v60 } = gear();
  const bag = bagOf('Kenya');
  const id = pull(bag, machine, { grinderId, grindSetting: 4.3, guidedStep: 2, ...values });
  return { id, bag, machine, v60, grinderId };
}

it('stores the advice with a taste, which nobody has answered yet', () => {
  const { id } = shot({ brewTimeSeconds: 18 });
  setTaste(id, 'sour');
  const brew = get(id);
  expect(brew.guidedRecommendation?.field).toBe('grindSetting');
  expect(brew.guidedAccepted).toBeNull();
  setTaste(id, null);
  expect(get(id)).toMatchObject({ tasteBucket: null, guidedRecommendation: null });
});

it('has nothing to answer where the advice asks for no change', () => {
  const { id } = shot({ brewTimeSeconds: null });
  setTaste(id, 'sour');
  expect(get(id)).toMatchObject({
    guidedRecommendation: { action: 'measure' },
    guidedAccepted: true,
  });
});

it('gives none for another archetype', () => {
  const { bag, v60 } = shot();
  const id = pull(bag, v60, { yieldGrams: null, waterWeightGrams: 250 });
  setTaste(id, 'bitter');
  expect(get(id)).toMatchObject({ tasteBucket: 'bitter', guidedRecommendation: null });
});

it('stays what the next shot followed, until that shot is deleted', () => {
  const { id, bag, machine, grinderId } = shot();
  setTaste(id, 'sour');
  const { guidedRecommendation: followed } = get(id);
  const next = pull(bag, machine, { grinderId, previousBrewId: id });
  setTaste(id, 'bitter');
  expect(get(id)).toMatchObject({ tasteBucket: 'bitter', guidedRecommendation: followed });
  deleteBrew(next);
  setTaste(id, 'balanced');
  expect(get(id).guidedRecommendation).not.toEqual(followed);
});

it('keeps a grind that was set by hand, for as long as its grinder stays', () => {
  const { id } = shot();
  setTaste(id, 'balanced');
  expect(nextGrindOf(get(id))).toBeNull();
  setNextGrind(id, 4.1);
  expect(nextGrindOf(get(id))).toBe(4.1);
  setTaste(id, 'sour');
  expect(get(id)).toMatchObject({ tasteBucket: 'sour', guidedAccepted: true });
  expect(nextGrindOf(get(id))).toBe(4.1);

  const grinderId = addGrinder({ name: 'C40', scaleMin: 0, scaleMax: 40, scaleStep: 1 });
  updateBrew(id, { grinderId, ...adviceFor({ ...get(id), grinderId }, 'sour') });
  expect(nextGrindOf(get(id))).toBeNull();
});

it('keeps a grind that was set by hand in Guided too, where there is no advice instead', () => {
  const { bag, v60, grinderId } = shot();
  const id = pull(bag, v60, {
    grinderId,
    grindSetting: 6,
    yieldGrams: null,
    waterWeightGrams: 250,
  });
  setNextGrind(id, 6.2);
  setMode('guided');
  updateBrew(id, { doseGrams: 17, ...adviceFor({ ...get(id), doseGrams: 17 }, null) });
  expect(nextGrindOf(get(id))).toBe(6.2);
});

it('stores advice that was not moved as it was given', () => {
  const { id } = shot({ brewTimeSeconds: 18, grindSetting: 0.1 });
  setTaste(id, 'sour');
  const { guidedRecommendation: given } = get(id);
  expect(given).toMatchObject({ value: 0, steps: 3 });
  answerAdvice(id, { value: 0 });
  expect(get(id)).toMatchObject({ guidedRecommendation: given, guidedAccepted: true });
});
