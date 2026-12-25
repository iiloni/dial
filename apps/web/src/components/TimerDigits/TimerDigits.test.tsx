import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { pauseTimer, startTimer } from '@/lib/brewClock';
import { TimerDigits } from './TimerDigits';

vi.mock('@/lib/auth', () => ({ getSignedInUser: () => ({ id: 'ada' }) }));
vi.mock('@/lib/feedback', () => ({ feel: () => {} }));

const HOUR = 3_600_000;
let see: (inView: boolean) => void;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        see = (isIntersecting) => callback([{ isIntersecting }]);
      }
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const running = (sinceMs = 0) => startTimer('immersion', {}, Date.now() - sinceMs);

it('draws tenths, and whole seconds from an hour on', () => {
  const { container } = render(<TimerDigits timer={running(HOUR - 200)} />);
  const digits = container.firstElementChild;
  expect(digits).toHaveTextContent('59:59.8');
  expect(digits).not.toHaveAttribute('data-hours');
  wait(1300);
  expect(digits).toHaveTextContent('1:00:01');
  expect(digits).toHaveAttribute('data-hours');
});

it('is short for the dock, and wakes only once a second there', () => {
  const { container } = render(<TimerDigits timer={running(64_500)} short />);
  expect(container).toHaveTextContent('1:04');
  const waits = vi.spyOn(window, 'setTimeout');
  wait(3000);
  expect(container).toHaveTextContent('1:07');
  expect(waits.mock.calls.length).toBeLessThanOrEqual(4);
});

it('rests while it is out of sight, and is right again once in it', () => {
  const { container } = render(<TimerDigits timer={running()} />);
  wait(1000);
  act(() => see(false));
  expect(vi.getTimerCount()).toBe(0);
  wait(9000);
  expect(container).toHaveTextContent('1.0');
  act(() => see(true));
  expect(container).toHaveTextContent('10.0');
});

it('stands still while paused, and at zero without a timer', () => {
  const { container, rerender } = render(<TimerDigits timer={null} />);
  expect(container).toHaveTextContent('0.0');
  rerender(<TimerDigits timer={pauseTimer(running(4200), Date.now())} />);
  expect(container).toHaveTextContent('4.2');
  expect(vi.getTimerCount()).toBe(0);
});
