import type { Bag, BrewLog, BurrZeroEvent, Grinder } from '@dial/shared';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { DriftView, Mark } from '@/lib/driftView';
import { chartLayout } from './chartLayout';
import { DriftChart } from './DriftChart';
import { placedMarks, REACH, readingsNear, readingsOf } from './readings';

const grinder = { scaleStep: 0.1, scaleDirection: 'lower_is_finer' } as Grinder;
const higher = { ...grinder, scaleDirection: 'higher_is_finer' } as Grinder;
const bag = { id: 'bag', roastDate: '2026-11-01' } as Bag;
const mark = (key: string, age: number, adjusted: number, raw = adjusted): Mark => ({
  key,
  age,
  adjusted,
  raw,
  baseline: 0,
  bag,
  brew: {
    id: key,
    archetype: 'espresso',
    doseGrams: 18,
    yieldGrams: 36,
    waterWeightGrams: null,
    brewTimeSeconds: 28,
    steepTimeSeconds: null,
    brewedAt: '2026-11-13T12:00:00.000Z',
    tasteBucket: 'balanced',
    slowFed: false,
    groundFrozen: false,
  } as BrewLog,
});
const event = {
  key: 'moved',
  bag,
  age: 14,
  event: {
    id: 'moved',
    eventType: 'adjust_zero',
    zeroOffsetDelta: -0.2,
    occurredAt: '2026-11-15T12:00:00.000Z',
    note: null,
  } as BurrZeroEvent,
};
const viewOf = (marks: Mark[], events: DriftView['events'] = []): DriftView => ({
  marks,
  events,
  lines: [],
  baselines: [0],
  baseline: 0,
  hasBothFeedings: false,
  feeding: 'normal',
  frozenCount: 0,
  bags: [],
  bagId: null,
});
const size = { width: 320, height: 272, text: 16 };

describe('the layout', () => {
  it('has finer at the top, whichever way the scale goes', () => {
    const view = viewOf([mark('a', 8, 4), mark('b', 20, 5)]);
    const lower = chartLayout(view, grinder, size);
    expect(lower.y(4)).toBeLessThan(lower.y(5));
    const upper = chartLayout(view, higher, size);
    expect(upper.y(5)).toBeLessThan(upper.y(4));
  });

  it('keeps every mark and value inside the plot, for one brew too', () => {
    const cases = [
      [mark('a', 0.1, 4)],
      [mark('a', 8, 4), mark('b', 8, 4)],
      [mark('a', 3, 0), mark('b', 400, 9000)],
    ];
    for (const marks of cases)
      for (const each of [grinder, higher]) {
        const { plot, x, y, xTicks, yTicks } = chartLayout(viewOf(marks), each, size);
        for (const { age, adjusted } of marks) {
          expect(x(age)).toBeGreaterThanOrEqual(plot.left);
          expect(x(age)).toBeLessThanOrEqual(plot.right);
          expect(y(adjusted)).toBeGreaterThan(plot.top);
          expect(y(adjusted)).toBeLessThan(plot.bottom);
        }
        expect(xTicks.length).toBeGreaterThan(0);
        expect(yTicks.length).toBeGreaterThan(0);
        for (const { at } of yTicks) {
          expect(at).toBeGreaterThanOrEqual(plot.top);
          expect(at).toBeLessThanOrEqual(plot.bottom);
        }
        // No value twice, which rounding would do to a small range.
        expect(new Set(yTicks.map(({ label }) => label)).size).toBe(yTicks.length);
      }
  });
});

describe('what is near', () => {
  const view = viewOf([mark('a', 8, 4), mark('b', 8, 4), mark('c', 20, 5)], [event]);
  const layout = chartLayout(view, grinder, size);
  const readings = readingsOf(view, layout);

  it('shows marks of one spot side by side, at the same grind', () => {
    const [a, b] = placedMarks(view.marks, layout);
    expect(a?.x).not.toBe(b?.x);
    expect(a?.y).toBe(b?.y);
  });

  it('finds all of a spot from a finger away, and none from further', () => {
    const at = { x: layout.x(8) + 15, y: layout.y(4) + 12 };
    const keys = readingsNear(readings, at, REACH.touch).map(({ key }) => key);
    expect(keys.sort()).toEqual(['a', 'b']);
    expect(readingsNear(readings, at, REACH.mouse)).toEqual([]);
  });

  it('finds an event anywhere along its line, but after a mark on it', () => {
    const middle = { x: layout.x(14) + 5, y: (layout.plot.top + layout.plot.bottom) / 2 };
    expect(readingsNear(readings, middle, REACH.touch)[0]?.key).toBe('moved');
  });
});

