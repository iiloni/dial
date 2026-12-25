import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import CoffeeView from '@/components/CoffeeView/CoffeeView';
import { TooltipProvider } from '@/components/ui/tooltip';
import { removeBag } from '@/lib/bagActions';
import { addBag, freezeBag, updateBag } from '@/lib/bags';
import { addBrewer } from '@/lib/brewers';
import { deleteBrew, logBrew } from '@/lib/brews';
import { cellarSheet } from '@/lib/cellarSheets';
import { addCoffee } from '@/lib/coffees';
import { openedDetail } from '@/lib/detailView';
import { bags } from '@/lib/synced/bags';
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

function show(View: typeof BagView, id: string) {
  openedDetail.set({ kind: 'bag', id });
  render(
    <TooltipProvider>
      <View id={id} />
    </TooltipProvider>,
  );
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

it('offers what can be done with a bag as it is', () => {
  const { id } = seed();
  show(BagView, id);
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

it('says that a bag without a roast date is left out of drift, and only what is known', () => {
  const { id } = seed({
    openedDate: new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10),
  });
  show(BagView, id);
  expect(screen.getByText(/^Opened \d days ago$/)).toBeVisible();
  expect(screen.getByText(/drift/)).toBeVisible();
  const facts = screen.getAllByRole('term').map(({ textContent }) => textContent);
  expect(facts).toEqual(['Opened']);
});

it('says why a bag with brews stays, and offers Delete once they are gone', () => {
  const { id } = seed({ openedDate: '2026-12-01' });
  show(BagView, id);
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

it('deletes a coffee only without bags, and archives any', () => {
  const { id, coffeeId } = seed();
  show(CoffeeView, coffeeId);
  expect(screen.queryByRole('button', { name: 'Delete coffee' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Archive coffee' }));
  expect(screen.getByRole('button', { name: 'Bring it back' })).toBeVisible();
  expect(bags.has(id)).toBe(true);
});
