import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { addBag } from '@/lib/bags';
import { addBrewer } from '@/lib/brewers';
import { deleteBrew, logBrew } from '@/lib/brews';
import { cellarSheet } from '@/lib/cellarSheets';
import { addCoffee } from '@/lib/coffees';
import { write } from '@/lib/collections';
import { driftChoice } from '@/lib/driftChoice';
import { NO_CHOICE } from '@/lib/driftView';
import { addGrinder } from '@/lib/grinders';
import { brewLogs } from '@/lib/synced/brewLogs';
import { updateUserSettings } from '@/lib/userSettings';
import { Drift } from './Drift';
import { DriftLink } from './DriftLink';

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
const navigate = vi.fn();
vi.mock('@tanstack/react-router', async () => ({
  ...(await vi.importActual<typeof import('@tanstack/react-router')>('@tanstack/react-router')),
  useNavigate: () => navigate,
}));

vi.stubGlobal('matchMedia', () => ({
  matches: false,
  addEventListener: () => {},
  removeEventListener: () => {},
}));

const DAY = 86_400_000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY).toISOString();

beforeEach(() => {
  // Deleted ones would still be counted as left out.
  for (const id of [...brewLogs.keys()]) act(() => void write(() => brewLogs.delete(id)));
  driftChoice.set(NO_CHOICE);
});

function seedBag(name: string, roastedDaysAgo: number | null, coffeeId = addCoffee({ name })) {
  const id = addBag({
    coffeeId,
    initialWeightGrams: 1000,
    currency: 'USD',
    roastDate: roastedDaysAgo === null ? null : daysAgo(roastedDaysAgo).slice(0, 10),
  });
  return { id, coffeeId };
}
const machine = () => addBrewer({ name: 'Machine', archetype: 'espresso' });
const niche = () => addGrinder({ name: 'Niche', scaleMin: 0, scaleMax: 50, scaleStep: 0.5 });

function seedDrift(name = 'Kenya') {
  const { id: bagId, coffeeId } = seedBag(name, 30);
  const shot = { bagId, brewerId: machine(), grinderId: niche(), doseGrams: 18 } as const;
  const ids = [20, 16, 12, 8, 4].map((days, index) =>
    logBrew({
      ...shot,
      brewedAt: daysAgo(days),
      grindSetting: 15 - index / 2,
      tasteBucket: 'balanced',
    }),
  );
  return { coffeeId, bagId, shot, ids };
}
const show = (ui = <Drift />) => render(<TooltipProvider>{ui}</TooltipProvider>);
const button = (name: string | RegExp) => screen.getByRole('button', { name });

it('says what to do before there is anything to show', () => {
  show();
  expect(
    screen.getByRole('heading', { name: 'Log a few brews of one coffee to see its drift' }),
  ).toBeInTheDocument();
});

it('asks for the roast date when that is all that is missing', () => {
  const { id: bagId } = seedBag('Peru', null);
  logBrew({
    bagId,
    brewerId: machine(),
    grinderId: niche(),
    doseGrams: 18,
    grindSetting: 12,
    brewedAt: daysAgo(1),
  });
  show();
  expect(
    screen.getByRole('heading', { name: 'Add a roast date to see drift' }),
  ).toBeInTheDocument();
  expect(screen.getByText('1 brew left out: no roast date')).toBeInTheDocument();
  fireEvent.click(button('Edit the bag'));
  expect(cellarSheet.get()).toMatchObject({ kind: 'editBag', id: bagId });
});

it('says what the chart shows and what it leaves out, with no filter that has one choice', () => {
  const { ids } = seedDrift();
  show();
  expect(screen.getByText('About 0.5 finer every 4 days')).toBeInTheDocument();
  expect(screen.getByText('Espresso · Niche · 5 brews')).toBeInTheDocument();
  expect(
    screen.getByRole('img', { name: /^Grind of Kenya.*finer at the top/ }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('group')).toBeNull();
  expect(screen.queryByRole('switch')).toBeNull();
  act(() => void deleteBrew(ids[4] ?? ''));
  expect(screen.queryByText(/finer every/)).toBeNull();
  expect(screen.getByText('1 brew left out: deleted')).toBeInTheDocument();
});

it('turns bags off and picks one out', () => {
  const { coffeeId, shot } = seedDrift();
  const other = seedBag('Kenya', 40, coffeeId);
  logBrew({ ...shot, bagId: other.id, brewedAt: daysAgo(25), grindSetting: 16 });
  show();
  const [, second] = screen.getAllByRole('switch', { name: /^Show Roasted/ });
  if (!second) throw new Error('One bag');
  const [first] = screen.getAllByRole('button', { name: /^Pick out Roasted/ });
  if (!first) throw new Error('No bag');
  fireEvent.click(first);
  expect(first).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(second);
  expect(screen.getByText('Espresso · Niche · 5 brews')).toBeInTheDocument();
  for (const each of screen.getAllByRole('switch', { name: /^Show Roasted/ }))
    if (each.getAttribute('aria-checked') === 'true') fireEvent.click(each);
  expect(screen.getByRole('heading', { name: 'Every bag is turned off' })).toBeInTheDocument();
  fireEvent.click(button('Show them'));
  expect(screen.getByText('Espresso · Niche · 6 brews')).toBeInTheDocument();
});

it('stays with the coffee that a filter was picked for', () => {
  const { coffeeId, shot } = seedDrift('Kenya');
  const other = seedBag('Kenya', 40, coffeeId);
  logBrew({ ...shot, bagId: other.id, brewedAt: daysAgo(25), grindSetting: 16 });
  show();
  const [bag] = screen.getAllByRole('switch', { name: /^Show Roasted/ });
  if (!bag) throw new Error('No bag');
  fireEvent.click(bag);
  act(() => {
    const { id } = seedBag('Brazil', 20);
    logBrew({ ...shot, bagId: id, brewedAt: daysAgo(1), grindSetting: 20 });
  });
  expect(button('Coffee: Kenya')).toBeInTheDocument();
});

it('leaves everything as it is when the grinder on show is pressed', () => {
  const { shot } = seedDrift();
  const second = addGrinder({ name: 'Hand', scaleMin: 0, scaleMax: 50, scaleStep: 1 });
  logBrew({ ...shot, grinderId: second, brewedAt: daysAgo(1), grindSetting: 20 });
  show();
  fireEvent.click(button('Niche'));
  const picked = driftChoice.get();
  fireEvent.click(button('Niche'));
  expect(driftChoice.get()).toBe(picked);
  fireEvent.click(button('Hand'));
  expect(screen.getByText('Espresso · Hand · 1 brew')).toBeInTheDocument();
});

it('links a coffee to its own chart, in Streamlined alone', () => {
  const { coffeeId } = seedDrift('Colombia');
  seedDrift('Brazil');
  const unbrewed = addCoffee({ name: 'Java' });
  const { unmount } = show(
    <>
      <DriftLink coffeeId={coffeeId} />
      <DriftLink coffeeId={unbrewed} />
    </>,
  );
  fireEvent.click(button(/^Grind drift/));
  expect(navigate).toHaveBeenCalledWith({ to: '/insights', search: { view: 'drift' } });
  expect(driftChoice.get()).toEqual({ ...NO_CHOICE, coffeeId });
  act(() => void updateUserSettings({ mode: 'guided' }));
  expect(screen.queryByRole('button', { name: /^Grind drift/ })).toBeNull();
  unmount();
  show();
  expect(button('Coffee: Colombia')).toBeInTheDocument();
});
