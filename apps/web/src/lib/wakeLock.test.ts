import { afterEach, expect, it, vi } from 'vitest';
import { createWakeLock } from './wakeLock';

class Lock extends EventTarget {
  released = false;
  release = vi.fn(async () => {
    this.released = true;
    this.dispatchEvent(new Event('release'));
  });
}
const settle = () => new Promise((resolve) => setTimeout(resolve));

function withLocks(request: () => Promise<Lock>) {
  const asked = vi.fn(request);
  vi.stubGlobal('navigator', { wakeLock: { request: asked } });
  return asked;
}
afterEach(() => vi.unstubAllGlobals());

it('asks once while it holds the lock, and again after the browser took it away', async () => {
  const locks: Lock[] = [];
  const asked = withLocks(async () => {
    const lock = new Lock();
    locks.push(lock);
    return lock;
  });
  const awake = createWakeLock();
  awake.set(true);
  awake.set(true);
  await settle();
  awake.set(true);
  expect(asked).toHaveBeenCalledOnce();
  await locks[0]?.release();
  awake.set(true);
  await settle();
  expect(asked).toHaveBeenCalledTimes(2);
  awake.set(false);
  expect(locks[1]?.released).toBe(true);
});

it('gives back a lock that arrives after it was no longer wanted', async () => {
  const lock = new Lock();
  withLocks(async () => lock);
  const awake = createWakeLock();
  awake.set(true);
  awake.set(false);
  await settle();
  expect(lock.released).toBe(true);
});

it('does without one that is missing or refused, and tries again later', async () => {
  vi.stubGlobal('navigator', {});
  const missing = createWakeLock();
  expect(() => missing.set(true)).not.toThrow();
  await settle();
  const asked = withLocks(() => Promise.reject(new Error('Low battery')));
  const refused = createWakeLock();
  refused.set(true);
  await settle();
  refused.set(true);
  await settle();
  expect(asked).toHaveBeenCalledTimes(2);
});
