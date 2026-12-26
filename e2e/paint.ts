import { writeFile } from 'node:fs/promises';
import { type Page, test } from './fixtures';
import { type Frame, wrongFrames } from './frames';

// What a page really paints. Styles say what a color should be; glass, blurs and opacity decide what
// is behind it, so both audits here read pixels (docs/rules/e2e.md).

/** docs/spec.md, "Accessibility". */
const TEXT = 4.5;
const MARK = 3;

type Ink = {
  /** What it is, for the report. */
  what: string;
  least: number;
  box: { x: number; y: number; width: number; height: number };
  rgba: [number, number, number, number];
};

/** Every line of text, and every icon of a control that can be used, that is in sight now. */
const readInks = (page: Page, least: { text: number; mark: number }) =>
  page.evaluate(({ text, mark }): Ink[] => {
    // Or what lets presses through would not count as lying over anything.
    const presses = document.createElement('style');
    presses.textContent = '* { pointer-events: auto !important }';
    document.head.append(presses);
    const context = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!;
    const rgbaOf = (color: string, element: Element): Ink['rgba'] => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const [r = 0, g = 0, b = 0, a = 0] = context.getImageData(0, 0, 1, 1).data;
      let alpha = a / 255;
      for (let each: Element | null = element; each; each = each.parentElement)
        alpha *= Number(getComputedStyle(each).opacity);
      return [r, g, b, alpha];
    };
    const paints = (element: Element) => {
      const { backgroundColor, backgroundImage, backdropFilter } = getComputedStyle(element);
      return (
        !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(backgroundColor) ||
        backgroundImage !== 'none' ||
        (backdropFilter ?? 'none') !== 'none'
      );
    };
    /** The part of it that no edge cuts off, or null when it is not in sight. */
    const inSight = (box: DOMRect, element: Element) => {
      let { left, top, right, bottom } = box;
      const cut = (edge: { left: number; top: number; right: number; bottom: number }) => {
        left = Math.max(left, edge.left);
        top = Math.max(top, edge.top);
        right = Math.min(right, edge.right);
        bottom = Math.min(bottom, edge.bottom);
      };
      cut({ left: 0, top: 0, right: innerWidth, bottom: innerHeight });
      for (let each: Element | null = element; each; each = each.parentElement)
        if (each !== document.body && getComputedStyle(each).overflow !== 'visible')
          cut(each.getBoundingClientRect());
      // What an edge cuts through has its turn after the next scroll.
      if (right - left < 3 || bottom - top < Math.max(3, box.height * 0.9)) return null;
      // So does what a floating part lies over, or fades.
      for (const y of [top + 1, (top + bottom) / 2, bottom - 1])
        for (const hit of document.elementsFromPoint((left + right) / 2, y)) {
          if (hit.contains(element) || element.contains(hit)) break;
          if (paints(hit)) return null;
        }
      return { x: left, y: top, width: right - left, height: bottom - top };
    };
    const isLeftOut = (element: Element) =>
      !element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
      element.closest(':disabled, [aria-disabled="true"], [inert]') !== null;

    const inks: Ink[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const element = node.parentElement;
      const words = node.textContent?.trim();
      if (!element || !words || isLeftOut(element) || element.closest('script, style')) continue;
      const style = getComputedStyle(element);
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const line of range.getClientRects()) {
        const box = inSight(line, element);
        if (!box) continue;
        const color = element instanceof SVGElement ? style.fill : style.color;
        inks.push({ what: `"${words}"`, least: text, box, rgba: rgbaOf(color, element) });
      }
    }
    for (const field of document.querySelectorAll('input, textarea')) {
      if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) continue;
      const words = field.value || field.placeholder;
      if (!words || isLeftOut(field)) continue;
      const box = inSight(field.getBoundingClientRect(), field);
      const color = getComputedStyle(field, field.value ? undefined : '::placeholder').color;
      if (box)
        inks.push({ what: `field "${words}"`, least: text, box, rgba: rgbaOf(color, field) });
    }
    for (const icon of document.querySelectorAll(':is(button, a, [role="button"]) svg')) {
      if (isLeftOut(icon)) continue;
      const box = inSight(icon.getBoundingClientRect(), icon);
      const { stroke, fill } = getComputedStyle(icon);
      const control = icon.closest('button, a, [role="button"]');
      const name = control?.getAttribute('aria-label') ?? control?.textContent ?? '';
      const rgba = rgbaOf(stroke === 'none' ? fill : stroke, icon);
      if (box) inks.push({ what: `icon of "${name}"`, least: mark, box, rgba });
    }
    presses.remove();
    return inks;
  }, least);

