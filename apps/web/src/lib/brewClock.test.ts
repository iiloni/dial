import { expect, it } from 'vitest';
import {
  type BrewTimer,
  bankTime,
  clockText,
  elapsedMs,
  followClock,
  isForgotten,
  pauseTimer,
  resumeTimer,
  shortClockText,
  splitTimer,
  spokenTime,
  startTimer,
  timedFields,
} from './brewClock';

const T0 = 1_766_600_000_000;
const HOUR = 3_600_000;
const brew = { bag: '0199f2aa-0000-7000-8000-000000000001' };
const start = (archetype: BrewTimer['archetype'] = 'espresso') => startTimer(archetype, brew, T0);

it('counts from the wall clock, through pauses', () => {
  let timer = start();
  expect(elapsedMs(timer, T0 + 6240)).toBe(6240);
  timer = pauseTimer(timer, T0 + 10_000);
  expect(timer.pausedAt).toBe(T0 + 10_000);
  expect(elapsedMs(timer, T0 + 90_000)).toBe(10_000);
  timer = resumeTimer(timer, T0 + 90_000);
  expect(timer.pausedAt).toBeNull();
  expect(elapsedMs(timer, T0 + 95_500)).toBe(15_500);
  // A device that slept through hours of it.
  expect(elapsedMs(timer, T0 + 90_000 + 14 * HOUR)).toBe(10_000 + 14 * HOUR);
});

it('leaves a timer alone that a change does not fit', () => {
  const running = start();
  expect(resumeTimer(running, T0 + 5)).toBe(running);
  const paused = pauseTimer(running, T0 + 5);
  expect(pauseTimer(paused, T0 + 9)).toBe(paused);
  expect(splitTimer(paused, T0 + 9)).toBe(paused);
  expect(bankTime(paused, T0 + 9)).toBe(paused);
  const filter = start('pour_over');
  expect(splitTimer(filter, T0 + 5)).toBe(filter);
});

it('fills in the fields of its archetype, cut to a tenth as shown', () => {
  const shot = splitTimer(start(), T0 + 6290);
  expect(timedFields(shot)).toEqual({ preInfusionSeconds: 6.2 });
  expect(timedFields(pauseTimer(shot, T0 + 28_490))).toEqual({
    preInfusionSeconds: 6.2,
    brewTimeSeconds: 28.4,
  });
  expect(clockText(28_490)).toBe('28.4');
  const steep = pauseTimer(splitTimer(start('immersion'), T0 + 120_000), T0 + 150_000);
  expect(timedFields(steep)).toEqual({ steepTimeSeconds: 120, brewTimeSeconds: 150 });
  expect(timedFields(pauseTimer(start('stovetop'), T0 + 4000))).toEqual({ brewTimeSeconds: 4 });
});

it('leaves out times that a brew cannot store', () => {
  const late = pauseTimer(splitTimer(start(), T0 + 601_000), T0 + 73 * HOUR);
  expect(timedFields(late)).toEqual({});
});

it('is offered for discarding after a day, and cold brew after three', () => {
  expect(isForgotten(start(), T0 + 24 * HOUR)).toBe(false);
  expect(isForgotten(start(), T0 + 24 * HOUR + 1)).toBe(true);
  expect(isForgotten(start('immersion'), T0 + 72 * HOUR)).toBe(false);
  expect(isForgotten(start('immersion'), T0 + 72 * HOUR + 1)).toBe(true);
  // Paused in time, it is only a brew that was not saved yet.
  expect(isForgotten(pauseTimer(start(), T0 + 9000), T0 + 99 * HOUR)).toBe(false);
});

it('makes up for a clock set back, once, and in every tab alike', () => {
  const timer = start();
  const first = followClock(timer, null, { wall: T0 + 20_000, steady: 500 });
  expect(first.timer).toBe(timer);
  // Two seconds on, the clock says an hour earlier.
  const wall = T0 + 22_000 - HOUR;
  const second = followClock(timer, first.seen, { wall, steady: 2500 });
  expect(elapsedMs(second.timer, wall)).toBe(22_000);
  expect(elapsedMs(second.timer, wall + 1000)).toBe(23_000);
  // Another tab that saw the same finds it made up for.
  const other = followClock(second.timer, first.seen, { wall, steady: 2500 });
  expect(other.timer).toBe(second.timer);
});

it('takes a clock set forward, or a steady one that slept, as time gone by', () => {
  const timer = start();
  const { seen } = followClock(timer, null, { wall: T0 + 1000, steady: 1000 });
  const later = followClock(timer, seen, { wall: T0 + 9 * HOUR, steady: 1100 });
  expect(later.timer).toBe(timer);
  expect(elapsedMs(later.timer, T0 + 9 * HOUR)).toBe(9 * HOUR);
});

it('notices a clock that is set back bit by bit', () => {
  let timer = start();
  let seen: Parameters<typeof followClock>[1] = null;
  let wall = T0;
  let steady = 0;
  for (let second = 0; second < 60; second++) {
    ({ timer, seen } = followClock(timer, seen, { wall, steady }));
    wall += 900;
    steady += 1000;
  }
  expect(elapsedMs(timer, wall)).toBeGreaterThan(59_600);
});

it('does not take a pause in another tab for a clock set back', () => {
  const timer = start();
  const { seen } = followClock(timer, null, { wall: T0 + 10_000, steady: 10_000 });
  const resumed = resumeTimer(pauseTimer(timer, T0 + 11_000), T0 + 60_000);
  const after = followClock(resumed, seen, { wall: T0 + 61_000, steady: 61_000 });
  expect(after.timer).toBe(resumed);
  expect(elapsedMs(after.timer, T0 + 61_000)).toBe(12_000);
});

it('keeps what was timed when the clock was set back while the page was closed', () => {
  const left = bankTime(start(), T0 + 30_000);
  expect(elapsedMs(left, T0 + 31_000)).toBe(31_000);
  expect(elapsedMs(left, T0 - HOUR)).toBe(30_000);
});

it('writes a time for the eye, the dock and the ear', () => {
  expect([0, 999, 59_999, 60_000, 185_290, HOUR, 71 * HOUR + 61_000].map(clockText)).toEqual([
    '0.0',
    '0.9',
    '59.9',
    '1:00.0',
    '3:05.2',
    '1:00:00',
    '71:01:01',
  ]);
  expect([999, 28_400, 185_290, 12 * HOUR + 240_000].map(shortClockText)).toEqual([
    '0:00',
    '0:28',
    '3:05',
    '12 h 04',
  ]);
  expect(spokenTime(28_490)).toBe('28.4 seconds');
  expect(spokenTime(61_000)).toBe('1 minute 1.0 seconds');
  expect(spokenTime(2 * HOUR + 5000)).toBe('2 hours 5 seconds');
});
