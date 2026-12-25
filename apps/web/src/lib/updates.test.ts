import { Capacitor } from '@capacitor/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { checkCompatibility } from './compatibility';
import { fetchServerVersion } from './serverVersion';
import { watchUpdates } from './updates';
import { checkForWebUpdates } from './webUpdates';

vi.mock('./compatibility', () => ({ checkCompatibility: vi.fn(async () => {}) }));
vi.mock('./webUpdates', () => ({ checkForWebUpdates: vi.fn(async () => {}) }));
vi.mock('./serverVersion', () => ({ fetchServerVersion: vi.fn(async () => {}) }));

let stop = () => {};
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  stop = watchUpdates();
});
afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const checks = () => {
  const count = vi.mocked(checkForWebUpdates).mock.calls.length;
  expect(checkCompatibility).toHaveBeenCalledTimes(count);
  return count;
};

it('asks the server at once, and again on returning after a while', () => {
  expect(checks()).toBe(1);
  window.dispatchEvent(new Event('focus'));
  expect(checks()).toBe(1);
  vi.advanceTimersByTime(60_000);
  window.dispatchEvent(new Event('focus'));
  document.dispatchEvent(new Event('visibilitychange'));
  expect(checks()).toBe(2);
});

it('asks every few minutes on a page that stays open, until it closes', () => {
  vi.advanceTimersByTime(5 * 60_000);
  expect(checks()).toBe(2);
  stop();
  vi.advanceTimersByTime(60 * 60_000);
  window.dispatchEvent(new Event('online'));
  expect(checks()).toBe(2);
});

it('takes a server that cannot be reached for no news', async () => {
  vi.mocked(checkCompatibility).mockRejectedValueOnce(new Error('Offline'));
  vi.advanceTimersByTime(5 * 60_000);
  await vi.advanceTimersByTimeAsync(0);
  expect(checks()).toBe(2);
  // It is asked as soon as there is a connection, however recent that was.
  window.dispatchEvent(new Event('online'));
  expect(checks()).toBe(3);
});

it('asks which release the server runs only in the Android app, which updates to it', () => {
  vi.advanceTimersByTime(5 * 60_000);
  expect(fetchServerVersion).not.toHaveBeenCalled();
  vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
  vi.mocked(fetchServerVersion).mockRejectedValueOnce(new Error('Offline'));
  vi.advanceTimersByTime(5 * 60_000);
  expect(fetchServerVersion).toHaveBeenCalledOnce();
});
