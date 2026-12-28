import { stock } from './barStock';
import { expect, type Locator, type Page, test } from './fixtures';
import { APP_LOAD_TIMEOUT, expectAgreement, settled, signUp, sql } from './helpers';
import { standsStill } from './sizes';

// How lists move: rows shrink under a finger, slide when the user adds or deletes one, and folded
// parts open. What sync brings, and everything with reduced motion, shows at once.

const HISTORY = '/insights?view=history';
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' });
const rows = (page: Page) => page.getByRole('list', { name: 'Brews by day' }).getByRole('button');

/**
 * Noon of a day in UTC, the bar's zone here. What is made at such times is under the same days at any
 * hour of the test, which times counted back from now are not just after midnight.
 */
const noon = (daysAgo: number) =>
  (Math.floor(Date.now() / 86_400_000) - daysAgo) * 86_400_000 + 43_200_000;
const MINUTE = 60_000;
/** Yesterday's, all under one day, the newest first. */
const oneDay = (count: number) =>
  Array.from({ length: count }, (_, index) => noon(1) - index * MINUTE);
/** Where the row to watch, the third, is: in the card of the second, or in one of its own below it. */
const PLACES = {
  'in the same day': oneDay(4),
  'in the day below': [noon(1), noon(1) - MINUTE, noon(2), noon(2) - MINUTE],
  'below a day that goes with it': [noon(1), noon(2), noon(3), noon(3) - MINUTE],
};

