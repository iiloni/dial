import { openBar } from './barStock';
import { expect, type Locator, type Page, test } from './fixtures';
import { APP_LOAD_TIMEOUT, settled, signUp } from './helpers';

// Real touches, through Chromium's own protocol: a mouse, and events made in the page, take other
// ways through the browser and miss what a finger runs into.
test.beforeEach(({ isMobile, browserName }) => {
  test.skip(!isMobile || browserName !== 'chromium', 'Only a phone is pulled, by its touches.');
});

type Point = { x: number; y: number };

/**
 * A finger that goes down at `from` and moves by each of `path` in turn, in small steps, as a phone
 * sends them. It rests before it lifts, so that it is no fling. `held` runs before it lifts.
 */
async function drag(
  page: Page,
  from: Point,
  path: { down?: number; across?: number }[],
  { rest = 0, held }: { rest?: number; held?: () => Promise<unknown> } = {},
) {
  // A page transition draws over the screen and takes the touches until it ends. Who has just changed
  // the page waits for its content first (`settingsPage`), or this looks before one has begun.
  await expect
    .poll(() => page.evaluate(() => document.documentElement.matches(':active-view-transition')))
    .toBe(false);
  const session = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', point?: Point) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] });
  await send('touchStart', from);
  if (rest) await page.waitForTimeout(rest);
  const at = { ...from };
  for (const { down = 0, across = 0 } of path) {
    const start = { ...at };
    for (const part of [0.04, 0.08, 0.15, 0.3, 0.5, 0.7, 0.85, 1]) {
      at.x = start.x + across * part;
      at.y = start.y + down * part;
      await send('touchMove', at);
    }
  }
  await page.waitForTimeout(120);
  await held?.();
  await send('touchEnd');
  await session.detach();
}

/** The middle of something, once it stands still. */
async function middle(locator: Locator): Promise<Point> {
  const { x, y, width, height } = await settled(locator);
  return { x: x + width / 2, y: y + height / 2 };
}

const top = async (locator: Locator) => (await locator.boundingBox())?.y ?? Number.NaN;
const view = (page: Page, name = 'Kenya') => page.getByRole('dialog', { name, exact: true });
const scroller = (sheet: Locator) => sheet.locator('[data-slot="scroll-area-viewport"]');

/** Opens a bag from the Cellar, or a brew from the Bar, by a tap. */
async function openView(page: Page, kind: 'bag' | 'brew') {
  const { ids } = await openBar(page, [{ name: 'Kenya', pulled: 5 }]);
  await page.evaluate(
    async ({ kind, bag }) => {
      const { openDetail } = await import(/* @vite-ignore */ '/src/lib/detailView.ts');
      const { brewLogs } = await import(/* @vite-ignore */ '/src/lib/synced/brewLogs.ts');
      openDetail({ kind, id: kind === 'bag' ? bag : [...brewLogs.keys()][0] });
    },
    { kind, bag: ids[0] },
  );
  await expect(page).toHaveURL(new RegExp(`[?&]${kind}=`));
  await expect(view(page).getByRole('heading', { name: 'Kenya' })).toBeVisible();
  await settled(view(page));
}

for (const kind of ['bag', 'brew'] as const)
  test(`the grip of an open ${kind} follows a finger, and closes it`, async ({ page }) => {
    await openView(page, kind);
    const sheet = view(page);
    const { x, y, width } = await settled(sheet);
    await drag(page, { x: x + width / 2, y: y + 12 }, [{ down: 280 }], {
      held: async () => expect(await top(sheet)).toBeGreaterThan(y + 100),
    });
    await expect(sheet).toHaveCount(0);
    await expect(page).not.toHaveURL(new RegExp(`${kind}=`));
  });

