import { DUO, DUO_BETWEEN, FOLD, PAGE_SIZES, type PageSize } from './devices';
import { expect, type Locator, type Page, test } from './fixtures';
import {
  APP_LOAD_TIMEOUT,
  disconnect,
  expectBarOf,
  expectReachable,
  settled,
  signUp,
  signUpAtBar,
} from './helpers';

// Of a bag no bar has: its view says so, and is a view like any other.
const BAG = '0199f2aa-0000-7000-8000-000000000001';

const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name });
const pane = (page: Page) => page.locator('[data-detail-pane]');
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Bag' });

async function open(page: Page, path: string, name: string) {
  await page.goto(path);
  await expect(title(page, name)).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
}

test('the main pages, their tabs and Back', async ({ page }) => {
  await signUp(page);
  await expect(title(page, 'Bar')).toBeVisible();
  // Said once the server has: until then there may be bags on their way.
  await expect(page.getByRole('heading', { name: 'Your bar is empty' })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });

  await page.getByRole('button', { name: 'Brew', exact: true }).click();
  await expect(page).toHaveURL(/\/brew$/);
  await expect(title(page, 'Brew')).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page).toHaveURL(/\/$/);

  await tab(page, 'Cellar').click();
  await expect(page.getByText("Add the bag you're drinking now.")).toBeVisible();
  await page.getByRole('tab', { name: 'Gear' }).click();
  await expect(page).toHaveURL(/\/cellar\?view=gear$/);
  await expect(page.getByRole('heading', { name: 'No grinders yet' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No brewers yet' })).toBeVisible();

  await tab(page, 'Insights').click();
  await expect(page.getByRole('heading', { name: 'Nothing yet today' })).toBeVisible();
  // The Cellar comes back on the tab it was left on, and a reload keeps it.
  await tab(page, 'Cellar').click();
  await expect(page).toHaveURL(/\/cellar\?view=gear$/);
  await page.reload();
  await expect(page.getByRole('tab', { name: 'Gear' })).toHaveAttribute('aria-selected', 'true', {
    timeout: APP_LOAD_TIMEOUT,
  });

  // Settings adds one step to history, however many of its pages are opened.
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/bar$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/cellar\?view=gear$/);
  await page.goForward();
  await expect(page.getByRole('region', { name: 'Time zone' })).toBeVisible();
});

test('a phone swipes between the main pages', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Sends touches through Chromium’s own protocol');
  test.skip(!test.info().project.use.hasTouch, 'Only a phone swipes');
  await signUp(page);
  const client = await page.context().newCDPSession(page);
  const { width } = page.viewportSize() as PageSize;
  const swipe = async (from: number, to: number) => {
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) =>
      client.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: x === undefined ? [] : [{ x, y: 420 }],
      });
    await touch('touchStart', from);
    for (let step = 1; step <= 8; step++) await touch('touchMove', from + ((to - from) * step) / 8);
    await touch('touchEnd');
  };
  await swipe(width - 60, 60);
  await expect(page).toHaveURL(/\/cellar$/);
  await expect(tab(page, 'Cellar')).toHaveAttribute('aria-current', 'page');
  await swipe(60, width - 60);
  await expect(page).toHaveURL(/\/$/);
});

test('the keyboard reaches everything, and its shortcuts leave typing alone', async ({ page }) => {
  await signUp(page);
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  // Over the page rather than in it, and large enough to read.
  const chip = await settled(skip);
  expect(chip.x).toBeGreaterThan(0);
  expect(chip.height).toBeGreaterThanOrEqual(44);
  expect(await skip.evaluate((link) => getComputedStyle(link).position)).toBe('fixed');

  await page.keyboard.press('2');
  await expect(title(page, 'Cellar')).toBeVisible();
  await page.getByRole('tab', { name: 'Beans' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Gear' })).toBeFocused();
  await expect(page).toHaveURL(/view=gear/);

  await tab(page, 'Insights').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/insights$/);
  await page.keyboard.press('b');
  await expect(page).toHaveURL(/\/brew$/);
});

test('the theme stays with the device', async ({ page }) => {
  await signUp(page);
  await page.goto('/settings/appearance');
  await page.getByRole('button', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true', {
    timeout: APP_LOAD_TIMEOUT,
  });
});

