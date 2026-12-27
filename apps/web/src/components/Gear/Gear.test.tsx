import type { Mode } from '@dial/shared';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import BrewerView from '@/components/BrewerView/BrewerView';
import { CellarSheets } from '@/components/CellarSheets/CellarSheets';
import GrinderView from '@/components/GrinderView/GrinderView';
import { TooltipProvider } from '@/components/ui/tooltip';
import { addBag } from '@/lib/bags';
import { addBrewer, updateBrewer } from '@/lib/brewers';
import { logBrew } from '@/lib/brews';
import { cellarSheet, openCellarSheet } from '@/lib/cellarSheets';
import { addCoffee } from '@/lib/coffees';
import { write } from '@/lib/collections';
import { openedDetail } from '@/lib/detailView';
import { addBurrZeroEvent, addGrinder } from '@/lib/grinders';
import { brewers } from '@/lib/synced/brewers';
import { brewLogs } from '@/lib/synced/brewLogs';
import { burrZeroEvents } from '@/lib/synced/burrZeroEvents';
import { grinders } from '@/lib/synced/grinders';
import { Gear } from './Gear';

const mocks = vi.hoisted(() => ({ mode: 'streamlined' as Mode }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { dismiss: vi.fn() }) }));
vi.mock('motion/react', async () => ({
  ...(await vi.importActual<typeof import('motion/react')>('motion/react')),
  useReducedMotion: () => true,
}));
vi.mock('@/lib/auth', async () => ({
  ...(await vi.importActual<typeof import('@/lib/auth')>('@/lib/auth')),
  getSignedInUser: () => ({ id: 'me' }),
}));
vi.mock('@/lib/userSettings', async () => ({
  ...(await vi.importActual<typeof import('@/lib/userSettings')>('@/lib/userSettings')),
  useMode: () => mocks.mode,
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
  mocks.mode = 'streamlined';
  act(() => {
    cellarSheet.set(null);
    openedDetail.set(null);
    write(() => {
      for (const rows of [brewLogs, burrZeroEvents, grinders, brewers])
        for (const id of [...rows.keys()]) rows.delete(id);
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
});

const show = (view = <Gear />) =>
  render(
    <TooltipProvider>
      {view}
      <CellarSheets />
    </TooltipProvider>,
  );
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const dialog = async (name: string) => within(await screen.findByRole('dialog', { name }));
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
const niche = (values: object = {}) =>
  addGrinder({ name: 'Niche', scaleMin: 0, scaleMax: 10, scaleStep: 0.1, ...values });

/** A brew at 4.3 with a grinder, or with one of the bar's brewers. */
function brewed(grinderId: string | null, brewerId?: string) {
  const bagId = addBag({
    coffeeId: addCoffee({ name: 'Kenya' }),
    initialWeightGrams: 250,
    currency: 'EUR',
  });
  logBrew({
    bagId,
    grinderId,
    brewerId: brewerId ?? addBrewer({ name: 'V60', archetype: 'pour_over' }),
    grindSetting: 4.3,
    brewedAt: '2026-12-01T08:00:00.000Z',
    doseGrams: 18,
    temperatureMode: 'hot',
    drinkStyle: 'filter_black',
  });
}

it('adds a grinder from its name alone, and says what is missing', async () => {
  show();
  expect(screen.getByText('No grinders yet')).toBeInTheDocument();
  press('New grinder');
  const sheet = await dialog('New grinder');
  fireEvent.click(sheet.getByRole('button', { name: 'Add grinder' }));
  expect(sheet.getByRole('alert')).toHaveTextContent('Give the grinder a name.');
  fireEvent.change(sheet.getByRole('textbox', { name: 'Name' }), { target: { value: 'Niche' } });
  fireEvent.click(sheet.getByRole('button', { name: 'Add grinder' }));
  await closed();
  expect([...grinders.values()]).toMatchObject([
    { name: 'Niche', scaleMin: 0, scaleMax: 40, scaleStep: 1, scaleDirection: 'lower_is_finer' },
  ]);
  expect(button(/^Niche.*0 to 40 by 1/)).toBeVisible();
});

it('says in words which way is finer, on a decimal step', async () => {
  show();
  press('New grinder');
  const sheet = await dialog('New grinder');
  expect(sheet.getByText('One step finer than 20 is 19.')).toBeVisible();
  fireEvent.click(sheet.getByRole('button', { name: '0.1' }));
  expect(sheet.getByText('One step finer than 20.0 is 19.9.')).toBeVisible();
  fireEvent.click(sheet.getByRole('button', { name: 'Higher is finer' }));
  expect(sheet.getByText('One step finer than 20.0 is 20.1.')).toBeVisible();
  expect(sheet.getByText('40').parentElement).toHaveTextContent('40Finest');
});

it('takes a step of its own, and refuses one that does not fit', async () => {
  show();
  press('New grinder');
  const sheet = await dialog('New grinder');
  fireEvent.change(sheet.getByRole('textbox', { name: 'Name' }), { target: { value: 'Odd' } });
  fireEvent.click(sheet.getByRole('button', { name: 'Other' }));
  const step = sheet.getByRole('spinbutton', { name: 'One step' });
  const type = (value: string) => {
    fireEvent.change(step, { target: { value } });
    fireEvent.blur(step);
  };
  type('50');
  fireEvent.click(sheet.getByRole('button', { name: 'Add grinder' }));
  expect(sheet.getByRole('alert')).toHaveTextContent('One step is more than the whole scale.');
  type('0,3');
  expect(sheet.getByText('With this step it stops at 39.9.')).toBeVisible();
  fireEvent.click(sheet.getByRole('button', { name: 'Add grinder' }));
  expect([...grinders.values()]).toMatchObject([{ scaleStep: 0.3 }]);
});

it('fills in a brewer by its kind, and keeps a name of its own', async () => {
  show();
  press('New brewer');
  const sheet = () => screen.getByRole('dialog');
  await dialog('What do you brew with?');
  press('V60');
  fireEvent.change(within(sheet()).getByRole('textbox', { name: 'Name' }), {
    target: { value: 'Sunday' },
  });
  press('Change what it is');
  press('AeroPress');
  expect(within(sheet()).getByRole('textbox', { name: 'Name' })).toHaveValue('Sunday');
  press('Clear ratio');
  press('Add brewer');
  await closed();
  expect([...brewers.values()]).toMatchObject([
    {
      name: 'Sunday',
      archetype: 'immersion',
      defaultWaterTempC: 88,
      defaultTargetRatio: null,
      extractionFactorOverride: 0.8,
    },
  ]);
});

it('folds what is archived at the end', async () => {
  act(() => {
    niche();
    const id = niche({ name: 'Old' });
    write(() => {
      grinders.update(id, (draft) => {
        draft.archivedAt = '2026-12-01T08:00:00.000Z';
      });
    });
  });
  show();
  expect(screen.queryByText('Old')).toBeNull();
  press('1 archived');
  await vi.waitFor(() => expect(button(/^Old/)).toBeVisible());
});

it('shows how an old setting reads before a zero is adjusted, and leaves the brew alone', async () => {
  let id = '';
  act(() => {
    id = niche();
    brewed(id);
  });
  show(<GrinderView id={id} />);
  press(/^Adjust zero point/);
  const sheet = await dialog('Adjust zero point');
  expect(sheet.getByText(/^Without an amount/)).toBeVisible();
  const amount = sheet.getByRole('spinbutton', { name: 'The same grind now reads' });
  fireEvent.change(amount, { target: { value: '1.5' } });
  fireEvent.blur(amount);
  expect(amount).toHaveValue('+1.5');
  expect(sheet.getByText(/^Your last brew before it/)).toHaveTextContent(
    'Your last brew before it was ground at 4.3. The same grind is now 5.8.',
  );
  fireEvent.change(amount, { target: { value: '-4.5' } });
  fireEvent.blur(amount);
  expect(sheet.getByRole('alert')).toHaveTextContent("off this grinder's scale, 0 to 10 by 0.1");
  fireEvent.change(amount, { target: { value: '+1.5' } });
  fireEvent.blur(amount);
  // A second tap lands while the sheet slides away.
  const logIt = sheet.getByRole('button', { name: 'Log it' });
  fireEvent.click(logIt);
  fireEvent.click(logIt);
  await closed();
  expect(burrZeroEvents.size).toBe(1);
  expect(await screen.findByRole('button', { name: /^Adjusted zero point.*\+1\.5/ })).toBeVisible();
  expect([...brewLogs.values()]).toMatchObject([{ grindSetting: 4.3 }]);

  // Erased, it is not measured after all.
  press(/^Adjusted zero point/);
  const again = await dialog('Adjust zero point');
  const amountAgain = again.getByRole('spinbutton', { name: 'The same grind now reads' });
  expect(amountAgain).toHaveValue('+1.5');
  fireEvent.change(amountAgain, { target: { value: '' } });
  fireEvent.blur(amountAgain);
  fireEvent.click(again.getByRole('button', { name: 'Save' }));
  await closed();
  expect([...burrZeroEvents.values()]).toMatchObject([{ zeroOffsetDelta: null }]);
});

it('says what a swap does before it is logged, and corrects an entry', async () => {
  let id = '';
  act(() => {
    id = niche({ burrNote: '63 mm' });
  });
  show(<GrinderView id={id} />);
  expect(screen.getByText('63 mm')).toBeVisible();
  press(/^Swap burrs/);
  const sheet = await dialog('Swap burrs');
  expect(sheet.getByText(/^Earlier brews stay in the drift chart as their own line/)).toBeVisible();
  fireEvent.change(sheet.getByRole('textbox', { name: 'The new burrs' }), {
    target: { value: 'SSP' },
  });
  fireEvent.click(sheet.getByRole('button', { name: 'Log the swap' }));
  await closed();
  expect(screen.getByText('63 mm')).toBeVisible();
  expect(screen.getByText('SSP')).toBeVisible();

  press(/^Swapped burrs/);
  const again = await dialog('Swap burrs');
  fireEvent.click(again.getByRole('button', { name: 'Take it out of the log' }));
  await closed();
  expect(burrZeroEvents.size).toBe(0);
});

it('hides the log, the feeding and Custom in Guided, and keeps their values', async () => {
  let id = '';
  act(() => {
    id = niche({ defaultSlowFed: true });
    addBurrZeroEvent({
      grinderId: id,
      eventType: 'swap_burrs',
      occurredAt: '2026-12-01T08:00:00Z',
    });
  });
  mocks.mode = 'guided';
  show(<GrinderView id={id} />);
  expect(screen.queryByText('Burr & Zero Log')).toBeNull();
  expect(screen.queryByText('Feeding')).toBeNull();
  press('Edit grinder');
  const sheet = await dialog('Edit grinder');
  expect(sheet.queryByRole('switch')).toBeNull();
  fireEvent.change(sheet.getByRole('textbox', { name: 'Name' }), { target: { value: 'Zero' } });
  fireEvent.click(sheet.getByRole('button', { name: 'Save' }));
  await closed();
  expect(grinders.get(id)).toMatchObject({ name: 'Zero', defaultSlowFed: true });

  act(() => openCellarSheet({ kind: 'newBrewer' }));
  const kinds = await dialog('What do you brew with?');
  expect(kinds.getByText('Stovetop / Moka')).toBeInTheDocument();
  expect(kinds.queryByText('Custom')).toBeNull();
});

it('offers Archive and not Delete for gear with brews', async () => {
  let id = '';
  act(() => {
    id = addBrewer({ name: 'Chemex', archetype: 'pour_over' });
  });
  show(<BrewerView id={id} />);
  // The brew comes from another device while it is asked.
  press('Delete brewer');
  expect(await screen.findByRole('alertdialog', { name: 'Delete Chemex?' })).toBeVisible();
  act(() => brewed(null, id));
  expect(await screen.findByRole('alertdialog', { name: 'Archive Chemex instead?' })).toBeVisible();
  fireEvent.click(
    within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Archive brewer' }),
  );
  await waitFor(() => expect(brewers.get(id)?.archivedAt).not.toBeNull());
  expect(screen.queryByRole('button', { name: 'Delete brewer' })).toBeNull();
  expect(button('Bring it back')).toBeInTheDocument();
});

it('closes a form about a grinder that another device deleted', async () => {
  let id = '';
  act(() => {
    id = niche();
  });
  show();
  act(() => openCellarSheet({ kind: 'adjustZero', id }));
  await dialog('Adjust zero point');
  act(() => {
    write(() => {
      grinders.delete(id);
    });
  });
  await waitFor(() => expect(cellarSheet.get()).toBeNull());
});

it('never says of archived gear with brews that no brew was made with it', async () => {
  let id = '';
  act(() => {
    id = addBrewer({ name: 'Chemex', archetype: 'pour_over' });
    updateBrewer(id, { archived: true });
    brewed(null, id);
  });
  show(<BrewerView id={id} />);
  act(() => openCellarSheet({ kind: 'deleteBrewer', id }));
  const question = await screen.findByRole('alertdialog', { name: 'Chemex has brews' });
  fireEvent.click(within(question).getByRole('button', { name: 'Keep it' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(brewers.has(id)).toBe(true);
});
