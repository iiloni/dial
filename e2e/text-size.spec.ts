import { setDate } from './clock';
import { FOLD, type PageSize } from './devices';
import { expect, type Page, test } from './fixtures';
import { type Audited, openPage, PAGES, signInAs } from './pages';
import { resizeTo } from './sizes';
import { setTextZoom, zoomText } from './textZoom';

// Every page with the text as large as Android's font size makes it, which leaves the room around
// it as it is: none runs out of its button, over another one or off the page.

/** The font size of the phone Dial is made for, and the largest that Android has. */
const ZOOMS = [1.3, 2] as const;
const SIZES: Record<string, PageSize> = {
  'fold folded': FOLD.folded,
  'fold unfolded': FOLD.unfolded,
  'fold folded sideways': FOLD.foldedSideways,
};

/**
 * When the pages are looked at, so that a run finds the same at any time of day. On the caffeine
 * chart "Now" has just come close to "Bedtime" then. `caffeine.spec.ts` goes through the other times.
 */
const CLOCK = '2026-12-16T20:08:00Z';

/** Texts that leave the control they are in, lie over another text, or are off the page. */
const misplacedText = (page: Page) =>
  page.evaluate(() => {
    const problems: string[] = [];
    const texts: { text: string; lines: DOMRect[]; layer: Element }[] = [];
    // Cut on purpose, with an ellipsis, or scrolled out of sight.
    const clipper = (node: Element) => {
      for (let at: Element | null = node; at; at = at.parentElement)
        if (
          getComputedStyle(at).overflowX !== 'visible' ||
          getComputedStyle(at).overflowY !== 'visible'
        )
          return at;
      return null;
    };
    const layerOf = (node: Element) => {
      for (let at: Element | null = node; at; at = at.parentElement)
        if (['fixed', 'sticky'].includes(getComputedStyle(at).position)) return at;
      return document.body;
    };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      const parent = node.parentElement;
      if (!text || !parent?.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
        continue;
      if (parent.closest('.sr-only, title, script, style, option')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const box = range.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) continue;
      const clip = clipper(parent)?.getBoundingClientRect();
      if (
        clip &&
        (box.right > clip.right + 1 || box.bottom > clip.bottom + 1 || box.top < clip.top - 1)
      )
        continue;
      const name = `“${text.slice(0, 40)}”`;
      if (box.left < -1 || box.right > document.documentElement.clientWidth + 1)
        problems.push(`${name} is off the page`);
      const control = parent.closest('button, a, [role=button], [role=group]');
      const around = control?.getBoundingClientRect();
      // Half of a line's height around the letters is empty.
      const spare = box.height * 0.2;
      if (
        around &&
        (box.left < around.left - 1 ||
          box.right > around.right + 1 ||
          box.top + spare < around.top - 1 ||
          box.bottom - spare > around.bottom + 1)
      )
        problems.push(`${name} leaves its control`);
      texts.push({ text: name, lines: [...range.getClientRects()], layer: layerOf(parent) });
    }
    for (const [index, a] of texts.entries())
      for (const b of texts.slice(index + 1)) {
        if (a.layer !== b.layer) continue;
        const overlap = a.lines.some((one) =>
          b.lines.some(
            (other) =>
              Math.min(one.right, other.right) - Math.max(one.left, other.left) > 2 &&
              Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top) >
                Math.min(one.height, other.height) * 0.4,
          ),
        );
        if (overlap) problems.push(`${a.text} and ${b.text} overlap`);
      }
    const { scrollWidth, clientWidth } = document.documentElement;
    if (scrollWidth > clientWidth)
      problems.push(`scrolls ${scrollWidth - clientWidth} px sideways`);
    return problems;
  });

/** Pages measured side by side: most of the time goes to waiting for one to come to rest. */
const TABS = 3;

test.describe.configure({ mode: 'parallel' });
for (const [as, pages] of Map.groupBy(PAGES, (page) => page.as ?? 'streamlined'))
  test(`fits, ${as}`, async ({ page }, info) => {
    test.skip(!!info.project.use.isMobile, 'Sets its own sizes, so once is enough');
    test.setTimeout(300_000);
    const problems: string[] = [];
    // Not for an admin's pages, whose ages are of what the server made by its own clock.
    if (as !== 'admin') await setDate(page.context(), CLOCK);
    const account = await signInAs(page, pages[0]?.as);

    async function measure(audited: Audited) {
      const tab = await page.context().newPage();
      await tab.emulateMedia({ reducedMotion: 'reduce' });
      await zoomText(tab, ZOOMS[0]);
      await tab.setViewportSize(FOLD.folded);
      await openPage(tab, audited, account);
      for (const zoom of ZOOMS) {
        await setTextZoom(tab, zoom);
        // The page takes the size in once it rests, as it does a fold. Signing in has no layout to change.
        if (as !== 'nobody')
          await expect(tab.locator('html')).toHaveCSS('--text-zoom', String(zoom));
        for (const [name, size] of Object.entries(SIZES)) {
          await resizeTo(tab, size);
          const found = await misplacedText(tab);
          problems.push(...found.map((each) => `${audited.name}, ${zoom}×, ${name}: ${each}`));
        }
      }
      await tab.close();
    }

    const waiting = pages.filter(({ changes }) => !changes);
    await Promise.all(
      Array.from({ length: TABS }, async () => {
        for (let next = waiting.shift(); next; next = waiting.shift()) await measure(next);
      }),
    );
    for (const last of pages.filter(({ changes }) => changes)) await measure(last);
    expect(problems).toEqual([]);
  });
