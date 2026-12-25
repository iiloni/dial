import { PAGE_SIZES } from './devices';
import { expect, type Page, test } from './fixtures';
import { APP_LOAD_TIMEOUT, changeSettings, signUp } from './helpers';

// The drift chart as someone reads it. What it makes of the rows is tested in `driftView.test.ts`.

const DRIFT = '/insights?view=drift';
type Shot = { days: number; grind: number; bag?: number; taste?: string };

/** Logs shots of one coffee, on a grinder where a higher number is finer if asked. */
async function brewSome(
  page: Page,
  shots: Shot[],
  { higherIsFiner = false, bags = 1 }: { higherIsFiner?: boolean; bags?: number } = {},
) {
  await expect(page.getByRole('heading', { name: /^Log a few brews/ })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
  return page.evaluate(
    async ({ shots, higherIsFiner, bags }) => {
      const at = (path: string) => import(/* @vite-ignore */ path);
      const [{ addCoffee }, { addBag }, { addGrinder }, { addBrewer }, { logBrew }] =
        await Promise.all([
          at('/src/lib/coffees.ts'),
          at('/src/lib/bags.ts'),
          at('/src/lib/grinders.ts'),
          at('/src/lib/brewers.ts'),
          at('/src/lib/brews.ts'),
        ]);
      const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
      const coffeeId = addCoffee({ name: 'Kenya' });
      const grinderId = addGrinder({
        name: 'Niche',
        scaleMin: 0,
        scaleMax: 50,
        scaleStep: 0.5,
        scaleDirection: higherIsFiner ? 'higher_is_finer' : 'lower_is_finer',
      });
      const brewerId = addBrewer({ name: 'Machine', archetype: 'espresso' });
      const bagIds = Array.from({ length: bags }, (_, index) =>
        addBag({
          coffeeId,
          initialWeightGrams: 1000,
          currency: 'USD',
          roastDate: ago(40 + index).slice(0, 10),
        }),
      );
      for (const { days, grind, bag = 0, taste = 'balanced' } of shots)
        logBrew({
          bagId: bagIds[bag],
          brewerId,
          grinderId,
          doseGrams: 18,
          yieldGrams: 36,
          grindSetting: grind,
          tasteBucket: taste,
          brewedAt: ago(days),
        });
      return coffeeId as string;
    },
    { shots, higherIsFiner, bags },
  );
}
const DRIFTING: Shot[] = [
  { days: 28, grind: 15 },
  { days: 24, grind: 14.5 },
  { days: 20, grind: 14, taste: 'sour' },
  { days: 20, grind: 14 },
  { days: 16, grind: 13.5 },
  { days: 12, grind: 13 },
];

const chart = (page: Page) => page.getByRole('img', { name: /^Grind of Kenya/ });
const reading = (page: Page) => page.locator('[data-part=reading]');
const mark = (page: Page, taste: string) => page.locator(`[data-mark=${taste}]`);
const slider = (page: Page) => page.getByRole('slider', { name: 'Brews by age' });

async function middleOf(page: Page, taste: string) {
  await mark(page, taste).first().scrollIntoViewIfNeeded();
  const box = await mark(page, taste).first().boundingBox();
  if (!box) throw new Error(`No ${taste} mark`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

for (const higherIsFiner of [false, true])
  test(`finer is at the top where ${higherIsFiner ? 'higher' : 'lower'} is finer`, async ({
    page,
  }) => {
    await signUp(page, undefined, DRIFT);
    const shots: Shot[] = [
      { days: 20, grind: 20, taste: 'sour' },
      { days: 10, grind: 10, taste: 'bitter' },
    ];
    await brewSome(page, shots, { higherIsFiner });
    await expect(chart(page)).toBeVisible();
    const twenty = await middleOf(page, 'sour');
    const ten = await middleOf(page, 'bitter');
    if (higherIsFiner) expect(twenty.y).toBeLessThan(ten.y - 20);
    else expect(ten.y).toBeLessThan(twenty.y - 20);
  });

test('a mark is read by pointer and by keyboard, also under another', async ({
  page,
  isMobile,
}) => {
  await signUp(page, undefined, DRIFT);
  await brewSome(page, DRIFTING);
  await expect(page.getByText('About 0.5 finer every 4 days', { exact: true })).toBeVisible();

  const { x, y } = await middleOf(page, 'sour');
  if (isMobile) {
    // Beside it, as a finger lands.
    const tap = () => page.touchscreen.tap(x + 9, y + 9);
    await tap();
    await expect(reading(page)).toContainText('1 of 2 here');
    await tap();
    await expect(reading(page)).toContainText('2 of 2 here');
  } else {
    await page.mouse.move(x, y);
    await expect(reading(page)).toContainText('2 here');
    await expect(reading(page)).toContainText('Sour / Sharp');
    await page.mouse.click(x, y);
    await expect(reading(page)).toContainText('1 of 2 here');
    await page.mouse.click(x, y);
    await expect(reading(page)).toContainText('2 of 2 here');
    await expect(reading(page)).toContainText('Balanced');
    await page.mouse.move(0, 0);
    await expect(reading(page)).toHaveCount(0);
  }

  await slider(page).focus();
  await page.keyboard.press('Home');
  await expect(slider(page)).toHaveAttribute('aria-valuetext', /^15 · Balanced, 18 g → 36 g/);
  for (let step = 0; step < 5; step++) await page.keyboard.press('ArrowRight');
  await expect(slider(page)).toHaveAttribute('aria-valuenow', '6');
  await expect(reading(page)).toContainText('13 · Balanced');
  await page.keyboard.press('Escape');
  await expect(reading(page)).toHaveCount(0);
});

test('a swipe that starts on the chart still changes the page', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Only a phone swipes between pages');
  await signUp(page, undefined, DRIFT);
  await brewSome(page, DRIFTING);
  const box = await chart(page).boundingBox();
  if (!box) throw new Error('No chart');
  const y = box.y + 60;
  const session = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: x === undefined ? [] : [{ x, y }],
    });
  await send('touchStart', 120);
  for (let x = 140; x <= 340; x += 20) await send('touchMove', x);
  await send('touchEnd');
  await expect(page).toHaveURL(/\/cellar/);
});