const HIDDEN = `
  *, *::before, *::after, *::placeholder {
    color: transparent !important;
    -webkit-text-fill-color: transparent !important;
    caret-color: transparent !important;
    transition: none !important;
  }
  svg text, :is(button, a, [role="button"]) svg, :is(button, a, [role="button"]) svg * {
    fill: transparent !important;
    stroke: transparent !important;
  }`;

/**
 * Measures the screen as it is: what falls short, one line each. The same screen is taken with its
 * text and icons and without, so each is compared with the pixels behind it, and what never reached
 * the screen is told from what did.
 */
async function measureScreen(page: Page) {
  const read = () => readInks(page, { text: TEXT, mark: MARK });
  const take = async () => (await page.screenshot({ scale: 'css' })).toString('base64');
  let inks = await read();
  let shown = '';
  let behind = '';
  // Again when something changed meanwhile, such as a badge that went: they must be of one screen.
  for (let tries = 0; ; tries++) {
    if (tries === 8) throw new Error('The page never came to rest');
    shown = await take();
    const hide = await page.addStyleTag({ content: HIDDEN });
    behind = await take();
    await hide.evaluate((style) => (style as Element).remove());
    await atRest(page);
    const after = await read();
    const isSame = JSON.stringify(after) === JSON.stringify(inks);
    inks = after;
    if (isSame) break;
  }
  return page.evaluate(
    async ({ inks, shots }) => {
      const [shown, behind] = await Promise.all(
        shots.map(async (shot) => {
          const image = new Image();
          image.src = `data:image/png;base64,${shot}`;
          await image.decode();
          const canvas = new OffscreenCanvas(image.width, image.height);
          const context = canvas.getContext('2d', { willReadFrequently: true })!;
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, image.width, image.height);
        }),
      );
      if (!shown || !behind) throw new Error('No screenshots');
      const linear = Array.from({ length: 256 }, (_, value) =>
        value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4,
      );
      const light = ([r = 0, g = 0, b = 0]: number[]) =>
        linear[Math.round(r)]! * 0.2126 +
        linear[Math.round(g)]! * 0.7152 +
        linear[Math.round(b)]! * 0.0722;
      const problems: string[] = [];
      for (const { what, least, box, rgba } of inks) {
        const [r, g, b, alpha] = rgba;
        const ratios: number[] = [];
        let painted = false;
        for (let y = Math.ceil(box.y); y < Math.floor(box.y + box.height); y++)
          for (let x = Math.ceil(box.x); x < Math.floor(box.x + box.width); x++) {
            const at = (y * behind.width + x) * 4;
            const under = [...behind.data.subarray(at, at + 3)];
            const over = shown.data.subarray(at, at + 3);
            const drawn = Math.max(...under.map((value, i) => Math.abs(value - over[i]!)));
            painted ||= drawn > 24;
            // Only where its strokes are: the rest of its box can be of something else.
            if (drawn < 8) continue;
            const ink = [r, g, b].map((value, i) => value * alpha + under[i]! * (1 - alpha));
            const [a, c] = [light(ink), light(under)];
            ratios.push((Math.max(a, c) + 0.05) / (Math.min(a, c) + 0.05));
          }
        // Nearly the worst of it: a pixel or two can be of an edge beside it.
        const ratio = ratios.sort((a, b) => a - b)[Math.floor(ratios.length * 0.05)] ?? 1;
        const at = `at ${Math.round(box.x)}, ${Math.round(box.y)}`;
        if (!painted) problems.push(`${what} ${at} is not painted`);
        else if (ratio < least - 0.01)
          problems.push(`${what} ${at} has ${ratio.toFixed(2)}:1 of ${least}:1`);
      }
      return { problems, measured: inks.length };
    },
    { inks, shots: [shown, behind] },
  );
}

