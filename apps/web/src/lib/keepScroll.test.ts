import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { followScroll } from './keepScroll';
import { updateLayout, useLayoutWatcher } from './layout';

let root: HTMLElement;
let list: HTMLElement;
let room: number;

beforeEach(() => {
  vi.useFakeTimers();
  renderHook(() => useLayoutWatcher());
  root = document.createElement('div');
  list = root.appendChild(document.createElement('div'));
  // jsdom lays nothing out. This is a box with `room` to scroll, which moves it when it runs out.
  room = 1400;
  Object.defineProperty(list, 'clientHeight', { value: 400 });
  Object.defineProperty(list, 'scrollHeight', { get: () => 400 + room });
  list.scrollTo = vi.fn();
});
afterEach(() => vi.useRealTimers());

function scroll(top: number) {
  list.scrollTop = top;
  list.dispatchEvent(new Event('scroll'));
}
const back = () => vi.mocked(list.scrollTo).mock.lastCall?.[0];

it('puts back what a size on the way of a fold cut', () => {
  const { restore } = followScroll(root);
  scroll(1200);
  window.dispatchEvent(new Event('resize'));
  room = 1145;
  scroll(1145);
  updateLayout();
  restore();
  expect(back()).toEqual({ top: 1200, left: 0, behavior: 'instant' });
});

it('keeps the end when that is where someone scrolled, and what they scroll on the way', () => {
  const { restore } = followScroll(root);
  scroll(1400);
  restore();
  expect(back()).toMatchObject({ top: 1400 });
  window.dispatchEvent(new Event('resize'));
  scroll(900);
  restore();
  expect(back()).toMatchObject({ top: 900 });
});

it('leaves alone what is gone, and stops when told', () => {
  const { restore, stop } = followScroll(root);
  scroll(300);
  stop();
  scroll(500);
  restore();
  expect(back()).toMatchObject({ top: 300 });
  vi.mocked(list.scrollTo).mockClear();
  list.remove();
  restore();
  expect(list.scrollTo).not.toHaveBeenCalled();
});