/** A bar with a brew at each of these times, whose ids it returns. The first has 1 g, the next 2 g. */
async function openHistory(page: Page, times: number[]) {
  const account = await signUp(page, 'UTC', HISTORY);
  await expect(page.getByRole('heading', { name: 'No brews yet' })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
  const { ids, machine } = await stock(page, { bags: [{ name: 'Kenya' }] });
  const brews = await page.evaluate(
    async ({ bagId, brewerId, times }) => {
      const { logBrew } = await import(/* @vite-ignore */ '/src/lib/brews.ts');
      return times.map((time, index) =>
        logBrew({
          bagId,
          brewerId,
          previousBrewId: null,
          brewedAt: new Date(time).toISOString(),
          drinkStyle: 'straight_espresso',
          doseGrams: 1 + index,
          yieldGrams: 36,
        }),
      ) as string[];
    },
    { bagId: ids[0], brewerId: machine, times },
  );
  await expect(rows(page)).toHaveCount(times.length);
  // Past the time in which a change counts as one that was just made here.
  await expectAgreement(page, account, ['brewLogs']);
  await page.waitForTimeout(1100);
  return { account, brews };
}

/** Where the top of something is drawn in every frame, from before `act` until it has rested. */
async function tops(target: Locator, act: () => Promise<unknown>) {
  await target.evaluate((element) => {
    const seen: number[] = [];
    Object.assign(window, { seenTops: seen });
    const note = () => {
      if (!element.isConnected) return;
      seen.push(Math.round(element.getBoundingClientRect().top));
      requestAnimationFrame(note);
    };
    note();
  });
  await act();
  await target.page().waitForTimeout(900);
  return target.evaluate(() => (window as unknown as { seenTops: number[] }).seenTops);
}
/** The places on the way from the first to the last. */
const between = (seen: number[]) => {
  const [from = 0, to = 0] = [seen[0], seen.at(-1)];
  const [low, high] = [Math.min(from, to) + 2, Math.max(from, to) - 2];
  return new Set(seen.filter((top) => top > low && top < high)).size;
};
const remove = (page: Page, id: string) =>
  page.evaluate(async (id) => {
    const { removeBrew } = await import(/* @vite-ignore */ '/src/lib/brewActions.ts');
    removeBrew(id);
  }, id);

/** The row to watch, also while the open brew covers the list and hides it from its role. */
const third = (page: Page) =>
  page.locator('[aria-label="Brews by day"] button').filter({ hasText: '3 g → 36 g' });

for (const [place, times] of Object.entries(PLACES)) {
  test(`a row ${place} slides up behind a deleted brew, and down again for Undo`, async ({
    page,
  }) => {
    const { brews } = await openHistory(page, times);
    const up = await tops(third(page), () => remove(page, brews[1] ?? ''));
    expect(up[0]).toBeGreaterThan((up.at(-1) ?? 0) + 50);
    expect(between(up)).toBeGreaterThan(3);
    await expect(rows(page)).toHaveCount(3);
    await expect(page.locator('[data-slide-leaving]')).toHaveCount(0);

    const down = await tops(third(page), () => button(page, 'Undo').click());
    expect(down.at(-1)).toBe(up[0]);
    expect(between(down)).toBeGreaterThan(3);
    await expect(rows(page)).toHaveCount(4);
  });

  test(`a row ${place} is there at once when another device deletes a brew`, async ({ page }) => {
    const { brews } = await openHistory(page, times);
    const seen = await tops(third(page), async () => {
      await sql(
        `update brew_logs set deleted_at = now(), deducted_grams = 0 where id = '${brews[1]}'`,
      );
      await expect(rows(page)).toHaveCount(3, { timeout: APP_LOAD_TIMEOUT });
    });
    expect(seen[0]).toBeGreaterThan((seen.at(-1) ?? 0) + 50);
    expect(between(seen)).toBe(0);
  });
}

test('the day below slides when the brew is deleted with a tap in its view', async ({ page }) => {
  await openHistory(page, PLACES['in the day below']);
  await rows(page).filter({ hasText: '2 g → 36 g' }).click();
  await expect(button(page, 'Delete brew')).toBeVisible();
  await standsStill(page);
  const up = await tops(third(page), () => button(page, 'Delete brew').click());
  expect(up[0]).toBeGreaterThan((up.at(-1) ?? 0) + 50);
  expect(between(up)).toBeGreaterThan(3);
  const down = await tops(third(page), () => button(page, 'Undo').click());
  expect(down.at(-1)).toBe(up[0]);
  expect(between(down)).toBeGreaterThan(3);
});

test('the day below slides behind a deleted drink, and down again for Undo', async ({ page }) => {
  await signUp(page, 'UTC', '/insights');
  await expect(page.getByText('Nothing yet today')).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
  await page.evaluate(
    async (times) => {
      const { addCaffeineEntry } = await import(/* @vite-ignore */ '/src/lib/caffeine.ts');
      for (const [index, time] of times.entries())
        addCaffeineEntry({
          source: 'custom',
          label: `Drink ${index + 1}`,
          caffeineMg: 40,
          consumedAt: new Date(time).toISOString(),
        });
    },
    // With enough below it to scroll: at its end, a page that gets shorter keeps that row in place.
    [
      ...PLACES['in the day below'],
      ...Array.from({ length: 10 }, (_, index) => noon(2) - (index + 2) * MINUTE),
    ],
  );
  const below = page.locator('[data-slide] button').filter({ hasText: 'Drink 3' });
  await expect(below).toBeVisible();
  await button(page, /^Drink 2/).click();
  const sheet = page.getByRole('dialog', { name: 'Edit drink' });
  await settled(sheet);
  const up = await tops(below, () => sheet.getByRole('button', { name: 'Delete drink' }).click());
  expect(up[0]).toBeGreaterThan((up.at(-1) ?? 0) + 50);
  expect(between(up)).toBeGreaterThan(3);
  const down = await tops(below, () => button(page, 'Undo').click());
  expect(down.at(-1)).toBe(up[0]);
  expect(between(down)).toBeGreaterThan(3);
});

test('the coffee below slides for a new bag, and up again for Undo', async ({ page }) => {
  await signUp(page, undefined, '/cellar');
  await expect(page.getByRole('heading', { name: 'No coffee yet' })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
  const { ids } = await stock(page, { bags: [{ name: 'Brazil' }, { name: 'Kenya' }] });
  const below = page.getByRole('article', { name: 'Kenya' });
  await expect(below).toBeVisible();
  await page.waitForTimeout(1100);
  const down = await tops(below, () =>
    page.evaluate(async (id) => {
      const { addNewBag } = await import(/* @vite-ignore */ '/src/lib/bagActions.ts');
      const { bags } = await import(/* @vite-ignore */ '/src/lib/synced/bags.ts');
      addNewBag(bags.get(id).coffeeId, { initialWeightGrams: 250, currency: 'EUR' });
    }, ids[0]),
  );
  expect(down.at(-1)).toBeGreaterThan((down[0] ?? 0) + 50);
  expect(between(down)).toBeGreaterThan(3);
  const up = await tops(below, () => button(page, 'Undo').click());
  expect(up.at(-1)).toBe(down[0]);
  expect(between(up)).toBeGreaterThan(3);
});

test('nothing slides, shrinks or unfolds slowly with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { brews } = await openHistory(page, PLACES['in the day below']);
  const below = third(page);
  expect(between(await tops(below, () => remove(page, brews[1] ?? '')))).toBe(0);
  await below.hover();
  await page.mouse.down();
  await page.waitForTimeout(200);
  expect(await below.evaluate((row) => row.getBoundingClientRect().width)).toBe(
    await below.evaluate((row) => (row as HTMLElement).offsetWidth),
  );
});

test('a row shrinks while it is pressed, and a press at its very edge counts', async ({ page }) => {
  await openHistory(page, oneDay(2));
  const row = rows(page).first();
  const size = () => row.evaluate((each) => each.getBoundingClientRect().width / each.clientWidth);
  const box = await row.boundingBox();
  if (!box) throw new Error('No row');
  await page.mouse.move(box.x + 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect.poll(size).toBeCloseTo(0.97, 2);
  // The one below it doesn't.
  expect(
    await rows(page)
      .nth(1)
      .evaluate((each) => each.style.transform),
  ).toBe('');
  // On to somewhere else, as a scroll does.
  await page.mouse.move(box.x + 2, box.y + box.height / 2 + 12);
  await expect.poll(size).toBe(1);
  await page.mouse.move(box.x + 2, box.y - 60);
  await page.mouse.up();
  await page.mouse.move(box.x + 2, box.y + box.height / 2);
  await expect(page.getByRole('button', { name: 'Delete brew' })).toBeHidden();

  await page.mouse.down();
  await expect.poll(size).toBeCloseTo(0.97, 2);
  await page.mouse.up();
  await expect(button(page, 'Delete brew')).toBeVisible();
});

test('a scroll by touch lets go of the row it began on', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Needs a finger');
  await openHistory(page, oneDay(14));
  const row = rows(page).nth(3);
  const box = await row.boundingBox();
  if (!box) throw new Error('No row');
  const client = await page.context().newCDPSession(page);
  const [x, y] = [box.x + 100, box.y + 30];
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: number) =>
    client.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: at === undefined ? [] : [{ x, y: at }],
    });
  await touch('touchStart', y);
  await expect(row).toHaveAttribute('data-pressed');
  await touch('touchMove', y - 10);
  await touch('touchMove', y - 40);
  await expect(row).not.toHaveAttribute('data-pressed');
  await touch('touchMove', y - 120);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(20);
  await touch('touchEnd');
  await expect(button(page, 'Delete brew')).toBeHidden();
});