test('an open view stands beside the page of an unfolded phone', async ({ page }) => {
  await signUp(page);
  await page.setViewportSize(DUO.unfolded);
  await open(page, `/cellar?bag=${BAG}`, 'Cellar');
  await expect(pane(page)).toBeVisible();
  await expect(sheet(page)).toHaveCount(0);
  const box = await settled(pane(page));
  expect(box.width).toBeGreaterThanOrEqual(340);
  expect(Math.round(box.x + box.width)).toBe(DUO.unfolded.width);
  // The page beside it stays in use, and keeps what is open.
  await expectReachable(page, tab(page, 'Insights'));
  await expectReachable(page, page.getByRole('button', { name: 'Brew', exact: true }));
  await tab(page, 'Insights').click();
  await expect(title(page, 'Insights')).toBeVisible();
  await expect(pane(page)).toBeVisible();
  // Its shortcut does as the dock does.
  await page.keyboard.press('1');
  await expect(title(page, 'Bar')).toBeVisible();
  await expect(pane(page)).toBeVisible();
  await page.keyboard.press('3');
  await expect(title(page, 'Insights')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(pane(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/insights$/);
});

test('a press beside an open sheet closes it, and one in it does not', async ({ page }) => {
  await signUp(page);
  await page.setViewportSize(DUO.folded);
  await page.goto(`/?bag=${BAG}`);
  await expect(sheet(page)).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
  const box = await settled(sheet(page));
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 24);
  await expect(sheet(page)).toBeVisible();
  await page.mouse.click(box.x + box.width / 2, box.y / 2);
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
});

test('an open view and what is typed in it survive folding and unfolding', async ({ page }) => {
  await signUp(page);
  await page.setViewportSize(DUO.folded);
  await page.goto(`/cellar?view=gear&bag=${BAG}`);
  await expect(sheet(page)).toBeVisible({ timeout: APP_LOAD_TIMEOUT });

  // The views of this app so far hold no field, so this puts one in, under enough to scroll.
  // Any part of the view that was drawn again would come back without it.
  await page.locator('[data-detail-view] [class*="@container"]').evaluate((content) => {
    const filler = document.createElement('div');
    filler.id = 'filler';
    filler.style.cssText = 'height: 1600px; flex: none';
    const notes = document.createElement('input');
    notes.id = 'notes';
    content.append(filler, notes);
  });
  const notes = page.locator('#notes');
  await notes.click();
  await page.keyboard.type('jasmine, peach');
  await page.keyboard.press('ArrowLeft');
  const scroller = page.locator('[data-detail-view] [data-slot="scroll-area-viewport"]');
  // Firefox brings the cursor back into sight a moment after typing, so wait until this holds.
  await expect(async () => {
    await scroller.evaluate((element) => element.scrollTo({ top: 900, behavior: 'instant' }));
    await page.waitForTimeout(200);
    expect(await scroller.evaluate((element) => element.scrollTop)).toBe(900);
  }).toPass();
  // What is in sight, which is another number of pixels where the text above wraps differently.
  const inSight = () =>
    scroller.evaluate((element) => {
      const filler = element.querySelector('#filler') as Element;
      return filler.getBoundingClientRect().top - element.getBoundingClientRect().top;
    });
  const seen = await inSight();
  expect(seen).toBeLessThan(-500);
  const layouts = await watchLayouts(page);

  const expectKept = async (place: Locator) => {
    await expect(place).toBeVisible();
    await expect(place).toBeInViewport({ ratio: 0.99 });
    await expect(place.locator('#notes')).toHaveValue('jasmine, peach');
    await expect(notes).toBeFocused();
    expect(await notes.evaluate((field) => (field as HTMLInputElement).selectionStart)).toBe(
      'jasmine, peac'.length,
    );
    await expect.poll(async () => Math.abs((await inSight()) - seen)).toBeLessThan(3);
    await expect(page).toHaveURL(/\/cellar\?view=gear&bag=/);
  };

  // As a fold reports it: a size between the poses, then the one it rests at.
  await page.setViewportSize(DUO_BETWEEN);
  await page.setViewportSize(DUO.unfolded);
  await expectKept(pane(page));
  await expect(sheet(page)).toHaveCount(0);
  await page.setViewportSize(DUO_BETWEEN);
  await page.setViewportSize(DUO.folded);
  await expectKept(sheet(page));
  await expect(pane(page)).toHaveCount(0);
  // Each fold changed the layout once, without a wrong one on the way.
  expect(await layouts()).toEqual(['pane', 'sheet']);

  await page.keyboard.press('End');
  await page.keyboard.type('!');
  await expect(notes).toHaveValue('jasmine, peach!');
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/cellar\?view=gear$/);
});

