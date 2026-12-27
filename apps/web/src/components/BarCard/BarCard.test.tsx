import { act, fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { freezeBag } from '@/lib/bags';
import { cellarSheet } from '@/lib/cellarSheets';
import { connectDetailView, openedDetail } from '@/lib/detailView';
import { bags } from '@/lib/synced/bags';
import BarPage from '@/routes/_app/-pages/BarPage';
import { bagOf, emptyBar, gear, pull, setMode, showAtBar } from '@/test/barRows';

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
  const brazil = bagOf('Brazil');
  pull(bagOf('Kenya'), machine);
  setMode('guided');
  await show();
  expect(cards()).toEqual(['Kenya', 'Brazil']);
  expect(screen.queryByRole('button', { name: 'Pull Brazil with Machine' })).toBeNull();
  const line = card('Brazil').getByRole('button', { expanded: false });
  expect(line).toHaveTextContent('Brazil250 g');
  // What is frozen of it is not left out.
  act(() => void freezeBag(brazil, { weightGrams: 100 }));
  expect(line).toHaveTextContent('Brazil150 g + 100 g frozen');
  fireEvent.click(line);
  await vi.waitFor(() => expect(button('Pull Brazil with Machine')).toBeVisible());
  // Streamlined has all of them alike.
  act(() => setMode('streamlined'));
  expect(card('Brazil').queryByRole('button', { expanded: true })).toBeNull();
});
