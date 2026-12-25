import { PAGE_SIZES } from './devices';
import { expect, type Page, test } from './fixtures';

const SIZES = Object.entries(PAGE_SIZES);
/** In parts that run side by side: all of them in one test come close to its time limit. */
const PARTS = [
  ['an iPhone Duo', SIZES.filter(([name]) => name.startsWith('duo'))],
  ['a Z Fold', SIZES.filter(([name]) => name.startsWith('fold'))],
  ['the rest', SIZES.filter(([name]) => !/^(duo|fold)/.test(name))],
] as const;

/**
 * Tests that something is in reach at every size of `devices.ts`, without a page that scrolls
 * sideways. `open` signs up and makes what is looked at, once for each part, and `check` runs at
 * each size and leaves the page as it found it.
 */
export function testEverySize(
  what: string,
  { open, check }: { open: (page: Page) => Promise<void>; check: (page: Page) => Promise<void> },
) {
  test.describe(`${what} in reach at every size`, () => {
    test.describe.configure({ mode: 'parallel' });
    for (const [part, sizes] of PARTS)
      test(`of ${part}`, async ({ page }) => {
        test.skip(!!test.info().project.use.isMobile, 'Sets its own sizes, so once is enough');
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await open(page);
        for (const [name, size] of sizes)
          await test.step(`${name}, ${size.width} × ${size.height}`, async () => {
            await page.setViewportSize(size);
            // The layout waits for a fold to rest.
            await page.waitForTimeout(300);
            const sideways = await page.evaluate(
              () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
            );
            expect(sideways).toBe(0);
            await check(page);
          });
      });
  });
}