/** Records where the open view stands each time it moves. */
async function watchLayouts(page: Page) {
  await page.evaluate(() => {
    const seen: string[] = [];
    let last = document.querySelector('[data-detail-view]')?.closest('[data-detail-pane]')
      ? 'pane'
      : 'sheet';
    const note = () => {
      const view = document.querySelector('[data-detail-view]');
      const now = !view ? 'nothing' : view.closest('[data-detail-pane]') ? 'pane' : 'sheet';
      if (now !== last) seen.push(now);
      last = now;
      requestAnimationFrame(note);
    };
    requestAnimationFrame(note);
    Object.assign(window, { seenLayouts: seen });
  });
  return () => page.evaluate(() => (window as unknown as { seenLayouts: string[] }).seenLayouts);
}

test('the keyboard is no fold: the pane stays when it makes the page short', async ({ page }) => {
  await signUp(page);
  await page.setViewportSize(DUO.unfolded);
  await open(page, `/?bag=${BAG}`, 'Bar');
  await page.locator('[data-detail-view] [class*="@container"]').evaluate((content) => {
    const notes = document.createElement('input');
    notes.id = 'notes';
    content.append(notes);
  });
  await page.locator('#notes').click();
  await page.setViewportSize({ ...DUO.unfolded, height: 430 });
  // Longer than a fold takes to settle.
  await page.waitForTimeout(400);
  await expect(pane(page)).toBeVisible();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.locator('#notes')).toBeFocused();
});

test('the page keeps its place, and the dock its focus, as a phone folds', async ({ page }) => {
  await signUp(page);
  await page.setViewportSize(FOLD.unfoldedSideways);
  await open(page, '/insights?view=drift', 'Insights');
  await tab(page, 'Insights').focus();
  await page.setViewportSize(FOLD.folded);
  await expect(page.locator('[data-dock]')).toBeVisible();
  await expect(page.locator('[data-side-dock]')).toHaveCount(0);
  await expect(tab(page, 'Insights')).toBeFocused();
  await expect(page).toHaveURL(/\/insights\?view=drift$/);

  // Enough to scroll, with something to find again.
  await page.locator('[data-page-body]').evaluate((body) => {
    for (let at = 0; at < 60; at++) {
      const row = document.createElement('p');
      row.id = `row-${at}`;
      row.textContent = `Row ${at}`;
      row.style.cssText = 'height: 56px; flex: none';
      body.append(row);
    }
  });
  await page.locator('#row-30').evaluate((row) => row.scrollIntoView({ block: 'center' }));
  await page.setViewportSize(FOLD.unfolded);
  await page.waitForTimeout(400);
  await expect(page.locator('#row-30')).toBeInViewport();
});

for (const reducedMotion of ['no-preference', 'reduce'] as const)
  test(`the dock leaves and returns with the scroll, motion: ${reducedMotion}`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion });
    await signUp(page);
    await page.setViewportSize(DUO.folded);
    await open(page, '/insights', 'Insights');
    await page.locator('[data-page-body]').evaluate((body) => {
      body.style.minHeight = '3000px';
    });
    const dock = page.locator('[data-dock]');
    const scrollTo = (top: number) =>
      page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), top);
    await expect(dock).toBeInViewport();
    await scrollTo(400);
    await expect(dock).not.toBeInViewport();
    await scrollTo(200);
    await expect(dock).toBeInViewport();
    await scrollTo(600);
    await expect(dock).not.toBeInViewport();
    await scrollTo(0);
    await expect(dock).toBeInViewport();
  });

