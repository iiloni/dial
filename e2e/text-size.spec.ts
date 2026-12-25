import { FOLD, type PageSize } from './devices';
import { expect, type Page, test } from './fixtures';
import { PAGES, prepare } from './pages';
import { zoomText } from './textZoom';

// Every page with the text as large as Android's font size makes it, which leaves the room around
// it as it is: none runs out of its button, over another one or off the page.

/** The font size of the phone Dial is made for, and the largest that Android has. */
const ZOOMS = [1.3, 2];
const SIZES: Record<string, PageSize> = {
  'fold folded': FOLD.folded,
  'fold unfolded': FOLD.unfolded,
  'fold folded sideways': FOLD.foldedSideways,
};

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

test.describe.configure({ mode: 'parallel' });
for (const audited of PAGES)
  test(audited.name, async ({ page }, info) => {
    test.skip(!!info.project.use.isMobile, 'Sets its own sizes, so once is enough');
    const problems: string[] = [];
    let zoomed = page;
    const openPage = await prepare(page, audited);
    for (const zoom of ZOOMS)
      await test.step(`${zoom} times`, async () => {
        // Rewrites the styles as they load, so each size of text has a tab of its own.
        zoomed = await page.context().newPage();
        await zoomed.emulateMedia({ reducedMotion: 'reduce' });
        await zoomText(zoomed, zoom);
        await zoomed.setViewportSize(FOLD.folded);
        await openPage(zoomed);
        for (const [name, size] of Object.entries(SIZES)) {
          await zoomed.setViewportSize(size);
          await zoomed.waitForTimeout(400);
          const shots = process.env.TEXT_SHOTS;
          if (shots)
            await zoomed.screenshot({
              path: `${shots}/${audited.name.replace(/\W+/g, '-')}_${name.replace(/ /g, '-')}_${zoom}.png`,
            });
          problems.push(
            ...(await misplacedText(zoomed)).map((each) => `${zoom}×, ${name}: ${each}`),
          );
        }
        await zoomed.close();
      });
    expect(problems).toEqual([]);
  });
