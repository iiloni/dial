import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DESKTOP, DUO, DUO_APP, DUO_BETWEEN, FOLD, type PageSize } from '../../../../e2e/devices';
import {
  layoutFor,
  layoutMode,
  onBeforeLayoutChange,
  pageMeasure,
  sizeWithoutKeyboard,
  updateLayout,
  useLayoutWatcher,
} from './layout';

describe('layoutFor', () => {
  it.each<[string, PageSize, string]>([
    ['a folded Duo', DUO.folded, 'short'],
    ['a folded Duo on its side', DUO.foldedSideways, 'side short'],
    ['an unfolded Duo', DUO.unfolded, 'split'],
    ['an unfolded Duo on its side', DUO.unfoldedSideways, 'split side short'],
    ['half an unfolded Duo', DUO.half, 'short'],
    ['a folded Duo’s whole screen', DUO_APP.folded, ''],
    ['an unfolded Duo’s whole screen', DUO_APP.unfolded, 'split'],
    ['a folded Z Fold', FOLD.folded, ''],
    ['a folded Z Fold on its side', FOLD.foldedSideways, 'side short'],
    ['an unfolded Z Fold', FOLD.unfolded, 'split'],
    ['an unfolded Z Fold on its side', FOLD.unfoldedSideways, 'split side'],
    ['half an unfolded Z Fold', FOLD.half, ''],
    ['a desktop', DESKTOP, 'split side'],
    ['the least that splits', { width: 644, height: 480 }, 'split short'],
    ['a little less', { width: 643, height: 480 }, 'short'],
  ])('lays out %s', (_name, size, expected) => {
    const layout = layoutFor(size);
    const on = (['split', 'side', 'short'] as const).filter((each) => layout[each]);
    expect(on.join(' ')).toBe(expected);
  });

  it('counts the height the system’s bars leave', () => {
    expect(layoutFor(DUO_APP.folded, 0).short).toBe(false);
    expect(layoutFor(DUO_APP.folded, 60).short).toBe(true);
  });

  it('asks for more room at a large font size', () => {
    expect(layoutFor(FOLD.unfoldedSideways, 0, 24)).toEqual({
      split: false,
      side: false,
      short: true,
    });
    expect(layoutFor(DESKTOP, 0, 24).split).toBe(true);
  });

  it('asks for less more where Android enlarges the text alone', () => {
    // 1.3 times is common, and leaves an unfolded Z Fold its two panes.
    expect(layoutFor(FOLD.unfolded, 60, 16, 1.3)).toEqual({
      split: true,
      side: false,
      short: false,
    });
    expect(layoutFor(FOLD.folded, 60, 16, 1.3).short).toBe(false);
    expect(layoutFor(FOLD.unfolded, 60, 16, 2)).toEqual({ split: false, side: false, short: true });
    // The dock goes by a breakpoint of the styles, which text zoom does not move.
    expect(layoutFor(FOLD.unfoldedSideways, 0, 16, 2).side).toBe(true);
  });
});

describe('sizeWithoutKeyboard', () => {
  const full = { width: 669, height: 867 };

  it('keeps the height of a page that a keyboard makes shorter', () => {
    const page = { width: 669, height: 430 };
    expect(sizeWithoutKeyboard({ page: full, full }, page, true)).toEqual(full);
    // With nothing to type in, it is the page that became short.
    expect(sizeWithoutKeyboard({ page: full, full }, page, false)).toEqual(page);
  });

  it('gives a page folded with the keyboard up the height the keyboard takes', () => {
    const up = { page: { width: 669, height: 567 }, full };
    expect(sizeWithoutKeyboard(up, { width: 382, height: 280 }, true)).toEqual({
      width: 382,
      height: 580,
    });
  });
});

describe('the layout in use', () => {
  function resize({ width, height }: PageSize) {
    vi.stubGlobal('innerWidth', width);
    vi.stubGlobal('innerHeight', height);
    updateLayout();
  }
  beforeEach(() => resize(DUO.unfolded));
  afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  it('follows a fold, telling what listens before anything changes', () => {
    const seen: boolean[] = [];
    const stop = onBeforeLayoutChange(() => seen.push(layoutMode.get().split));
    resize(DUO.folded);
    expect(layoutMode.get()).toEqual({ split: false, side: false, short: true });
    expect(document.documentElement).toHaveAttribute('data-short');
    // Another size with the same layout is no change.
    resize(DUO.half);
    resize(DUO.unfolded);
    expect(document.documentElement).not.toHaveAttribute('data-short');
    expect(seen).toEqual([true, false]);
    stop();
  });

  it('follows another font size, which changes no window', () => {
    let resized = () => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    vi.useFakeTimers();
    const { unmount } = renderHook(() => useLayoutWatcher());
    expect(layoutMode.get().split).toBe(true);
    document.documentElement.style.fontSize = '26px';
    resized();
    vi.advanceTimersByTime(200);
    expect(pageMeasure.get()).toEqual({ width: DUO.unfolded.width, rem: 26, zoom: 1 });
    expect(layoutMode.get().split).toBe(false);
    document.documentElement.style.fontSize = '';
    unmount();
    vi.useRealTimers();
  });

  it('does not take the keyboard for a fold', () => {
    const field = document.body.appendChild(document.createElement('input'));
    field.focus();
    resize({ ...DUO.unfolded, height: 420 });
    expect(layoutMode.get().split).toBe(true);
    // Folded with the keyboard up, then put away.
    resize({ width: DUO.folded.width, height: 300 });
    expect(layoutMode.get().split).toBe(false);
    field.blur();
    resize(DUO.unfolded);
    expect(layoutMode.get()).toEqual({ split: true, side: false, short: false });
    expect(layoutMode.get().side).toBe(false);
    resize(DUO_BETWEEN);
    expect(layoutMode.get().split).toBe(false);
  });
});