/** Waits for what moves or fades to have done so. A spinner never does. */
export const atRest = (page: Page) =>
  page.evaluate(async () => {
    const ending = document
      .getAnimations()
      .filter((each) => each.effect?.getComputedTiming().endTime !== Number.POSITIVE_INFINITY);
    await Promise.allSettled(ending.map(({ finished }) => finished));
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });

/** Scrolls what is in front, a sheet or the page, on by most of a screen. False at its end. */
const scrollOn = (page: Page) =>
  page.evaluate(() => {
    const sheets = [...document.querySelectorAll('[role="dialog"]')];
    const inside = sheets.at(-1);
    const scroller = inside
      ? [inside, ...inside.querySelectorAll('*')].find(
          (each) =>
            each.scrollHeight > each.clientHeight + 1 &&
            /auto|scroll/.test(getComputedStyle(each).overflowY),
        )
      : document.scrollingElement;
    if (!scroller) return false;
    const before = scroller.scrollTop;
    scroller.scrollTo({ top: before + scroller.clientHeight * 0.6, behavior: 'instant' });
    return scroller.scrollTop > before + 1;
  });

/** Everything on the page that falls short in contrast, from its top to its end. */
export async function lowContrast(page: Page) {
  const problems = new Set<string>();
  let measured = 0;
  // Chromium can go on giving the color from before a transition for what is inside it.
  await page.addStyleTag({ content: '*, ::before, ::after { transition: none !important }' });
  for (let screens = 0; screens < 12; screens++) {
    await atRest(page);
    let screen = await measureScreen(page);
    // What is still wrong a moment later is. A title or the sync indicator may have been moving.
    if (screen.problems.length > 0) {
      await page.waitForTimeout(500);
      screen = await measureScreen(page);
    }
    for (const problem of screen.problems) problems.add(problem);
    measured += screen.measured;
    if (!(await scrollOn(page))) break;
  }
  if (measured === 0) problems.add('Nothing to read on the page');
  return [...problems];
}

type Scheme = 'light' | 'dark';

type Shot = { data: string; at: number };

/** Side of the mark below, in CSS pixels. A frame is never larger than the page, so neither is its mark. */
const MARK_SIDE = 12;

/**
 * Puts a mark in the page's corner in the same frame as the first thing the app draws, so that a frame
 * itself says whether the app had drawn by then. Its time can't: Chromium can stamp it late.
 */
const markFirstDraw = (side: number) => {
  if (window !== window.top) return;
  const observer = new MutationObserver(() => {
    if (!document.getElementById('root')?.firstElementChild) return;
    observer.disconnect();
    const mark = document.createElement('div');
    mark.style.cssText = `position:fixed;inset:0 auto auto 0;width:${side}px;height:${side}px;background:#f0f;z-index:2147483647;pointer-events:none`;
    document.documentElement.append(mark);
  });
  observer.observe(document, { childList: true, subtree: true });
};

/**
 * Adds to the test's report what a wrong frame looked like, with the frames beside it, and what was seen
 * in each and when, in the order they arrived. As files, since CI keeps those and not the report itself.
 */