test('an open bag is pulled closed from its content, and a short pull lets it be', async ({
  page,
}) => {
  await openView(page, 'bag');
  const sheet = view(page);
  const { y } = await settled(sheet);
  // From a button, which a pull does not press.
  const from = await middle(sheet.getByRole('button', { name: 'Finish bag' }));
  await drag(page, from, [{ down: 60 }], {
    held: async () => expect(await top(sheet)).toBeGreaterThan(y + 20),
  });
  await expect.poll(() => top(sheet)).toBeCloseTo(y, 0);
  await expect(sheet.getByRole('button', { name: 'Finish bag' })).toBeVisible();

  // Out and back is no pull either.
  await drag(page, from, [{ down: 200 }, { down: -180 }]);
  await expect.poll(() => top(sheet)).toBeCloseTo(y, 0);

  await drag(page, from, [{ down: 200 }]);
  await expect(sheet).toHaveCount(0);
  await expect(page).not.toHaveURL(/bag=/);
  // It went back, as Close does, and left nothing behind to go forward from but the bag.
  await page.goForward();
  await expect(sheet).toBeVisible();
  await page.goBack();
  await expect(sheet).toHaveCount(0);
});

test('a finger scrolls what is scrolled, and never closes it on the way', async ({ page }) => {
  await openView(page, 'bag');
  const sheet = view(page);
  const { y } = await settled(sheet);
  const content = scroller(sheet);
  const from = await middle(content);
  const scrolled = () => content.evaluate((element) => element.scrollTop);

  await content.evaluate((element) => element.scrollTo(0, 60));
  // Past the top by far, in one go.
  await drag(page, from, [{ down: 300 }], {
    held: async () => expect(await top(sheet)).toBeCloseTo(y, 0),
  });
  await expect(sheet).toBeVisible();
  expect(await scrolled()).toBe(0);

  // Up, which scrolls, and then down in the same touch.
  await drag(page, from, [{ down: -80 }], {
    held: async () => expect(await scrolled()).toBeGreaterThan(30),
  });
  await content.evaluate((element) => element.scrollTo(0, 0));
  await drag(page, from, [{ down: -80 }, { down: 330 }]);
  expect(await top(sheet)).toBeCloseTo(y, 0);

  // Sideways, and then down.
  await drag(page, { ...from, x: 120 }, [{ across: 120 }, { down: 250 }]);
  expect(await top(sheet)).toBeCloseTo(y, 0);
  await expect(page).toHaveURL(/bag=/);
});

test('of two sheets only the one on top moves', async ({ page }) => {
  await openView(page, 'bag');
  const bag = view(page);
  await bag.getByRole('button', { name: 'Freeze' }).tap();
  const freeze = view(page, 'Freeze');
  const { x, y, width } = await settled(freeze);
  const below = page.locator('[data-sheet]').first();
  const before = await top(below);

  // A small sheet is pulled at its grip alone.
  await drag(page, await middle(freeze.getByRole('heading', { name: 'Freeze' })), [{ down: 200 }]);
  expect(await top(freeze)).toBeCloseTo(y, 0);
  await drag(page, { x: x + width / 2, y: y + 12 }, [{ down: 250 }], {
    held: async () => {
      expect(await top(freeze)).toBeGreaterThan(y + 50);
      expect(await top(below)).toBeCloseTo(before, 0);
    },
  });
  await expect(freeze).toHaveCount(0);
  await expect(bag).toBeVisible();
  await expect(page).toHaveURL(/bag=/);
});

test('beside the page there is nothing to pull', async ({ page }) => {
  await page.setViewportSize({ width: 750, height: 832 });
  await openBar(page, [{ name: 'Kenya', pulled: 5 }]);
  await page.evaluate(async () => {
    const { openDetail } = await import(/* @vite-ignore */ '/src/lib/detailView.ts');
    const { bags } = await import(/* @vite-ignore */ '/src/lib/synced/bags.ts');
    openDetail({ kind: 'bag', id: [...bags.keys()][0] });
  });
  const pane = page.getByRole('complementary', { name: 'Kenya' });
  const before = await settled(pane);
  await drag(page, await middle(pane), [{ down: 300 }]);
  expect(await settled(pane)).toEqual(before);
  await expect(page).toHaveURL(/bag=/);
});

/**
 * Something in the content of each page of Settings. The address, the dock and the title change
 * before it does, while the page that is left still has the touches.
 */
