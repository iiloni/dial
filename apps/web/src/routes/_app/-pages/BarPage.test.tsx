import { act, fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { updateBag } from '@/lib/bags';
import { cellarSheet } from '@/lib/cellarSheets';
import { connectDetailView, openedDetail } from '@/lib/detailView';
import { bags } from '@/lib/synced/bags';
import { bagOf, emptyBar, frozenBagOf, gear, pull, setMode, showAtBar } from '@/test/barRows';
import BarPage from './BarPage';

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
vi.mock('@/components/PageHeader/PageHeader', () => ({
  PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}));

beforeEach(() => {
  act(() => {
    emptyBar();
    cellarSheet.set(null);
    openedDetail.set(null);
  });
  toast.mockClear();
});

const show = () => showAtBar(<BarPage />);
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const click = (name: string | RegExp) => act(async () => void fireEvent.click(button(name)));
const card = (name: string) => within(screen.getByRole('article', { name }));
const cards = () =>
  screen.queryAllByRole('article').map((article) => article.getAttribute('aria-label'));

describe('a card', () => {
  it('has what is left, the brewers with their last recipe, and starts the brew', async () => {
    const { grinderId, machine } = gear();
    const id = bagOf('Kenya', { priceCents: 1800, roastDate: '2026-01-01' });
    pull(id, machine, { grinderId, grindSetting: 4.3, tasteBucket: 'balanced' });
    const { address } = await show();
    const kenya = card('Kenya');
    expect(kenya.getByText('Harbor')).toBeVisible();
    expect(kenya.getByText('232 g')).toBeVisible();
    expect(kenya.getByText('$1.30 a cup')).toBeVisible();
    expect(kenya.getByText('18 g → 36 g · 4.3 · 29 s')).toBeVisible();
    expect(kenya.getAllByRole('listitem')).toHaveLength(1);
    await click('Pull Kenya with Machine');
    expect(address()).toEqual({ path: '/brew', search: { bag: id, brewer: machine } });
  });

  it('opens the bag at its top', async () => {
    gear();
    const id = bagOf('Kenya');
    const opened = vi.fn();
    const disconnect = connectDetailView({ show: opened, back() {}, pushed: () => false });
    await show();
    fireEvent.click(card('Kenya').getByRole('button', { name: /250 g/ }));
    expect(opened).toHaveBeenCalledWith({ kind: 'bag', id }, { push: true });
    disconnect();
  });

  it('has a brewer to start a new bag with, and leads to the others', async () => {
    const { grinderId, v60 } = gear();
    const old = bagOf('Kenya');
    pull(old, v60, { grinderId, grindSetting: 7, drinkStyle: 'filter_black', yieldGrams: null });
    const id = bagOf('Brazil');
    const { address } = await show();
    expect(card('Brazil').getByText('No history yet')).toBeVisible();
    await click('Another brewer for Brazil');
    const picker = within(screen.getByRole('dialog', { name: 'Brew Brazil with' }));
    fireEvent.click(picker.getByRole('button', { name: /V60/ }));
    await vi.waitFor(() =>
      expect(address()).toEqual({ path: '/brew', search: { bag: id, brewer: v60 } }),
    );
  });

  it('offers to finish a bag that is empty', async () => {
    const { machine } = gear();
    const id = bagOf('Kenya', { initialWeightGrams: 18 });
    pull(id, machine);
    await show();
    expect(card('Kenya').getByText('Empty')).toBeVisible();
    await click('Finish bag');
    expect(bags.get(id)?.status).toBe('finished');
    expect(toast.mock.lastCall?.[0]).toBe('Finished Kenya');
    expect(screen.getByRole('heading', { name: 'Every bag is finished' })).toBeInTheDocument();
  });
});

it('leads with one card in Guided, and has a line for each other', async () => {
  const { machine } = gear();
  bagOf('Brazil');
  pull(bagOf('Kenya'), machine);
  setMode('guided');
  await show();
  expect(cards()).toEqual(['Kenya', 'Brazil']);
  expect(screen.queryByRole('button', { name: 'Pull Brazil with Machine' })).toBeNull();
  const line = card('Brazil').getByRole('button', { expanded: false });
  expect(line).toHaveTextContent('250 g');
  fireEvent.click(line);
  expect(button('Pull Brazil with Machine')).toBeVisible();
  // Streamlined has all of them alike.
  act(() => setMode('streamlined'));
  expect(card('Brazil').queryByRole('button', { expanded: true })).toBeNull();
});

describe('the freezer', () => {
  it('is folded beside open bags, and thaws or brews from frozen', async () => {
    const { machine } = gear();
    bagOf('Kenya');
    const id = frozenBagOf('Brazil');
    const { address } = await show();
    const fold = button(/^In the freezer/);
    expect(fold).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(fold);
    fireEvent.click(button('Thaw Brazil'));
    expect(cellarSheet.get()).toMatchObject({ kind: 'thaw' });
    await click('Brew from frozen: Brazil with Machine');
    expect(address()).toEqual({ path: '/brew', search: { bag: id, brewer: machine } });
  });

  it('is unfolded when there is nothing else to brew', async () => {
    gear();
    frozenBagOf('Brazil');
    await show();
    expect(button(/^In the freezer/)).toHaveAttribute('aria-expanded', 'true');
  });
});

it('offers to open a bag only while none is open', async () => {
  gear();
  bagOf('Kenya', { openedDate: null, roastDate: '2026-01-05' });
  const id = bagOf('Brazil', { openedDate: null, roastDate: '2026-01-01' });
  await show();
  const offers = screen.getAllByRole('button', { name: /^Open (Kenya|Brazil)$/ });
  expect(offers.map((offer) => offer.getAttribute('aria-label'))).toEqual([
    'Open Brazil',
    'Open Kenya',
  ]);
  await click('Open Brazil');
  expect(bags.get(id)?.status).toBe('active');
  expect(cards()).toEqual(['Brazil']);
  expect(screen.queryByRole('button', { name: 'Open Kenya' })).toBeNull();
});

describe('a bar that is not set up', () => {
  const steps = () =>
    ['Add your grinder', 'Add your brewer', 'Add your bag'].filter(
      (name) => screen.queryByRole('button', { name: new RegExp(name) }) !== null,
    );

  it('says what is still to do, until there is something to brew', async () => {
    const { address } = await show();
    expect(screen.getByRole('heading', { name: 'Your bar is empty' })).toBeInTheDocument();
    expect(steps()).toEqual(['Add your grinder', 'Add your brewer', 'Add your bag']);
    fireEvent.click(button(/Add your bag/));
    expect(cellarSheet.get()).toEqual({ kind: 'newBag' });
    await act(async () => void bagOf('Kenya'));
    expect(screen.queryByRole('heading', { name: 'Your bar is empty' })).toBeNull();
    expect(steps()).toEqual(['Add your grinder', 'Add your brewer']);
    await click(/Add your brewer/);
    expect(address()).toEqual({ path: '/cellar', search: { view: 'gear' } });
  });

  it('does not insist on a grinder', async () => {
    const { grinderId } = gear();
    bagOf('Kenya');
    const { updateGrinder } = await import('@/lib/grinders');
    updateGrinder(grinderId, { archived: true });
    await show();
    expect(steps()).toEqual([]);
  });

  it('asks for a new bag when every one is finished', async () => {
    gear();
    updateBag(bagOf('Kenya'), { finished: true });
    await show();
    await click('Open a new bag');
    expect(cellarSheet.get()).toEqual({ kind: 'newBag' });
    expect(cards()).toEqual([]);
  });
});
