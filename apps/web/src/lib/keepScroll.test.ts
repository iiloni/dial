import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { followScroll } from './keepScroll';
import { updateLayout, useLayoutWatcher } from './layout';

// jsdom lays nothing out: these are rows under each other in a list 300 px tall.
let root: HTMLElement;
let list: HTMLElement;
let heights: number[];

const box = (top: number, height: number) => ({ top, height, bottom: top + height }) as DOMRect;

beforeEach(() => {
  vi.useFakeTimers();
  renderHook(() => useLayoutWatcher());
  heights = [200, 400, 400, 400];
  root = document.createElement('div');
  list = root.appendChild(document.createElement('div'));
  list.getBoundingClientRect = () => box(50, 300);
  list.scrollTo = ((to: ScrollToOptions) => {
    list.scrollTop = to.top ?? 0;
  }) as typeof list.scrollTo;
  heights.forEach((_, at) => {
    const row = list.appendChild(document.createElement('p'));
    row.getBoundingClientRect = () => {
      const above = heights.slice(0, at).reduce((sum, height) => sum + height, 0);
      return box(50 + above - list.scrollTop, heights[at] ?? 0);
    };
  });
});
afterEach(() => vi.useRealTimers());

function scroll(top: number) {
  list.scrollTop = top;
  list.dispatchEvent(new Event('scroll'));
}

it('puts back what was in sight, wherever the new width has moved it', () => {
  const { restore } = followScroll(root);
  scroll(700);
  // Its first row wraps to more lines in a narrow pane.
  heights[0] = 384;
  list.scrollTop = 0;
  restore();
  expect(list.scrollTop).toBe(884);
});

it('follows a width that comes a frame late', () => {
  const { restore } = followScroll(root);
  scroll(700);
  heights[0] = 384;
  restore();
  heights[0] = 250;
  act(() => vi.advanceTimersToNextFrame());
  expect(list.scrollTop).toBe(750);
});

it('leaves out what the sizes on the way of a fold do to the scroll', () => {
  const { restore } = followScroll(root);
  scroll(1000);
  window.dispatchEvent(new Event('resize'));
  scroll(640);
  updateLayout();
  restore();
  expect(list.scrollTop).toBe(1000);
  // At rest again, scrolling counts.
  scroll(300);
  list.scrollTop = 0;
  restore();
  expect(list.scrollTop).toBe(300);
});

it('stays at the top, and goes by pixels when what was in sight is gone', () => {
  const { restore } = followScroll(root);
  scroll(0);
  heights[0] = 384;
  restore();
  expect(list.scrollTop).toBe(0);
  scroll(500);
  list.children[1]?.remove();
  list.scrollTop = 0;
  restore();
  expect(list.scrollTop).toBe(500);
});

it('leaves alone a list that is gone, and stops when told', () => {
  const { restore, stop } = followScroll(root);
  scroll(300);
  stop();
  scroll(500);
  restore();
  expect(list.scrollTop).toBe(300);
  list.scrollTop = 7;
  list.remove();
  restore();
  expect(list.scrollTop).toBe(7);
});
