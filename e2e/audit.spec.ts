import { DESKTOP, DUO, DUO_BETWEEN, FOLD } from './devices';
import { expect, test } from './fixtures';
import { PAGES, prepare } from './pages';
import { lowContrast, watchFrames } from './paint';

// Every page in light and dark, as painted: whether all of it can be read, and whether nothing
// flashes as it opens and as the phone folds. The pages are in `pages.ts`.

const SIZES = {
  'duo folded': DUO.folded,
  'duo folded sideways': DUO.foldedSideways,
  'duo unfolded': DUO.unfolded,
  'fold folded': FOLD.folded,
  'fold unfolded': FOLD.unfolded,
  desktop: DESKTOP,
};
const SCHEMES = ['light', 'dark'] as const;

test.describe('can be read, as painted', () => {
  test.describe.configure({ mode: 'parallel' });
  for (const audited of PAGES)
    test(audited.name, async ({ page }, info) => {
      const openPage = await prepare(page, audited);
      await openPage();
      // A phone's own page, with its touch styles, and every size on a computer.
      const own = page.viewportSize() ?? DESKTOP;
      const sizes = info.project.use.isMobile ? { phone: own } : SIZES;
      const problems: string[] = [];
      for (const [size, viewport] of Object.entries(sizes)) {
        await page.setViewportSize(viewport);
        // Longer than a fold takes to settle.
        await page.waitForTimeout(250);
        for (const scheme of SCHEMES) {
          await page.emulateMedia({ colorScheme: scheme });
          await page.evaluate(() => window.scrollTo(0, 0));
          const found = await lowContrast(page);
          problems.push(...found.map((problem) => `${size}, ${scheme}: ${problem}`));
        }
      }
      expect(problems).toEqual([]);
    });
});

test.describe('opens and folds without a wrong frame', () => {
  test.describe.configure({ mode: 'parallel' });
  for (const audited of PAGES)
    test(audited.name, async ({ page, browserName }, info) => {
      test.skip(browserName !== 'chromium', 'Records frames through Chromium’s own protocol');
      test.skip(!!info.project.use.isMobile, 'Sets its own sizes, so once is enough');
      const openPage = await prepare(page, audited);
      for (const scheme of SCHEMES) {
        // The device's own scheme is the other one, which is what a flash would show.
        await page.emulateMedia({ colorScheme: scheme === 'dark' ? 'light' : 'dark' });
        await page.evaluate(
          (theme) => localStorage.setItem('dial-theme', JSON.stringify(theme)),
          scheme,
        );
        await page.setViewportSize(DUO.folded);
        // Once before, so that the page it is recorded from has the scheme too.
        await openPage();
        const stop = await watchFrames(page, scheme);
        await openPage();
        for (const size of [DUO_BETWEEN, DUO.unfolded, DUO_BETWEEN, DUO.folded]) {
          await page.setViewportSize(size);
          await page.waitForTimeout(size === DUO_BETWEEN ? 60 : 400);
        }
        const { wrong, count } = await stop();
        expect(wrong, `${scheme}, ${count} frames`).toEqual([]);
        expect(count).toBeGreaterThan(3);
      }
    });
});
