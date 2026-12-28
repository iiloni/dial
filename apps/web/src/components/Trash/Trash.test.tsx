import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { addBag, updateBag } from '@/lib/bags';
import { addBrewer, updateBrewer } from '@/lib/brewers';
import { deleteBrew, logBrew } from '@/lib/brews';
import { addCaffeineEntry, deleteCaffeineEntry } from '@/lib/caffeine';
import { addCoffee } from '@/lib/coffees';
import { write } from '@/lib/collections';
import { addGrinder, deleteGrinder } from '@/lib/grinders';
import { bags } from '@/lib/synced/bags';
import { brewLogs } from '@/lib/synced/brewLogs';
import { caffeineEntries } from '@/lib/synced/caffeineEntries';
import { Trash } from './Trash';

const toast = vi.hoisted(() => Object.assign(vi.fn(), { dismiss: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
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

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }));
  toast.mockClear();
  write(() => {
    for (const collection of [brewLogs, caffeineEntries])
      for (const id of [...collection.keys()]) collection.delete(id);
  });
});
afterEach(() => vi.unstubAllGlobals());

function brewed(name = 'Kenya') {
  const bagId = addBag({
    coffeeId: addCoffee({ name, roaster: 'Harbor' }),
    initialWeightGrams: 250,
    currency: 'EUR',
  });
  const brewerId = addBrewer({ name: 'Machine', archetype: 'espresso' });
  const grinderId = addGrinder({ name: 'Niche', scaleMin: 0, scaleMax: 10, scaleStep: 0.1 });
  const brewedAt = new Date().toISOString();
  const id = logBrew({ bagId, brewerId, grinderId, brewedAt, doseGrams: 18, yieldGrams: 36 });
  return { id, bagId, brewerId, grinderId };
}
const tea = () =>
  addCaffeineEntry({
    source: 'custom',
    label: 'Tea',
    caffeineMg: 47,
    servings: 2,
    consumedAt: new Date().toISOString(),
  });
const restore = (name: string) =>
  screen.getByRole('button', { name: new RegExp(`^Restore ${name}`) });
const press = (name: string) => act(async () => void fireEvent.click(restore(name)));

it('says what comes here while it is empty', () => {
  brewed();
  tea();
  render(<Trash />);
  expect(screen.getByRole('heading', { name: 'The trash is empty' })).toBeInTheDocument();
});

it('brings back a brew with its weight and its caffeine, whatever became of its gear', async () => {
  const { id, bagId, brewerId, grinderId } = brewed();
  deleteBrew(id);
  updateBag(bagId, { finished: true });
  updateBrewer(brewerId, { name: 'Other', archived: true });
  deleteGrinder(grinderId);
  render(<Trash />);
  // Once, though its entry is deleted as well.
  expect(screen.getAllByRole('button')).toHaveLength(1);
  expect(screen.getByText('Kenya')).toBeInTheDocument();
  expect(screen.getByText(/^Machine · 18/)).toBeInTheDocument();

  await press('Kenya');
  expect(brewLogs.get(id)).toMatchObject({ deletedAt: null, deductedGrams: 18, grinderId: null });
  expect(caffeineEntries.get(id)?.deletedAt).toBeNull();
  expect(bags.get(bagId)).toMatchObject({ remainingWeightGrams: 232, status: 'finished' });
  expect(toast).toHaveBeenLastCalledWith('Restored the brew of Kenya', expect.anything());
  expect(screen.getByRole('heading', { name: 'The trash is empty' })).toBeInTheDocument();

  await act(async () => toast.mock.lastCall?.[1].action.onClick());
  expect(bags.get(bagId)?.remainingWeightGrams).toBe(250);
  expect(restore('Kenya')).toBeInTheDocument();
});

it('brings back a drink, and the focus goes on to the next row', async () => {
  const drink = tea();
  const { id } = brewed();
  deleteBrew(id);
  deleteCaffeineEntry(drink);
  render(<Trash />);
  expect(screen.getByText('2 × 47 mg')).toBeInTheDocument();
  restore('Tea').focus();
  await press('Tea');
  expect(caffeineEntries.get(drink)?.deletedAt).toBeNull();
  expect(toast).toHaveBeenLastCalledWith('Restored Tea', expect.anything());
  expect(restore('Kenya')).toHaveFocus();
});

it('waits for the bag of a brew that came before it', async () => {
  const { id, bagId } = brewed();
  deleteBrew(id);
  render(<Trash />);
  write(() => bags.delete(bagId));
  await press('Kenya');
  expect(brewLogs.get(id)?.deletedAt).not.toBeNull();
  expect(toast).toHaveBeenLastCalledWith(expect.stringMatching(/^Its bag/), expect.anything());
});

it('shows a long list in parts', () => {
  for (let count = 0; count < 120; count++) deleteCaffeineEntry(tea());
  render(<Trash />);
  const rows = () => screen.getAllByRole('button', { name: /^Restore Tea/ }).length;
  expect(rows()).toBe(50);
  fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
  expect(rows()).toBe(100);
  fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
  expect(rows()).toBe(120);
  expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
});
