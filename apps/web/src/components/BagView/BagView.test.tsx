import { act, fireEvent, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import CoffeeView from '@/components/CoffeeView/CoffeeView';
import { removeBag } from '@/lib/bagActions';
import { addBag, freezeBag, updateBag } from '@/lib/bags';
import { addBrewer } from '@/lib/brewers';
import { deleteBrew, logBrew } from '@/lib/brews';
import { cellarSheet } from '@/lib/cellarSheets';
import { addCoffee } from '@/lib/coffees';
import { openedDetail } from '@/lib/detailView';
import { bags } from '@/lib/synced/bags';
import { bagOf, emptyBar, gear, pull, showAtBar } from '@/test/barRows';
import BagView from './BagView';

vi.mock('@/lib/syncedCollection', async () =>
  (await import('@/test/memoryCollections')).syncedCollectionMock(),
);
vi.mock('@/lib/collections', async () =>
  (await import('@/test/memoryCollections')).collectionsMock(),
);

vi.mock('@/lib/auth', async () => ({
  ...(await vi.importActual<typeof import('@/lib/auth')>('@/lib/auth')),
  getSignedInUser: () => ({ id: 'ada' }),
}));

beforeEach(emptyBar);

function show(View: typeof BagView, id: string) {
  openedDetail.set({ kind: 'bag', id });
  return showAtBar(<View id={id} />);
}
function seed(values: object = {}) {
  const coffeeId = addCoffee({ name: 'Kenya', roaster: 'Harbor' });
  const id = addBag({
    coffeeId,
    initialWeightGrams: 250,
    currency: 'USD',
    openedDate: null,
    ...values,
  });
  return { id, coffeeId };
}
const actions = () =>
  ['Open', 'Thaw', 'Adjust weight', 'Freeze', 'Finish bag', 'Reopen'].filter(
    (name) => screen.queryAllByRole('button', { name }).length > 0,
  );

it('offers what can be done with a bag as it is', async () => {
  const { id } = seed();
  await show(BagView, id);
  expect(actions()).toEqual(['Open', 'Adjust weight', 'Freeze', 'Finish bag']);
  fireEvent.click(screen.getByRole('button', { name: 'Open' }));
  expect(actions()).toEqual(['Adjust weight', 'Freeze', 'Finish bag']);
  act(() => {
    freezeBag(id);
  });
  expect(actions()).toEqual(['Thaw', 'Adjust weight', 'Finish bag']);
  fireEvent.click(screen.getByRole('button', { name: 'Finish bag' }));
  expect(cellarSheet.get()).toEqual({ kind: 'finish', id });
  act(() => {
    updateBag(id, { finished: true });
  });
  expect(actions()).toEqual(['Reopen']);
  fireEvent.click(screen.getByRole('button', { name: 'Reopen' }));
  expect(bags.get(id)?.status).toBe('frozen');
});

it('says that a bag without a roast date is left out of drift, and only what is known', async () => {
  const { id } = seed({
    openedDate: new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10),
  });
  await show(BagView, id);
  expect(screen.getByText(/^Opened \d days ago$/)).toBeVisible();
  expect(screen.getByText(/drift/)).toBeVisible();
  const facts = screen.getAllByRole('term').map(({ textContent }) => textContent);
  expect(facts).toEqual(['Opened']);
});

it('says why a bag with brews stays, and offers Delete once they are gone', async () => {
  const { id } = seed({ openedDate: '2026-12-01' });
  await show(BagView, id);
  expect(screen.getByRole('button', { name: 'Delete bag' })).toBeVisible();
  let brew = '';
  act(() => {
    brew = logBrew({
      bagId: id,
      brewerId: addBrewer({ name: 'V60', archetype: 'pour_over' }),
      brewedAt: '2026-12-10T07:30:00.000Z',
      doseGrams: 15,
    });
  });
  expect(screen.queryByRole('button', { name: 'Delete bag' })).toBeNull();
  expect(screen.getByText(/^This bag has brews/)).toBeVisible();
  act(() => removeBag(id));
  expect(bags.has(id)).toBe(true);
  act(() => {
    deleteBrew(brew);
  });
  expect(screen.getByRole('button', { name: 'Delete bag' })).toBeVisible();
});

it('deletes a coffee only without bags, and archives any', async () => {
  const { id, coffeeId } = seed();
  await show(CoffeeView, coffeeId);
  expect(screen.queryByRole('button', { name: 'Delete coffee' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Archive coffee' }));
  expect(screen.getByRole('button', { name: 'Bring it back' })).toBeVisible();
  expect(bags.has(id)).toBe(true);
});

it('shows what was last brewed from it, what a cup costs, and the way to all of them', async () => {
  const { machine, v60 } = gear();
  const id = bagOf('Kenya', { priceCents: 2000 });
  const other = bagOf('Brazil', { priceCents: 9900 });
  pull(id, machine, { brewedAt: '2026-01-12T08:00:00.000Z', doseGrams: 20 });
  for (const day of [14, 13, 15]) pull(id, v60, { brewedAt: `2026-01-${day}T08:00:00.000Z` });
  deleteBrew(pull(id, machine, { doseGrams: 100 }));
  pull(other, machine);
  const { address } = await show(BagView, id);
  const brews = screen.getByRole('region', { name: 'Brews' });
  const rows = [...brews.querySelectorAll('button')].map(({ textContent }) => textContent);
  expect(rows).toHaveLength(4);
  expect(rows.slice(0, 3).every((text) => text?.includes('V60'))).toBe(true);
  // The mean of 20 g and three times 18 g, of 250 g for $20.
  expect(screen.getByText('Cost per cup').nextSibling).toHaveTextContent('$1.48');
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'All 4 brews in History' }));
  });
  expect(address()).toEqual({ path: '/insights', search: { view: 'history' } });
  expect(JSON.parse(localStorage.getItem('dial-history-filters:ada') ?? '')).toMatchObject({
    bags: [id],
    coffees: [],
  });
});
