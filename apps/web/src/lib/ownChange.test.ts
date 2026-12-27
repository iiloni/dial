import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { hasOwnChange, isOwnChange, noteOwnChange } from './ownChange';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('knows what was changed here, for as long as it takes to show', () => {
  expect(hasOwnChange()).toBe(false);
  noteOwnChange(['a']);
  vi.advanceTimersByTime(600);
  noteOwnChange(['b']);
  expect(hasOwnChange()).toBe(true);
  expect(isOwnChange('a')).toBe(true);
  expect(isOwnChange('c')).toBe(false);
  vi.advanceTimersByTime(600);
  expect(hasOwnChange()).toBe(true);
  expect(isOwnChange('a')).toBe(false);
  vi.advanceTimersByTime(600);
  expect(hasOwnChange()).toBe(false);
});
