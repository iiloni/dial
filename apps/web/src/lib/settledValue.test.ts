import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useSettledValue } from './settledValue';
import { isUpdateReloadBlocked } from './useUpdateReloadBlocked';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function setUp() {
  const save = vi.fn();
  const hook = renderHook(({ value }) => useSettledValue(value, save), {
    initialProps: { value: 400 },
  });
  const change = (value: number) => act(() => hook.result.current[1](value));
  return { ...hook, save, change, shown: () => hook.result.current[0] };
}

it('shows every value at once and saves only the one it rests on', () => {
  const { save, change, shown, rerender } = setUp();
  for (const value of [410, 420, 430]) {
    change(value);
    expect(shown()).toBe(value);
    act(() => vi.advanceTimersByTime(300));
  }
  expect(save).not.toHaveBeenCalled();
  expect(isUpdateReloadBlocked()).toBe(true);
  act(() => vi.advanceTimersByTime(500));
  expect(save).toHaveBeenCalledExactlyOnceWith(430);
  expect(isUpdateReloadBlocked()).toBe(false);
  // From then on it is whatever is stored, another device's change included.
  rerender({ value: 300 });
  expect(shown()).toBe(300);
});

it('saves nothing for a value that came back to what it was', () => {
  const { save, change } = setUp();
  change(410);
  change(400);
  act(() => vi.advanceTimersByTime(1000));
  expect(save).not.toHaveBeenCalled();
  expect(isUpdateReloadBlocked()).toBe(false);
});

it.each([
  ['its control goes', ({ unmount }: ReturnType<typeof setUp>) => unmount()],
  ['the page is left', () => window.dispatchEvent(new Event('beforeunload'))],
  [
    'the app is put away',
    () => {
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
    },
  ],
])('does not wait when %s', (_when, leave) => {
  const hook = setUp();
  hook.change(410);
  act(() => leave(hook));
  expect(hook.save).toHaveBeenCalledExactlyOnceWith(410);
  act(() => vi.advanceTimersByTime(1000));
  expect(hook.save).toHaveBeenCalledOnce();
});
