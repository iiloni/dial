import { act } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { bagOf, emptyBar, gear, pull, showAtBar } from '@/test/barRows';
import { draft } from '@/test/brewDraft';
import { getBrewDraft, putBrewDraft } from './brewDraft';
import { typeInto } from './brewForm';
import { hasJustLeft, noteLoggerLeft, useOpenBrew } from './brewPage';
import type { BrewSearch } from './brewSearch';
import { getBrewTimer, pauseBrewTimer, resetBrewTimer, startBrewTimer } from './brewTimer';
import { useStartBrew } from './startBrew';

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

let openBrew: ReturnType<typeof useOpenBrew>;
let startBrew: ReturnType<typeof useStartBrew>;
function Probe() {
  openBrew = useOpenBrew();
  startBrew = useStartBrew();
  return null;
}

beforeEach(() => {
  toast.mockClear();
  resetBrewTimer();
  emptyBar();
});

const draftFor = (brew: BrewSearch) => typeInto(draft({}, { brew }), { doseGrams: 18.5 });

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

it('puts a brew that was left away for another one, and Undo brings it back with its timer', async () => {
  const { last, other, address } = await open();
  const unsaved = draftFor(last);
  putBrewDraft('new', unsaved);
  startBrewTimer('espresso', last);
  pauseBrewTimer();
  // The same one goes on.
  await act(async () => openBrew({ ...last }));
  expect(getBrewDraft('new')).toEqual(unsaved);
  expect(toast).not.toHaveBeenCalled();

  const { address: at } = await showAtBar(<Probe />);
  await act(async () => openBrew(other));
  expect(at()).toEqual({ path: '/brew', search: other });
  expect([getBrewDraft('new'), getBrewTimer()]).toEqual([null, null]);
  expect(address().search).toEqual(last);

  const [said, { action }] = toast.mock.calls.at(-1) ?? [];
  expect(said).toBe('Put away the unsaved brew');
  await act(async () => action.onClick());
  expect(getBrewDraft('new')).toEqual(unsaved);
  expect(getBrewTimer()?.brew).toEqual(last);
  expect(at()).toEqual({ path: '/brew', search: last });
});

it('drops a draft with nothing in it, which would only be old', async () => {
  const { last, address } = await open();
  putBrewDraft('new', draft({}, { brew: last }));
  await act(async () => openBrew(last));
  expect(address().search).toEqual(last);
  expect(getBrewDraft('new')).toBeNull();
  expect(toast).not.toHaveBeenCalled();
});

it('leaves an unsaved brew alone for an edit', async () => {
  const { last, address } = await open();
  putBrewDraft('new', draftFor(last));
  const edit = '0199f2aa-0000-7000-8000-000000000001';
  await act(async () => openBrew({ edit }));
  expect(address().search).toEqual({ edit });
  expect(getBrewDraft('new')).not.toBeNull();
});

it('does not open what a second touch of Save lands on', async () => {
  const { last, address } = await open();
  const clock = vi.spyOn(performance, 'now').mockReturnValue(-10_000);
  noteLoggerLeft();
  await act(async () => openBrew(last));
  expect(address().path).toBe('/');
  clock.mockRestore();
  await act(async () => openBrew(last));
  expect(address().path).toBe('/brew');
});

it('goes by when a touch landed, not by when it is handled', () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(1000);
  noteLoggerLeft();
  clock.mockReturnValue(3000);
  const touch = (timeStamp: number) => {
    const event = new Event('click');
    Object.defineProperty(event, 'timeStamp', { value: timeStamp });
    let ignored: boolean | undefined;
    const target = new EventTarget();
    target.addEventListener('click', () => {
      vi.stubGlobal('event', event);
      ignored = hasJustLeft();
      vi.unstubAllGlobals();
    });
    target.dispatchEvent(event);
    return ignored;
  };
  expect([touch(1200), touch(1500)]).toEqual([true, false]);
  clock.mockReturnValue(-10_000);
  noteLoggerLeft();
  clock.mockRestore();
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