test('a folded part opens step by step, stays by what was tapped, and is gone when closed', async ({
  page,
}) => {
  await signUp(page, undefined, '/cellar');
  await expect(page.getByRole('heading', { name: 'No coffee yet' })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
  const names = ['Brazil', 'Colombia', 'Ethiopia', 'Kenya', 'Peru', 'Rwanda', 'Yemen'];
  const { ids } = await stock(page, { bags: names.map((name) => ({ name })) });
  await page.evaluate(async (ids) => {
    const { updateBag } = await import(/* @vite-ignore */ '/src/lib/bags.ts');
    for (const id of ids) updateBag(id, { finished: true });
  }, ids);
  // The last one on the page.
  const card = page.getByRole('article', { name: 'Yemen' });
  const fold = card.getByRole('button', { name: '1 finished' });
  await fold.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await standsStill(page);

  const bottom = page.locator('article').last();
  const heights = await bottom.evaluateHandle((article) => {
    const seen = new Set<number>();
    const note = () => {
      seen.add(Math.round(article.getBoundingClientRect().height));
      requestAnimationFrame(note);
    };
    note();
    return seen;
  });
  const steps = () => heights.evaluate((seen) => seen.size);
  await fold.click();
  await expect(card.locator('[data-collapse="open"]')).toBeVisible();
  expect(await steps()).toBeGreaterThan(5);
  await expect(fold).toBeInViewport({ ratio: 1 });

  await fold.click();
  await expect(card.locator('[data-collapse]')).toHaveCount(0);
  await expect(fold).toBeInViewport({ ratio: 1 });
  await fold.focus();
  await page.keyboard.press('Tab');
  await expect(card.locator('[data-bag]')).toHaveCount(0);
});

test('a month that opens at the end of a sheet scrolls into sight', async ({ page }) => {
  await page.setViewportSize({ width: 382, height: 580 });
  await signUp(page, undefined, '/cellar');
  await page.getByRole('button', { name: 'New bag' }).first().click({ timeout: APP_LOAD_TIMEOUT });
  const sheet = page.getByRole('dialog');
  await settled(sheet);
  const date = sheet.getByRole('button', { name: /Roasted|Roast date/ });
  await date.click();
  await expect(sheet.locator('[data-collapse="open"]')).toBeInViewport({ ratio: 1 });
  await expect(date).toBeInViewport({ ratio: 1 });
});
