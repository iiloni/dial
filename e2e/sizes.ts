import { PAGE_SIZES, type PageSize } from './devices';
import { expect, type Page, test } from './fixtures';

const SIZES = Object.entries(PAGE_SIZES);
/** In parts that run side by side: all of them in one test come close to its time limit. */
const PARTS = [
  ['an iPhone Duo', SIZES.filter(([name]) => name.startsWith('duo'))],
  ['a Z Fold', SIZES.filter(([name]) => name.startsWith('fold'))],
  ['the rest', SIZES.filter(([name]) => !/^(duo|fold)/.test(name))],
] as const;

/**
 * Waits until nothing on the page moves, fades or changes places, but for what turns for ever. Looks
 * at frames and not at a clock, so a busy machine gets the time it needs.
 */
export const standsStill = (page: Page) =>
  page.evaluate(async () => {
    const { layoutSettling } = await import(/* @vite-ignore */ '/src/lib/layout.ts');
    const until = performance.now() + 20_000;
    /** Where everything is, but for what turns for ever, or null while something moves or fades. */
    const look = () => {
      const animations = document.getAnimations().map(({ effect }) => effect as KeyframeEffect);
      const endless = animations.filter(
        (each) => each.getComputedTiming().endTime === Number.POSITIVE_INFINITY,
      );
      if (layoutSettling() || animations.length > endless.length) return null;
      const turning = endless.map(({ target }) => target);
      return [...document.body.querySelectorAll('*')]
        .filter((each) => !each.closest('svg') && !turning.some((one) => one?.contains(each)))
        .map((each) => {
          const { x, y, width, height } = each.getBoundingClientRect();
          return [x, y, width, height, getComputedStyle(each).opacity].join();
        })
        .join(' ');
    };
    // Motion takes a frame or two to move or fade what was just drawn, so one look is not enough.
    for (let last = look(), still = 0; still < 4; ) {
      if (performance.now() > until) throw new Error('The page never came to rest');
      await new Promise(requestAnimationFrame);
      const now = look();
      still = now !== null && now === last ? still + 1 : 0;
      last = now;
    }
  });

/**
 * Folds or resizes the page, and waits until its layout has followed and stands still. No time is
 * long enough for that: on a busy machine the page can hear of its new size, and draw the other dock,
 * a second later. `atRest` alone doesn't see it either, since until then nothing moves.
 */
export async function resizeTo(page: Page, size: PageSize) {
  await page.setViewportSize(size);
  await page.evaluate(async ({ width, height }) => {
    const until = performance.now() + 20_000;
    const frame = async () => {
      if (performance.now() > until) throw new Error('The page never had its new size');
      await new Promise(requestAnimationFrame);
    };
    while (!matchMedia(`(width: ${width}px) and (height: ${height}px)`).matches) await frame();
    // The next frame tells the page of it, and the layout waits for the size to rest from there.
    await frame();
    await frame();
  }, size);
  await standsStill(page);
}

/**
 * Tests that something is in reach at every size of `devices.ts`, without a page that scrolls
 * sideways. `open` signs up and makes what is looked at, once for each part, and `check` runs at
 * each size and leaves the page as it found it. Motion is reduced unless `motion` keeps it.
 */
export function testEverySize(
  what: string,
  {
    open,
    check,
    motion = false,
  }: {
    open: (page: Page) => Promise<void>;
    check: (page: Page) => Promise<void>;
    motion?: boolean;
  },
) {
  test.describe(`${what} in reach at every size`, () => {
    test.describe.configure({ mode: 'parallel' });
    for (const [part, sizes] of PARTS)
      test(`of ${part}`, async ({ page }) => {
        test.skip(!!test.info().project.use.isMobile, 'Sets its own sizes, so once is enough');
        if (!motion) await page.emulateMedia({ reducedMotion: 'reduce' });
        await open(page);
        for (const [name, size] of sizes)
          await test.step(`${name}, ${size.width} × ${size.height}`, async () => {
            await resizeTo(page, size);
            const sideways = await page.evaluate(
              () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
            );
            expect(sideways).toBe(0);
            await check(page);
          });
      });
  });
}