test('a fold keeps what is picked, and Guided has no Drift', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Sets its own sizes, so once is enough');
  await page.setViewportSize(PAGE_SIZES['duo-unfolded'] ?? { width: 669, height: 867 });
  await signUp(page, undefined, DRIFT);
  await brewSome(page, [...DRIFTING, { days: 8, grind: 12.5, bag: 1 }], { bags: 2 });
  await page
    .getByRole('switch', { name: /^Show Roasted/ })
    .first()
    .click();
  await expect(page.getByText('Espresso · Niche · 6 brews', { exact: true })).toBeVisible();
  // The filters stand beside the chart here, and under it on the cover.
  const bags = page.getByRole('heading', { name: 'Bags' });
  const chartBox = await chart(page).boundingBox();
  const bagsBox = await bags.boundingBox();
  if (!chartBox || !bagsBox) throw new Error('Nothing drawn');
  expect(bagsBox.x).toBeGreaterThan(chartBox.x + chartBox.width);

  await page.setViewportSize(PAGE_SIZES['duo-folded'] ?? { width: 382, height: 580 });
  await expect(page.getByText('Espresso · Niche · 6 brews', { exact: true })).toBeVisible();
  await expect
    .poll(async () => {
      const chartBox = await chart(page).boundingBox();
      const bagsBox = await bags.boundingBox();
      return !!chartBox && !!bagsBox && bagsBox.y > chartBox.y + chartBox.height;
    })
    .toBe(true);

  await changeSettings(page, { mode: 'guided' });
  await expect(page.getByRole('tab', { name: 'Drift' })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Caffeine' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await changeSettings(page, { mode: 'streamlined' });
  await expect(page.getByText('Espresso · Niche · 6 brews', { exact: true })).toBeVisible();
});

test('a coffee leads to its chart, and Back returns to it', async ({ page }) => {
  await signUp(page, undefined, DRIFT);
  const coffeeId = await brewSome(page, DRIFTING);
  await page.goto(`/cellar?coffee=${coffeeId}`);
  await page.getByRole('button', { name: /^Grind drift/ }).click();
  await expect(chart(page)).toBeVisible();
  await expect(page).toHaveURL(/\/insights\?view=drift$/);
  await page.goBack();
  await expect(page.getByRole('button', { name: /^Grind drift/ })).toBeVisible();
});

test.describe('the chart in reach at every size', () => {
  for (const [name, size] of Object.entries(PAGE_SIZES))
    test(`of ${name}`, async ({ page, isMobile }) => {
      test.skip(isMobile, 'Sets its own sizes, so once is enough');
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize(size);
      await signUp(page, undefined, DRIFT);
      await brewSome(page, DRIFTING);
      await expect(chart(page)).toBeVisible();
      const { x, y } = await middleOf(page, 'sour');
      await page.mouse.move(x, y);
      await expect(reading(page)).toBeInViewport({ ratio: 0.99 });
      const sideways = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(sideways).toBe(0);
    });
});