const SETTINGS_CONTENT = { Bar: 'Time zone', Appearance: 'Theme', Caffeine: 'Your day' };
const settingsPage = (page: Page, name: keyof typeof SETTINGS_CONTENT) =>
  page
    .locator('[data-page-body]')
    .getByRole('heading', { name: SETTINGS_CONTENT[name], exact: true });

/** Opens a page of Settings from the Cellar. */
async function openSettingsPage(page: Page, name: keyof typeof SETTINGS_CONTENT) {
  await signUp(page, undefined, '/cellar');
  await page.getByRole('link', { name: 'Settings', exact: true }).tap();
  await page.getByRole('button', { name: /^Settings page/ }).tap();
  await page
    .getByRole('navigation', { name: 'Settings pages' })
    .getByRole('button', { name, exact: true })
    .tap();
  await expect(settingsPage(page, name)).toBeVisible();
  await expect(page.locator('[data-settings-tabs]')).toHaveCount(0);
}
const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

test('Settings is pulled away to the page it was opened from', async ({ page }) => {
  await openSettingsPage(page, 'Appearance');
  const parts = [
    title(page, 'Appearance'),
    page.locator('[data-page-body]'),
    page.locator('[data-dock]'),
  ];
  const before = await Promise.all(parts.map((part) => settled(part)));
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const from = { x: width / 2, y: height * 0.3 };

  await drag(page, from, [{ down: 60 }]);
  await expect.poll(() => top(parts[0] as Locator)).toBeCloseTo(before[0]?.y ?? 0, 0);
  await expect(page).toHaveURL(/\/settings\/appearance/);

  await drag(page, from, [{ down: 200 }], {
    held: async () => {
      // All of it moves as one.
      const moved = await Promise.all(parts.map(top));
      for (const [index, box] of before.entries())
        expect(moved[index] as number).toBeCloseTo(box.y + (200 - 8) * 0.75, 0);
    },
  });
  await expect(page).toHaveURL(/\/cellar$/);
  await expect(title(page, 'Cellar')).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
  await expect.poll(() => top(page.locator('[data-dock]'))).toBeCloseTo(before[2]?.y ?? 0, 0);
});

test('Settings stays while it scrolls, or a stepper or its list of pages has the finger', async ({
  page,
}) => {
  await openSettingsPage(page, 'Caffeine');
  const settings = /\/settings\/caffeine/;

  // A held stepper goes on counting under a finger that drifts.
  const more = page.getByRole('button', { name: /^More / }).first();
  await more.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo(0, 0));
  const number = page.getByRole('spinbutton').first();
  const counted = async () => Number(await number.getAttribute('aria-valuenow'));
  const before = await counted();
  await drag(page, await middle(more), [{ down: 150 }], { rest: 600 });
  expect(await counted()).toBeGreaterThan(before);
  await expect(page).toHaveURL(settings);

  await page.evaluate(() => window.scrollTo(0, 80));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(80);
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await drag(page, { x: 12, y: height * 0.4 }, [{ down: 350 }]);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page).toHaveURL(settings);

  // The touch that puts the list of pages away does no more than that.
  await page.getByRole('button', { name: /^Settings page/ }).tap();
  await expect(page.locator('[data-settings-tabs]')).toBeVisible();
  await drag(page, { x: width / 2, y: 90 }, [{ down: 200 }]);
  await expect(page.locator('[data-settings-tabs]')).toHaveCount(0);
  await expect(page).toHaveURL(settings);
});

test('with reduced motion a pull closes a bag and Settings too', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openView(page, 'bag');
  const sheet = view(page);
  const from = await middle(scroller(sheet));
  const { y } = await settled(sheet);
  await drag(page, from, [{ down: 60 }]);
  await expect.poll(() => top(sheet)).toBeCloseTo(y, 0);
  await drag(page, from, [{ down: 200 }]);
  await expect(sheet).toHaveCount(0);

  await page.getByRole('link', { name: 'Settings', exact: true }).tap();
  await expect(page).toHaveURL(/\/settings\//);
  await expect(settingsPage(page, 'Bar')).toBeVisible();
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await drag(page, { x: width / 2, y: height * 0.15 }, [{ down: 200 }]);
  await expect(page).not.toHaveURL(/\/settings\//);
});