describe('reading it', () => {
  function show(marks: Mark[], events?: DriftView['events']) {
    render(
      <DriftChart
        view={viewOf(marks, events)}
        grinder={grinder}
        swaps={[]}
        bagNames={new Map([['bag', 'Roasted Nov 1']])}
        label="Grind of Kenya"
        dates={{ zone: 'UTC', today: '2026-12-01' }}
      />,
    );
    const slider = screen.getByRole('slider', { name: 'Brews by age' });
    const press = (key: string) => {
      fireEvent.keyDown(slider, { key });
      return slider.getAttribute('aria-valuetext');
    };
    const area = document.querySelector('[data-part=readout]') as HTMLElement;
    const reading = () => document.querySelector('[data-part=reading]')?.textContent ?? null;
    return { slider, press, area, reading };
  }

  it('goes through everything by age with the arrow keys, and Escape ends it', () => {
    const { slider, press, reading } = show(
      [mark('late', 20, 5), mark('early', 12.5, 4.1, 4.3)],
      [event],
    );
    expect(slider).toHaveAttribute('aria-valuemax', '3');
    expect(press('ArrowRight')).toBe(
      '4.1 (logged as 4.3) · Balanced, 18 g → 36 g · 28 s, Nov 13 · 12.5 days, Roasted Nov 1',
    );
    expect(press('ArrowRight')).toBe('Zero point moved by -0.2, Nov 15 · 14.0 days, Roasted Nov 1');
    expect(press('End')).toMatch(/^5 · Balanced/);
    expect(press('ArrowRight')).toMatch(/^5 · Balanced/);
    // Back in the browser, not here.
    expect(fireEvent.keyDown(slider, { key: 'ArrowLeft', altKey: true })).toBe(true);
    expect(slider).toHaveAttribute('aria-valuenow', '3');
    expect(press('Home')).toMatch(/^4.1/);
    press('Escape');
    expect(reading()).toBeNull();
  });

  it('gives each mark of one spot its turn as it is tapped again', () => {
    const { area, reading } = show([mark('a', 12, 4), mark('b', 12, 5, 6), mark('c', 12, 5, 7)]);
    const layout = chartLayout(
      viewOf([mark('a', 12, 4), mark('b', 12, 5), mark('c', 12, 5)]),
      grinder,
      // As tall as on a desktop, which is what the test's window is.
      { ...size, height: 368 },
    );
    const tap = (dx = 0) => {
      const at = { clientX: layout.x(12) + dx, clientY: layout.y(5) };
      fireEvent.pointerDown(area, { pointerType: 'touch', ...at });
      fireEvent.click(area, at);
      return reading();
    };
    const first = tap();
    expect(first).toContain('1 of 2 here');
    const second = tap(4);
    expect(second).toContain('2 of 2 here');
    expect(
      new Set([first, second].map((text) => /logged as (\d)/.exec(text ?? '')?.[1])).size,
    ).toBe(2);
    expect(tap()).toBe(first);
    fireEvent.pointerDown(document.body);
    expect(reading()).toBeNull();
  });

  it('has every brew in a table, by age', () => {
    show([mark('late', 20, 5), mark('early', 12.5, 4.1, 4.3)], [event]);
    const table = screen.getByRole('table', { name: 'Brews on show, by age' });
    const [, first, second] = within(table).getAllByRole('row');
    expect(first).toHaveTextContent('12.5 days4.1 (logged as 4.3)Balanced18 g → 36 g · 28 s');
    expect(second).toHaveTextContent('20.0 days5');
    expect(screen.getByRole('table', { name: 'Changes to the grinder' })).toHaveTextContent(
      'Zero point moved by -0.2',
    );
  });
});
