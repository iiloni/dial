import { DESKTOP, DUO, DUO_BETWEEN, FOLD, PAGE_SIZES } from './devices';
import { expect, type Page, test } from './fixtures';
import {
  APP_LOAD_TIMEOUT,
  changeSettings,
  disconnect,
  expectAgreement,
  settled,
  signUp,
} from './helpers';
import { resizeTo } from './sizes';
import { setTextZoom, zoomText } from './textZoom';

// The Caffeine tab with the taps someone makes. What it shows at which time is tested in
// `Caffeine.test.tsx`, and what each write does to the rows in `brews-sync.spec.ts`.

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' });
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true });
const toast = (page: Page, text: string) =>
  page.locator('[data-sonner-toast]').filter({ hasText: text });
const total = (page: Page, mg: number) => page.getByText(`${mg} mg of 400 mg today`);
const curve = (page: Page) => page.getByRole('img', { name: /^Active caffeine today/ });

async function openCaffeine(page: Page) {
  const account = await signUp(page, 'America/New_York', '/insights');
  await expect(page.getByText('Nothing yet today')).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
  return account;
}

test('drinks are added, changed and undone offline, and the server gets it all', async ({
  page,
  context,
}) => {
  const account = await openCaffeine(page);
  const reconnect = await disconnect(context);
  await expect(curve(page)).toHaveCount(0);

  // One tap, and it counts at once.
  await button(page, 'Add Black Tea, 47 mg').click();
  await expect(total(page, 47)).toBeVisible();
  await expect(curve(page)).toBeVisible();
  await toast(page, 'Added Black Tea').getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('Nothing yet today')).toBeVisible();

  // Held, it asks how many, and letting go adds nothing.
  const matcha = button(page, 'Add Matcha, 70 mg');
  await matcha.scrollIntoViewIfNeeded();
  await settled(matcha);
  await matcha.hover();
  await page.mouse.down();
  const form = dialog(page, 'Add a drink');
  await expect(form).toBeVisible();
  await page.mouse.up();
  await expect(form.getByRole('button', { name: 'Matcha', pressed: true })).toBeVisible();
  await form.getByRole('button', { name: 'More servings' }).click();
  await form.getByRole('button', { name: 'Add 140 mg' }).click();
  await expect(form).toHaveCount(0);
  await expect(total(page, 140)).toBeVisible();

  // More does the same without holding, and Custom takes a name.
  await button(page, /^More/).click();
  await form.getByRole('button', { name: 'Soda' }).click();
  await form.getByRole('button', { name: 'Add 34 mg' }).click();
  await expect(total(page, 174)).toBeVisible();
  await button(page, 'Custom').click();
  const own = dialog(page, 'Add your own');
  await expect(own.getByLabel('Name')).toBeFocused();
  await own.getByLabel('Name').fill('Mate');
  await own.getByRole('spinbutton', { name: 'Caffeine in one, mg' }).fill('300');
  await own.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(own).toHaveCount(0);
  await expect(page.getByText('74 mg over')).toBeVisible();

  // One is changed and another deleted, each with Undo.
  await button(page, /^Mate/).click();
  const edit = dialog(page, 'Edit drink');
  await edit.getByRole('button', { name: 'Less servings' }).click();
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(total(page, 399)).toBeVisible();
  await button(page, /^Soda/).click();
  await edit.getByRole('button', { name: 'Delete drink' }).click();
  await expect(total(page, 365)).toBeVisible();
  await toast(page, 'Deleted Soda').getByRole('button', { name: 'Undo' }).click();
  await expect(total(page, 399)).toBeVisible();

  await reconnect();
  await expectAgreement(page, account, ['caffeineEntries']);
});

test('a drink being filled in survives a fold', async ({ page }) => {
  test.skip(!!test.info().project.use.isMobile, 'Sets its own sizes, so once is enough');
  await page.setViewportSize(DUO.folded);
  await openCaffeine(page);
  await button(page, 'Custom').click();
  const own = dialog(page, 'Add your own');
  await own.getByLabel('Name').fill('Mate');
  await own.getByRole('button', { name: 'More servings' }).click();
  await own.getByLabel('Name').focus();
  for (const size of [DUO_BETWEEN, DUO.unfolded, DUO_BETWEEN, DUO.folded]) {
    await resizeTo(page, size);
    await expect(own.getByLabel('Name')).toHaveValue('Mate');
    await expect(own.getByLabel('Name')).toBeFocused();
    await expect(own.getByRole('spinbutton', { name: 'Servings' })).toHaveValue('2');
  }
});

/** Where there is room for two columns: an unfolded phone, a tablet and a desktop. */
const WIDE = [DUO.unfolded, DUO.unfoldedSideways, FOLD.unfolded, FOLD.unfoldedSideways, DESKTOP];

