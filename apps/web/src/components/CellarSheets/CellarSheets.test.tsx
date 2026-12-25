import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { Beans } from '@/components/Beans/Beans';
import { TooltipProvider } from '@/components/ui/tooltip';
import { addBag } from '@/lib/bags';
import { cellarSheet, openCellarSheet } from '@/lib/cellarSheets';
import { addCoffee } from '@/lib/coffees';
import { write } from '@/lib/collections';
import { openedDetail } from '@/lib/detailView';
import { bags } from '@/lib/synced/bags';
import { coffees } from '@/lib/synced/coffees';
import { freezeIntervals } from '@/lib/synced/freezeIntervals';
import { CellarSheets } from './CellarSheets';

const toast = vi.hoisted(() => Object.assign(vi.fn(), { dismiss: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
vi.mock('motion/react', async () => ({
  ...(await vi.importActual<typeof import('motion/react')>('motion/react')),
  useReducedMotion: () => true,
}));
vi.mock('@/lib/syncedCollection', async () =>
  (await import('@/test/memoryCollections')).syncedCollectionMock(),
);
vi.mock('@/lib/collections', async () =>
  (await import('@/test/memoryCollections')).collectionsMock(),
);
vi.mock('@/lib/syncStatus', async () => ({
  ...(await vi.importActual<typeof import('@/lib/syncStatus')>('@/lib/syncStatus')),
  useAwaitingSync: () => false,
}));

beforeEach(() => {
  act(() => {
    cellarSheet.set(null);
    openedDetail.set(null);
    write(() => {
      for (const id of [...freezeIntervals.keys()]) freezeIntervals.delete(id);
      for (const id of [...bags.keys()]) bags.delete(id);
      for (const id of [...coffees.keys()]) coffees.delete(id);
    });
  });
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Element.prototype.scrollTo = () => {};
  Element.prototype.scrollIntoView = () => {};
  localStorage.clear();
  toast.mockClear();
  render(
    <TooltipProvider>
      <Beans />
      <CellarSheets />
    </TooltipProvider>,
  );
});

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const dialog = (name: string) => screen.findByRole('dialog', { name });
const undo = () => act(() => toast.mock.lastCall?.[1].action.onClick());

function seed(name = 'Kenya', values: object = {}) {
  let id = '';
  act(() => {
    const coffeeId = addCoffee({ name, roaster: 'Harbor' });
    id = addBag({
      coffeeId,
      initialWeightGrams: 1000,
      priceCents: 2900,
      currency: 'USD',
      openedDate: '2026-12-01',
      ...values,
    });
  });
  return id;
}

it('adds a first coffee with its bag in one go, and says what is missing', async () => {
  press('New bag');
  const sheet = within(await dialog('New bag'));
  fireEvent.click(sheet.getByRole('button', { name: 'Add 250 g' }));
  expect(sheet.getByRole('alert')).toHaveTextContent('Give the coffee a name.');
  expect(bags.size).toBe(0);

  fireEvent.change(sheet.getByRole('textbox', { name: 'Name' }), { target: { value: 'Kenya' } });
  fireEvent.click(sheet.getByRole('switch', { name: 'Start using it now' }));
  fireEvent.click(sheet.getByRole('button', { name: 'Add 250 g' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect([...coffees.values()]).toMatchObject([{ name: 'Kenya' }]);
  expect([...bags.values()]).toMatchObject([{ initialWeightGrams: 250, status: 'resting' }]);
  expect(await screen.findByText('Kenya')).toBeVisible();
});

it('adds another bag of a coffee in three taps, like the last one', async () => {
  seed();
  press('New bag');
  const sheet = within(await dialog('Which coffee?'));
  fireEvent.click(sheet.getByRole('button', { name: /^Kenya/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Add 1,000 g' }));
  expect(coffees.size).toBe(1);
  expect([...bags.values()].map(({ priceCents }) => priceCents)).toEqual([2900, 2900]);
});

it('brings a form back that was closed with something in it', async () => {
  const id = seed();
  act(() => openCellarSheet({ kind: 'editBag', id }));
  const notes = within(await dialog('Edit bag')).getByRole('textbox', { name: 'Notes' });
  fireEvent.change(notes, { target: { value: 'A gift' } });
  press('Cancel');
  expect(toast.mock.lastCall?.[0]).toBe('Discarded the changes');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  undo();
  const again = within(await dialog('Edit bag'));
  expect(again.getByRole('textbox', { name: 'Notes' })).toHaveValue('A gift');
  fireEvent.click(again.getByRole('button', { name: 'Save' }));
  expect(bags.get(id)?.notes).toBe('A gift');
});

it('says what a freeze and a thaw leave before they are done', async () => {
  const id = seed();
  act(() => openCellarSheet({ kind: 'freeze', id }));
  fireEvent.click(within(await dialog('Freeze')).getByRole('button', { name: 'Half, 500 g' }));
  expect(screen.getByText('500 g + 500 g frozen')).toBeVisible();
  press('Freeze 500 g');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(bags.get(id)?.remainingWeightGrams).toBe(500);

  const [portion] = [...freezeIntervals.keys()] as string[];
  act(() => openCellarSheet({ kind: 'thaw', id: portion as string }));
  await dialog('Thaw');
  expect(screen.getByText('1,000 g')).toBeVisible();
  press('Thaw 500 g');
  expect(bags.get(id)?.remainingWeightGrams).toBe(1000);
});

it('closes a sheet about a bag that another device deleted', async () => {
  const id = seed();
  act(() => openCellarSheet({ kind: 'adjust', id }));
  await dialog('Adjust weight');
  act(() => {
    write(() => {
      bags.delete(id);
    });
  });
  await waitFor(() => expect(cellarSheet.get()).toBeNull());
});

it('searches and filters the list, and remembers the filters', async () => {
  seed('Kenya');
  seed('Brazil', { openedDate: null });
  const names = () =>
    within(screen.getByRole('list', { name: 'Coffees' }))
      .getAllByRole('article')
      .map((coffee) => coffee.querySelector('button')?.textContent?.replace('Harbor', ''));
  expect(await screen.findByText('Brazil')).toBeVisible();
  expect(names()).toEqual(['Kenya', 'Brazil']);

  const search = screen.getByRole('searchbox', { name: 'Search coffees' });
  fireEvent.change(search, { target: { value: 'bra' } });
  await waitFor(() => expect(names()).toEqual(['Brazil']));
  expect(screen.getByText('1 coffee')).toBeVisible();
  fireEvent.change(search, { target: { value: 'nothing' } });
  expect(await screen.findByText('No coffee matches')).toBeInTheDocument();
  fireEvent.change(search, { target: { value: '' } });

  press('Filter');
  const filter = within(await dialog('Filter'));
  fireEvent.click(filter.getByRole('button', { name: 'Unopened' }));
  fireEvent.click(filter.getByRole('button', { name: 'Show 1 coffee' }));
  await waitFor(() => expect(names()).toEqual(['Brazil']));
  expect(button('Filter, 1 on')).toBeVisible();
  expect(Object.keys(localStorage)).toContain('dial-cellar-filters:');
  press('Clear');
  await waitFor(() => expect(names()).toEqual(['Kenya', 'Brazil']));
});
