import { afterEach, describe, expect, it, vi } from 'vitest';
import { layoutMode } from './layout';
import { pageTransition } from './pageTransition';

const at = (pathname: string) => ({ pathname });

function prefersReducedMotion(reduce: boolean) {
  window.matchMedia = vi.fn().mockReturnValue({ matches: reduce });
}

afterEach(() => layoutMode.set({ split: false, side: false, short: false }));

describe('pageTransition', () => {
  it('leaves moving between the main pages to the pager', () => {
    prefersReducedMotion(false);
    expect(pageTransition(at('/'), at('/cellar'))).toBe(false);
    expect(pageTransition(at('/insights'), at('/'))).toBe(false);
  });

  it('cross-fades between the main pages with reduced motion, which the pager does not slide', () => {
    prefersReducedMotion(true);
    expect(pageTransition(at('/'), at('/insights'))).toEqual(['forward']);
    expect(pageTransition(at('/cellar'), at('/'))).toEqual(['back']);
  });

  it('slides the brew page and Settings in from the right, and back out', () => {
    prefersReducedMotion(false);
    expect(pageTransition(at('/insights'), at('/brew'))).toEqual(['forward']);
    expect(pageTransition(at('/brew'), at('/'))).toEqual(['back']);
    expect(pageTransition(at('/brew'), at('/settings/appearance'))).toEqual(['forward']);
    expect(pageTransition(at('/settings/appearance/'), at('/insights'))).toEqual(['back']);
    expect(pageTransition(at('/settings/appearance'), at('/settings/admin/users'))).toEqual([
      'forward',
    ]);
  });

  it('keeps a list of settings pages still, changing only the page beside it', () => {
    prefersReducedMotion(false);
    layoutMode.set({ split: true, side: true, short: false });
    expect(pageTransition(at('/settings/appearance'), at('/settings/admin/users'))).toBe(false);
    expect(pageTransition(at('/'), at('/settings/appearance'))).toEqual(['forward']);
    expect(pageTransition(at('/settings/appearance'), at('/cellar'))).toEqual(['back']);
  });

  it('changes in place for a first load, a redirect or the same page', () => {
    prefersReducedMotion(false);
    expect(pageTransition(undefined, at('/'))).toBe(false);
    expect(pageTransition(at('/'), at('/settings'))).toBe(false);
    expect(pageTransition(at('/brew'), at('/brew'))).toBe(false);
    expect(pageTransition(at('/login'), at('/'))).toBe(false);
  });
});