async function attachFrames(shots: Shot[], frames: Frame[], wrong: string[], scheme: Scheme) {
  const info = test.info();
  const attach = async (name: string, contents: string | Buffer, contentType: string) => {
    const path = info.outputPath(name);
    await writeFile(path, contents);
    await info.attach(name, { path, contentType });
  };
  const start = (frames.find(({ drawn }) => drawn) ?? frames[0])?.at ?? 0;
  const lines = frames.map(({ at, drawn, empty }, index) => {
    const seen = `${drawn ? 'the app' : 'before the app'}${empty ? ', empty' : ''}`;
    return `frame ${index + 1}: ${Math.round((at - start) * 1000)} ms, ${seen}`;
  });
  const text = [...wrong, '', '0 ms is the first frame with the app', ...lines].join('\n');
  await attach(`frames-${scheme}.txt`, text, 'text/plain');
  const found = wrong.flatMap((each) => Number(each.match(/^frame (\d+)/)?.[1] ?? []));
  for (const [index, { data }] of shots.entries())
    if (found.some((each) => Math.abs(each - index - 1) <= 1))
      await attach(`frame-${scheme}-${index + 1}.png`, Buffer.from(data, 'base64'), 'image/png');
}

/**
 * Records every frame that Chromium paints from now on, for a page that is then loaded. What it
 * returns stops that and says which frames were wrong (`wrongFrames`).
 */
export async function watchFrames(page: Page, scheme: Scheme) {
  const client = await page.context().newCDPSession(page);
  // What is there before the app draws is the page before it, the browser's and, on the dev server, a
  // dark strip while the styles come in, which a built app does not have. Through this session, so that
  // the script goes with it: the page that the next recording starts from must not have the mark.
  await client.send('Page.enable');
  await client.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `(${markFirstDraw})(${MARK_SIDE})`,
  });
  const shots: Shot[] = [];
  client.on('Page.screencastFrame', ({ data, sessionId, metadata }) => {
    shots.push({ data, at: metadata.timestamp ?? 0 });
    void client.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  // Small, since only color and emptiness are asked about.
  const size = { maxWidth: 480, maxHeight: 480 };
  await client.send('Page.startScreencast', { format: 'png', everyNthFrame: 1, ...size });
  return async () => {
    await client.send('Page.stopScreencast');
    await client.detach();
    const frames = await page.evaluate(
      async ({ shots, dark, side }) => {
        const frames: Frame[] = [];
        for (const shot of shots) {
          const image = new Image();
          image.src = `data:image/png;base64,${shot.data}`;
          await image.decode();
          const { width, height } = image;
          const context = new OffscreenCanvas(width, height).getContext('2d')!;
          context.drawImage(image, 0, 0);
          const { data } = context.getImageData(0, 0, width, height);
          let bright = 0;
          let dim = 0;
          let painted = 0;
          let marked = 0;
          const tones = new Map<number, number>();
          for (let i = 0; i < data.length; i += 4) {
            // While the window shrinks, Chromium can give a frame larger than the page, with
            // nothing in the rest. That has no color, and would count as black.
            if (data[i + 3] !== 255) continue;
            // The mark's corner is never judged, or an empty page with the mark would not be empty.
            const pixel = i / 4;
            if (pixel % width <= side && pixel < width * (side + 1)) {
              if (data[i]! > 200 && data[i + 1]! < 60 && data[i + 2]! > 200) marked++;
              continue;
            }
            painted++;
            const tone = (data[i]! + data[i + 1]! + data[i + 2]!) / 3;
            if (tone > 200) bright++;
            if (tone < 60) dim++;
            const step = Math.round(tone / 8);
            tones.set(step, (tones.get(step) ?? 0) + 1);
          }
          frames.push({
            at: shot.at,
            drawn: marked > 3,
            empty: Math.max(...tones.values()) > painted * 0.999,
            share: painted / (width * height),
            // A page of either scheme has little of the other's: text, a button, a picture.
            otherScheme: (dark ? bright : dim) > painted * 0.3,
          });
        }
        return frames;
      },
      { shots, dark: scheme === 'dark', side: MARK_SIDE },
    );
    const wrong = wrongFrames(frames);
    if (wrong.length > 0) await attachFrames(shots, frames, wrong, scheme);
    return { wrong, count: frames.length };
  };
}
