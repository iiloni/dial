import type { BrowserContext, Page } from './fixtures';

/**
 * Has pages that open from now on take this for the time, whenever they ask. What the page sets as
 * `Date.now` later goes for `new Date()` too.
 *
 * Not Playwright's `clock`: that has its own `performance.now()` as well, which runs since the context
 * was made and not since the page was opened. Animations go by it, and in a second tab start minutes late.
 */
export const setDate = (target: BrowserContext | Page, time: string) =>
  target.addInitScript((now) => {
    Date.now = () => now;
    window.Date = new Proxy(Date, {
      construct: (RealDate, args, newTarget) =>
        Reflect.construct(RealDate, args.length > 0 ? args : [RealDate.now()], newTarget),
    });
  }, Date.parse(time));