test('everything is in reach at every size, and stands beside the curve where it can', async ({
  page,
}) => {
  test.skip(!!test.info().project.use.isMobile, 'Sets its own sizes, so once is enough');
  await openCaffeine(page);
  await changeSettings(page, {
    caffeinePresets: [
      { id: 'long', label: 'A drink with quite a long name from far away', caffeineMg: 1900 },
      { id: 'tea', label: 'Tea', caffeineMg: 40 },
    ],
  });
  await button(page, /^Add A drink with/).click();
  await expect(page.getByText('1,500 mg over')).toBeVisible();
  const today = page.getByRole('region', { name: 'Today' });
  for (const [name, size] of Object.entries(PAGE_SIZES))
    await test.step(`${name}, ${size.width} × ${size.height}`, async () => {
      await resizeTo(page, size);
      const sideways = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(sideways).toBe(0);
      const drawn = await curve(page).boundingBox();
      const listed = await today.boundingBox();
      if (!drawn || !listed) throw new Error('The curve or the drinks are not shown');
      // The curve fits its card, also after the page got narrower.
      expect(drawn.x + drawn.width).toBeLessThanOrEqual(size.width - 16);
      if (WIDE.some(({ width, height }) => width === size.width && height === size.height)) {
        expect(listed.x).toBeGreaterThan(drawn.x + drawn.width);
        await page.evaluate(() => window.scrollTo(0, 0));
        await expect(curve(page)).toBeInViewport();
        await expect(today).toBeInViewport();
      }
      await button(page, /^More/).click();
      const form = dialog(page, 'Add a drink');
      const add = form.getByRole('button', { name: 'Add 1,900 mg' });
      await settled(add);
      await expect(add).toBeInViewport({ ratio: 0.99 });
      await page.keyboard.press('Escape');
      await expect(form).toHaveCount(0);
    });
});

/**
 * Goes by the minute from eight hours before bedtime until one after it, and returns when "Now" lay
 * over "Bedtime" or over the line for bedtime. It sets the clock in the page: one step takes far
 * less time than a call to it. `midnight` starts the day, and `bedtime` is in minutes after it.
 */
const acrossBedtime = (page: Page, midnight: number, bedtime: number) =>
  page.evaluate(
    async ([midnight, bedtime]) => {
      const svg = document.querySelector('[data-part=bedtime]')?.closest('svg');
      const part = (name: string) => svg?.querySelector(`[data-part=${name}]`) as Element;
      const word = (text: string) =>
        [...(svg?.querySelectorAll('text') ?? [])].find(({ textContent }) => textContent === text);
      const place = () => part('now').getAttribute('x1');
      const clock = Date.now;
      const problems: string[] = [];
      const rows = { one: 0, two: 0 };
      for (let minute = 2; minute < 1440; minute++) {
        // A bedtime just after midnight has its evening at the end of the same day.
        if ((minute - bedtime + 480 + 1440) % 1440 > 540) continue;
        const before = place();
        Date.now = () => midnight + minute * 60_000;
        // What the page listens to for a clock that went on while it slept.
        document.dispatchEvent(new Event('visibilitychange'));
        // React draws it before the next task. Waiting for one would take most of the time.
        for (let turn = 0; place() === before; turn++) {
          if (turn === 100) throw new Error('The chart did not follow the clock');
          await Promise.resolve();
        }
        const now = word('Now')?.getBoundingClientRect();
        const bed = word('Bedtime')?.getBoundingClientRect();
        if (!now || !bed) throw new Error('The labels are not shown');
        const at = new Date(Date.now()).toISOString().slice(11, 16);
        const isBeside = now.bottom > bed.top && bed.bottom > now.top;
        rows[isBeside ? 'one' : 'two']++;
        if (isBeside && now.right > bed.left && bed.right > now.left)
          problems.push(`${at}: over “Bedtime”`);
        const line = part('bedtime').getBoundingClientRect();
        if (now.right > line.left && now.left < line.right && now.bottom > line.top)
          problems.push(`${at}: over the line for bedtime`);
      }
      Date.now = clock;
      return { problems, rows };
    },
    [midnight, bedtime] as const,
  );

test.describe('“Now” and “Bedtime” stay apart at any time', () => {
  test.describe.configure({ mode: 'parallel' });
  // Whether they fit side by side changes a few hours before bedtime, at another minute for each
  // width and size of the text. Just after midnight, bedtime is at the other end of the chart.
  for (const [bedtime, minutes] of [
    ['22:30', 1350],
    ['00:40', 40],
  ] as const)
    for (const zoom of [1, 1.3, 2])
      test(`with text at ${zoom}×, to bed at ${bedtime}`, async ({ page }) => {
        test.skip(!!test.info().project.use.isMobile, 'Sets its own sizes, so once is enough');
        const midnight = Date.parse('2026-12-16T00:00:00Z');
        await page.clock.setFixedTime(midnight + 60_000);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await zoomText(page, zoom);
        await signUp(page, 'UTC', '/insights');
        await button(page, 'Add Matcha, 70 mg').click({ timeout: APP_LOAD_TIMEOUT });
        await changeSettings(page, { bedtime });
        await expect(curve(page)).toBeVisible();
        await setTextZoom(page, zoom);
        await expect(page.locator('html')).toHaveCSS('--text-zoom', String(zoom));
        // A page that wakes asks the server for news, which here would be at every step.
        await page.context().setOffline(true);
        for (const [name, size] of Object.entries({
          folded: FOLD.folded,
          'folded sideways': FOLD.foldedSideways,
          unfolded: FOLD.unfolded,
        }))
          await test.step(name, async () => {
            await resizeTo(page, size);
            // The curve follows the clock only while it is on screen.
            await curve(page).scrollIntoViewIfNeeded();
            const { problems, rows } = await acrossBedtime(page, midnight, minutes);
            expect(problems).toEqual([]);
            // Both ways to place them came up, or the time went by without the chart.
            expect(rows.one).toBeGreaterThan(0);
            expect(rows.two).toBeGreaterThan(0);
          });
      });
});
