import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FinishedWrites, finishedWrites } from './finishedWrites';

const locks = new Set<string>();
const withLocks = {
  request: (name: string, callback: () => Promise<void>) => {
    locks.add(name);
    return callback().finally(() => locks.delete(name));
  },
  query: async () => ({ held: [...locks, 'another'].map((name) => ({ name })) }),
};
const useLocks = (value: object | undefined) =>
  Object.defineProperty(navigator, 'locks', { configurable: true, value });

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  locks.clear();
});
afterEach(() => {
  useLocks(undefined);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** An outbox that takes nothing out until `works`. */
function open(outbox: string) {
  const device = {
    works: false,
    removed: [] as string[],
    remove: vi.fn(async (id: string) => {
      if (!device.works) throw new DOMException('Lost', 'UnknownError');
      device.removed.push(id);
    }),
    stored: [] as string[],
    store: vi.fn(async (ids: ReadonlySet<string>) => {
      if (!device.works) throw new DOMException('Full', 'QuotaExceededError');
      device.stored.push(...ids);
    }),
    leaving: false,
    isLeaving: () => device.leaving,
    stays: Promise.resolve(),
    untilStays: () => device.stays,
  };
  return { device, finished: new FinishedWrites(outbox, device) };
}

it.each([
  ['with Web Locks', withLocks],
  ['without them', undefined],
])('names what is done and still stored, in its own outbox only, %s', async (_, available) => {
  useLocks(available);
  const { device, finished } = open('mine');
  open('other');
  await finished.finish('1');
  await finished.finish('2');
  expect(await finishedWrites('mine')).toEqual(new Set(['1', '2']));
  expect(await finishedWrites('other')).toEqual(new Set());
  expect(locks.size).toBe(available ? 2 : 0);
  device.works = true;
  await finished.finish('3');
  expect(device.removed).toEqual(['1', '2', '3']);
  expect(await finishedWrites('mine')).toEqual(new Set());
  expect(locks.size).toBe(0);
});

it('leaves them alone once another tab has the outbox', async () => {
  useLocks(withLocks);
  const { device, finished } = open('mine');
  await finished.finish('1');
  finished.forget();
  await vi.advanceTimersByTimeAsync(0);
  expect(await finishedWrites('mine')).toEqual(new Set());
  device.remove.mockClear();
  await vi.advanceTimersByTimeAsync(600_000);
  expect(device.remove).not.toHaveBeenCalled();
});

it('takes one out at once, without a lock or a timer, on a device that works', async () => {
  const request = vi.fn();
  useLocks({ ...withLocks, request });
  const { device, finished } = open('mine');
  device.works = true;
  await finished.finish('1');
  expect(device.removed).toEqual(['1']);
  expect(request).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it('stores what waits once the device can, after what is done is out', async () => {
  const { device, finished } = open('mine');
  await finished.finish('1');
  await finished.store(['2']);
  finished.storeLater('3');
  // One that is done in the meantime is not stored again.
  await finished.finish('3');
  expect(device.store).not.toHaveBeenCalled();
  device.works = true;
  await vi.advanceTimersByTimeAsync(10_000);
  expect(device.removed).toEqual(['1', '3']);
  expect(device.stored).toEqual(['2']);
  expect(vi.getTimerCount()).toBe(0);
});

it('takes out one that is not done only after those that are, or not at all', async () => {
  const { device, finished } = open('mine');
  await finished.finish('1');
  await expect(finished.takeOut('2')).rejects.toThrow('older');
  device.works = true;
  await vi.advanceTimersByTimeAsync(10_000);
  expect(device.removed).toEqual(['1']);
  await finished.takeOut('2');
  expect(device.removed).toEqual(['1', '2']);
});

it('takes a part of a write out only after those that are done, and one after another', async () => {
  const { device, finished } = open('mine');
  await finished.finish('1');
  const work = vi.fn(async () => {});
  await expect(finished.inOrder(work)).rejects.toThrow('older');
  expect(work).not.toHaveBeenCalled();
  device.works = true;
  const order: string[] = [];
  device.remove.mockImplementation(async (id) => void order.push(id));
  const parts = finished.inOrder(async () => {
    await Promise.resolve();
    order.push('part');
  });
  await Promise.all([parts, finished.finish('2')]);
  expect(order).toEqual(['1', 'part', '2']);
  // One that fails holds up nothing.
  await expect(finished.inOrder(() => Promise.reject(new Error('Lost')))).rejects.toThrow('Lost');
  await finished.finish('3');
  expect(order.at(-1)).toBe('3');
});

it('stores nothing and says nothing while the account is signing out, but does so if it stays', async () => {
  const { device, finished } = open('mine');
  device.leaving = true;
  await finished.finish('1');
  await finished.store(['2']);
  device.works = true;
  await finished.clear();
  expect(device.removed).toEqual(['1']);
  expect(device.store).not.toHaveBeenCalled();
  expect(console.warn).not.toHaveBeenCalled();
  device.leaving = false;
  await vi.advanceTimersByTimeAsync(10_000);
  expect(device.stored).toEqual(['2']);
  expect(vi.getTimerCount()).toBe(0);
});

it('forgets what fails to leave an outbox that is deleted meanwhile', async () => {
  useLocks(withLocks);
  const { device, finished } = open('mine');
  device.remove.mockImplementation(async () => {
    finished.forget();
    throw new Error('The outbox was deleted');
  });
  await finished.finish('1');
  expect(await finishedWrites('mine')).toEqual(new Set());
  expect(console.warn).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it('has one timer at a time, also after a sign-out that is called off', async () => {
  const { device, finished } = open('mine');
  let stay = () => {};
  device.stays = new Promise((resolve) => {
    stay = resolve;
  });
  await finished.finish('1');
  await vi.advanceTimersByTimeAsync(1000);
  device.works = true;
  await finished.clear();
  device.works = false;
  await finished.finish('2');
  expect(vi.getTimerCount()).toBe(1);
  device.remove.mockClear();
  stay();
  await vi.advanceTimersByTimeAsync(0);
  // The first wait is over, and was for what is gone by now.
  expect(device.remove).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1000);
  expect(device.remove).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(1);
});

it('stores a write again that changes while it is being stored', async () => {
  const { device, finished } = open('mine');
  let version = 1;
  let stored = 0;
  let commit = () => {};
  device.store.mockImplementation(async () => {
    const storing = version;
    await new Promise<void>((resolve) => {
      commit = resolve;
    });
    stored = storing;
  });
  const first = finished.store(['1']);
  await vi.advanceTimersByTimeAsync(0);
  version = 2;
  const second = finished.store(['1']);
  commit();
  await first;
  await vi.advanceTimersByTimeAsync(0);
  commit();
  await second;
  expect(stored).toBe(2);
  expect(vi.getTimerCount()).toBe(0);
});

it('notes that a write is stored only as it was then', async () => {
  const { device, finished } = open('mine');
  device.works = true;
  const noteStored = finished.storing('1');
  finished.storeLater('1');
  noteStored();
  await vi.advanceTimersByTimeAsync(1000);
  expect(device.stored).toEqual(['1']);
});

it('warns once of a full device that can still remove what is done', async () => {
  const { device, finished } = open('mine');
  device.remove.mockImplementation(async () => {});
  for (const id of ['1', '2', '3']) {
    await finished.store(['4']);
    await finished.finish(id);
  }
  expect(console.warn).toHaveBeenCalledOnce();
  device.works = true;
  await finished.store(['4']);
  device.works = false;
  await finished.store(['4']);
  expect(console.warn).toHaveBeenCalledTimes(2);
});
