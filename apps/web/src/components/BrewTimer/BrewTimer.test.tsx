import { act, fireEvent, render, screen } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Toaster } from '@/components/ui/sonner';
import type { TimedFields } from '@/lib/brewClock';
import { getBrewTimer, moveBrewTimer, startBrewTimer } from '@/lib/brewTimer';
import { BrewTimer } from './BrewTimer';

const mocks = vi.hoisted(() => ({ feel: vi.fn() }));
vi.mock('@/lib/auth', () => ({ getSignedInUser: () => ({ id: 'ada' }) }));
vi.mock('@/lib/feedback', () => ({ feel: mocks.feel }));
vi.mock('@/lib/sound', () => ({ allowSound: () => {} }));

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});
afterEach(() => {
  act(() => void toast.dismiss());
  vi.useRealTimers();
  mocks.feel.mockClear();
});

const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const button = (name: string) => screen.getByRole('button', { name });
/** A finger that lands, and maybe slides off before it lifts. */
const land = (name: string) => fireEvent.pointerDown(button(name), { button: 0 });
const tap = (name: string) => {
  const target = button(name);
  fireEvent.pointerDown(target, { button: 0 });
  wait(60);
  fireEvent.pointerUp(target);
  fireEvent.click(target, { detail: 1 });
  wait(600);
};
const digits = () => screen.getByRole('timer').textContent;
const said = () => screen.getByText(/^(Timer|Paused at|First drip at)/, { selector: '.sr-only' });

function open(archetype: 'espresso' | 'pour_over' | 'immersion' = 'espresso') {
  const filled: TimedFields[] = [];
  const view = render(
    <>
      <BrewTimer archetype={archetype} brew={{}} onFill={(fields) => filled.push(fields)} />
      <Toaster />
    </>,
  );
  return { filled, ...view };
}

it('times a shot with its first drip, and fills both in', () => {
  const { filled } = open();
  expect(digits()).toBe('0.0');
  land('Start');
  wait(6250);
  expect(digits()).toBe('6.2');
  land('First drip');
  expect(filled).toEqual([{ preInfusionSeconds: 6.2 }]);
  expect(screen.getByText('First drip 6.2')).toBeInTheDocument();
  wait(22_200);
  land('Pause');
  expect(filled.at(-1)).toEqual({ brewTimeSeconds: 28.4 });
  expect(digits()).toBe('28.4');
  expect(mocks.feel.mock.calls.flat()).toEqual(['start', 'split', 'pause']);
  wait(5000);
  expect(digits()).toBe('28.4');
  land('Resume');
  wait(1000);
  expect(digits()).toBe('29.4');
});

it('takes one tap for one press, however it arrives', () => {
  open('pour_over');
  tap('Start');
  expect(digits()).toBe('0.6');
  // From a keyboard or a screen reader there is only a click.
  fireEvent.click(button('Pause'), { detail: 0 });
  expect(button('Resume')).toBeInTheDocument();
  wait(1000);
  fireEvent.click(button('Resume'), { detail: 1 });
  expect(button('Pause')).toBeInTheDocument();
});

it('ignores a finger or a drop that lands twice, on whatever is there by then', () => {
  open();
  land('Start');
  wait(80);
  land('Pause');
  land('First drip');
  expect(button('Pause')).toBeInTheDocument();
  expect(getBrewTimer()?.splitMs).toBeNull();
});

it('does not reset for a finger that lifts where Reset has just appeared', () => {
  open('pour_over');
  land('Start');
  wait(3000);
  land('Pause');
  wait(400);
  fireEvent.click(button('Reset'), { detail: 1 });
  expect(getBrewTimer()).not.toBeNull();
  tap('Reset');
  expect(getBrewTimer()).toBeNull();
});

it('resets with Undo, and takes back and returns what it had filled in', () => {
  const { filled } = open();
  tap('Start');
  wait(9340);
  land('Pause');
  wait(1000);
  tap('Reset');
  expect(digits()).toBe('0.0');
  expect(filled.at(-1)).toEqual({ brewTimeSeconds: null });
  fireEvent.click(button('Undo'));
  expect(filled.at(-1)).toEqual({ brewTimeSeconds: 10 });
  expect(digits()).toBe('10.0');
});

it('takes back the time of an earlier pause when it is reset while it runs', () => {
  const { filled } = open();
  land('Start');
  wait(1000);
  land('Pause');
  wait(1000);
  land('Resume');
  vi.setSystemTime(Date.now() + 25 * 3_600_000);
  fireEvent(document, new Event('visibilitychange'));
  wait(1000);
  tap('Discard');
  expect(filled.at(-1)).toEqual({ brewTimeSeconds: null });
});

it('takes a lone click on Reset, as some screen readers send', () => {
  open();
  tap('Start');
  land('Pause');
  fireEvent.pointerUp(button('Resume'));
  wait(1000);
  fireEvent.click(button('Reset'), { detail: 1 });
  expect(getBrewTimer()).toBeNull();
});

it('drops the split of another archetype', () => {
  open();
  land('Start');
  wait(2000);
  land('First drip');
  act(() => void moveBrewTimer({ archetype: 'pour_over' }));
  expect(screen.getByText('Brew time')).toBeInTheDocument();
  expect(getBrewTimer()).toMatchObject({ splitMs: null, archetype: 'pour_over' });
});

it('moves the first drip to a second tap, with Undo', () => {
  const { filled } = open();
  land('Start');
  wait(2000);
  land('First drip');
  wait(5000);
  land('First drip');
  expect(filled.at(-1)).toEqual({ preInfusionSeconds: 7 });
  wait(1000);
  fireEvent.click(button('Undo'));
  expect(filled.at(-1)).toEqual({ preInfusionSeconds: 2 });
  expect(screen.getByText('First drip 2.0')).toBeInTheDocument();
});

it('tells a screen reader what was done, and never the ticking', () => {
  open();
  const status = screen.getByRole('status');
  expect(status).toBeEmptyDOMElement();
  land('Start');
  expect(said()).toHaveTextContent('Timer started');
  wait(3100);
  expect(said()).toHaveTextContent('Timer started');
  land('First drip');
  expect(said()).toHaveTextContent('First drip at 3.1 seconds');
  wait(1000);
  land('Pause');
  expect(said()).toHaveTextContent('Paused at 4.1 seconds');
});

it('names the split by archetype, and has none where nothing is split', () => {
  const { unmount } = open('immersion');
  land('Start');
  expect(button('Release')).toBeInTheDocument();
  unmount();
  localStorage.clear();
  open('pour_over');
  land('Start');
  expect(screen.getAllByRole('button').map(({ textContent }) => textContent)).toEqual(['Pause']);
});

it('offers to discard a timer that ran for over a day, with Undo', () => {
  startBrewTimer('espresso', {}, 0);
  vi.setSystemTime(Date.now() + 24 * 3_600_000 - 500);
  open();
  expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull();
  wait(2000);
  expect(digits()).toBe('24:00:01');
  tap('Discard');
  expect(getBrewTimer()).toBeNull();
  fireEvent.click(button('Undo'));
  expect(button('Discard')).toBeInTheDocument();
});

it('draws nothing while the page is hidden, and the right time once it is back', () => {
  open();
  land('Start');
  wait(1000);
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  fireEvent(document, new Event('visibilitychange'));
  const left = digits();
  wait(10_000);
  expect(digits()).toBe(left);
  expect(vi.getTimerCount()).toBeLessThanOrEqual(1);
  hidden.mockReturnValue(false);
  fireEvent(document, new Event('visibilitychange'));
  expect(digits()).toBe('11.0');
  hidden.mockRestore();
});
