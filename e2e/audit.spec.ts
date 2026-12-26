import { DESKTOP, DUO, DUO_BETWEEN, FOLD } from './devices';
import { expect, test } from './fixtures';
import { PAGES, prepare } from './pages';
import { lowContrast, watchFrames } from './paint';
import { resizeTo } from './sizes';

// Every page in light and dark, as painted: whether all of it can be read, and whether nothing
// flashes as it opens and as the phone folds. The pages are in `pages.ts`.

/** Those with the dock at the side come first: each time it changes places takes most of a second. */
const SIZES = {
  desktop: DESKTOP,
  'duo folded sideways': DUO.foldedSideways,
  'duo unfolded': DUO.unfolded,
  'fold unfolded': FOLD.unfolded,
  'fold folded': FOLD.folded,
  'duo folded': DUO.folded,
};
const SCHEMES = ['light', 'dark'] as const;

test.describe('can be read, as painted', () => {
  test.describe.configure({ mode: 'parallel' });
  for (const audited of PAGES)
    test(audited.name, async ({ browser }, info) => {
      const { page, openPage, close } = await prepare(browser, audited);
      await openPage();
      // A phone's own page, with its touch styles, and every size on a computer.
      const own = page.viewportSize() ?? DESKTOP;
      const sizes = info.project.use.isMobile ? { phone: own } : SIZES;
      const problems: string[] = [];
      for (const [size, viewport] of Object.entries(sizes)) {
        await resizeTo(page, viewport);
        for (const scheme of SCHEMES) {
          await page.emulateMedia({ colorScheme: scheme });
          await page.evaluate(() => window.scrollTo(0, 0));
          const found = await lowContrast(page);
          problems.push(...found.map((problem) => `${size}, ${scheme}: ${problem}`));
        }
      }
      expect(problems).toEqual([]);
      await close();
    });
});

test.describe('opens and folds without a wrong frame', () => {
  test.describe.configure({ mode: 'parallel' });
  for (const audited of PAGES)
    test(audited.name, async ({ browser, browserName }, info) => {
      test.skip(browserName !== 'chromium', 'Records frames through Chromium’s own protocol');
      test.skip(!!info.project.use.isMobile, 'Sets its own sizes, so once is enough');
      const { page, openPage, close } = await prepare(browser, audited);
      for (const scheme of SCHEMES) {
        // The device's own scheme is the other one, which is what a flash would show.
        await page.emulateMedia({ colorScheme: scheme === 'dark' ? 'light' : 'dark' });
        // As each page starts, since a new tab has no storage yet. The last one added wins.
        await page.addInitScript(
          (theme) => localStorage.setItem('dial-theme', JSON.stringify(theme)),
          scheme,
        );
        await page.setViewportSize(DUO.folded);
        // Once before, so that the page it is recorded from has the scheme too.
        await openPage();
        const stop = await watchFrames(page, scheme);
        await openPage({ watched: true });
        for (const size of [DUO_BETWEEN, DUO.unfolded, DUO_BETWEEN, DUO.folded]) {
          await page.setViewportSize(size);
          // Time and not rest: what is looked at is the way there, and sizes that come before it is over.
          await page.waitForTimeout(size === DUO_BETWEEN ? 60 : 400);
        }
        const { wrong, count } = await stop();
        expect(wrong, `${scheme}, ${count} frames`).toEqual([]);
        expect(count).toBeGreaterThan(3);
      }
      // The next test has the same storage.
      await page.evaluate(() => localStorage.removeItem('dial-theme'));
      await close();
    });
});