const inDock = (page: Page) => [
  tab(page, 'Bar'),
  tab(page, 'Cellar'),
  tab(page, 'Insights'),
  page.getByRole('button', { name: 'Brew', exact: true }),
];
const inHeader = (page: Page) => [
  page.getByRole('link', { name: 'Settings', exact: true }),
  page.getByRole('button', { name: /^Account: / }),
];

for (const [path, targets] of [
  ['/', (page: Page) => [...inDock(page), ...inHeader(page)]],
  [
    '/cellar?view=gear',
    (page: Page) => [
      ...inDock(page),
      page.getByRole('tab', { name: 'Beans' }),
      page.getByRole('tab', { name: 'Gear' }),
    ],
  ],
  [
    '/insights',
    (page: Page) => [
      ...inDock(page),
      page.getByRole('tab', { name: 'Caffeine' }),
      page.getByRole('tab', { name: 'History' }),
      page.getByRole('tab', { name: 'Drift' }),
    ],
  ],
  // With nothing to brew yet. `brew-logger.spec.ts` has the page with a bag.
  [
    '/brew',
    (page: Page) => [
      page.getByRole('button', { name: /^Add your brewer/ }),
      page.getByRole('button', { name: /^Add your bag/ }),
      page.getByRole('button', { name: 'Back' }),
      ...inHeader(page),
    ],
  ],
  ['/settings/appearance', (page: Page) => [page.getByRole('button', { name: 'Dark' })]],
  [`/?bag=${BAG}`, (page: Page) => [page.getByRole('button', { name: 'Close' })]],
] as const)
  test(`everything on ${path.replace(BAG, '…')} is in reach at every size`, async ({ page }) => {
    test.skip(!!test.info().project.use.isMobile, 'Sets its own sizes, so once is enough');
    await signUp(page);
    await page.goto(path);
    await expect(targets(page)[0] as Locator).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
    for (const [name, size] of Object.entries(PAGE_SIZES))
      await test.step(`${name}, ${size.width} × ${size.height}`, async () => {
        await page.setViewportSize(size);
        // Longer than a fold takes to settle.
        await page.waitForTimeout(300);
        for (const target of targets(page)) await expectReachable(page, target);
        expect(await sidewaysScroll(page)).toBe(0);
      });
  });

test('the sync indicator is in reach at every size, beside the title', async ({
  page,
  context,
}) => {
  test.skip(!!test.info().project.use.isMobile, 'Sets its own sizes, so once is enough');
  // Its rows, so that no answer still on its way says that all is well after all.
  await expectBarOf(page, await signUpAtBar(page));
  await disconnect(context);
  // Text on every page, and as long as the words get.
  await page.evaluate(async () => {
    const { updateSyncStatus } = await import(/* @vite-ignore */ '/src/lib/syncStatus.ts');
    updateSyncStatus({ incompatibility: 'server-too-old', pending: 12 });
  });
  const indicator = page.getByRole('button', { name: /^Update the server to sync/ });
  for (const [name, size] of Object.entries(PAGE_SIZES))
    await test.step(`${name}, ${size.width} × ${size.height}`, async () => {
      await page.setViewportSize(size);
      await page.waitForTimeout(300);
      for (const target of [indicator, ...inHeader(page)]) await expectReachable(page, target);
      const { x, y, height } = await settled(indicator);
      const heading = await settled(page.getByRole('heading', { level: 1 }));
      const sameRow = heading.y < y + height;
      if (sameRow) expect(heading.x + heading.width).toBeLessThanOrEqual(x);
      expect(await sidewaysScroll(page)).toBe(0);
      await indicator.click();
      const more = page.getByRole('dialog', { name: 'Update the server to sync' });
      await expect(more).toBeInViewport({ ratio: 0.99 });
      await page.keyboard.press('Escape');
      await expect(more).toHaveCount(0);
    });
});

const sidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
