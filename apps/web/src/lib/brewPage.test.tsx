import { act } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { bagOf, emptyBar, gear, pull, showAtBar } from '@/test/barRows';
import { useOpenBrew } from './brewPage';
import { getBrewTimer, pauseBrewTimer, resetBrewTimer, startBrewTimer } from './brewTimer';
import { useStartBrew } from './startBrew';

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

let openBrew: ReturnType<typeof useOpenBrew>;
let startBrew: ReturnType<typeof useStartBrew>;
function Probe() {
  openBrew = useOpenBrew();
  startBrew = useStartBrew();
  return null;
}

beforeEach(() => {
  resetBrewTimer();
  emptyBar();
});

/** Two bags, of which `last` was brewed. */
async function open() {
  const { machine, v60 } = gear();
  const last = { bag: bagOf('Kenya'), brewer: machine };
  pull(last.bag, last.brewer);
  const other = { bag: bagOf('Brazil'), brewer: v60 };
  return { last, other, ...(await showAtBar(<Probe />)) };
}

it('goes back to the brew whose timer runs, whichever is asked for', async () => {
  const { last, other, address } = await open();
  startBrewTimer('espresso', last);
  await act(async () => openBrew(other));
  expect(address()).toEqual({ path: '/brew', search: last });
  expect(getBrewTimer()).not.toBeNull();
});

it('resets a paused timer of another brew, and keeps that of the same', async () => {
  const { last, other, address } = await open();
  startBrewTimer('espresso', last);
  pauseBrewTimer();
  await act(async () => openBrew({ ...last }));
  expect(getBrewTimer()).not.toBeNull();
  const { address: at } = await showAtBar(<Probe />);
  await act(async () => openBrew(other));
  expect(at()).toEqual({ path: '/brew', search: other });
  expect(getBrewTimer()).toBeNull();
  expect(address().search).toEqual(last);
});

it('goes on with a paused brew from the dock, unless its bag is gone', async () => {
  const { last, other, address } = await open();
  startBrewTimer('pour_over', other);
  pauseBrewTimer();
  await act(async () => startBrew());
  expect(address()).toEqual({ path: '/brew', search: other });

  const { updateBag } = await import('./bags');
  updateBag(other.bag, { finished: true });
  const { address: at } = await showAtBar(<Probe />);
  await act(async () => startBrew());
  expect(at()).toEqual({ path: '/brew', search: last });
});
