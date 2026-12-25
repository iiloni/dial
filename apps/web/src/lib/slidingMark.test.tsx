import { act, render } from '@testing-library/react';
import { MotionGlobalConfig, type MotionValue } from 'motion/react';
import { useRef } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useSlidingMark } from './slidingMark';

// jsdom lays nothing out, so each segment is as wide as `widths` says.
let widths: number[] = [];
let observed: Element[] = [];
let report = () => {};
let mark: { x: MotionValue<number>; width: MotionValue<number> };

beforeEach(() => {
  MotionGlobalConfig.skipAnimations = true;
  observed = [];
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn() });
  const at = (element: HTMLElement) => Number(element.dataset.segment);
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return widths[at(this)] ?? 0;
  });
  vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return widths.slice(0, at(this)).reduce((sum, width) => sum + width, 0);
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        report = callback;
      }
      observe(element: Element) {
        observed.push(element);
      }
      disconnect() {
        observed = [];
      }
    },
  );
});
afterEach(() => {
  MotionGlobalConfig.skipAnimations = false;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function Row({ chosen, count }: { chosen: number; count: number }) {
  const row = useRef<HTMLDivElement>(null);
  mark = useSlidingMark(row, chosen, count);
  return (
    <div ref={row}>
      {[...Array(count).keys()].map((at) => (
        <button key={at} type="button" data-segment={at} />
      ))}
    </div>
  );
}
const at = () => [mark.x.get(), mark.width.get()];

it('starts under the chosen one', () => {
  widths = [80, 60, 50];
  render(<Row chosen={1} count={3} />);
  expect(at()).toEqual([80, 60]);
});

it('follows a button that a loaded font made wider, in a row as wide as before', () => {
  widths = [80, 60, 50];
  render(<Row chosen={1} count={3} />);
  expect(observed.filter((element) => element.matches('[data-segment]'))).toHaveLength(3);
  widths = [90, 66, 50];
  act(() => report());
  expect(at()).toEqual([90, 66]);
});

it('follows its button when a choice comes or goes', () => {
  widths = [80, 60];
  const { rerender } = render(<Row chosen={1} count={2} />);
  widths = [50, 40, 30];
  rerender(<Row chosen={1} count={3} />);
  expect(observed.filter((element) => element.matches('[data-segment]'))).toHaveLength(3);
  act(() => report());
  expect(at()).toEqual([50, 40]);
});
