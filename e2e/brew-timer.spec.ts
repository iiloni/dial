import { DUO, DUO_BETWEEN, FOLD, PAGE_SIZES } from './devices';
import { expect, type Page, test } from './fixtures';
import {
  APP_LOAD_TIMEOUT,
  addAccount,
  expectPageOf,
  settled,
  signOutAccount,
  signUp,
  switchAccount,
} from './helpers';

const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const digits = (page: Page) => page.getByRole('timer');
const inDock = (page: Page) => press(page, 'Back to the brew, timer running');

/** The time shown, in seconds. */
async function shown(page: Page) {
  const text = (await digits(page).textContent()) ?? '';
  return text.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
}
/** What the device keeps, which says whether a timer is still the same one. */
const stored = (page: Page) =>
  page.evaluate(() =>
    Object.keys(localStorage)
      .filter((key) => key.startsWith('dial-brew-timer:'))
      .map((key) => JSON.parse(localStorage.getItem(key) ?? 'null') as { id: number; run: number }),
  );

async function openTimer(page: Page) {
  await page.goto('/brew');
  await expect(press(page, 'Start')).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
}

test('times a shot over a reload and other pages, and resets with Undo', async ({ page }) => {
  await signUp(page);
  // Two taps from opening the app.
  await press(page, 'Brew').click();
  await press(page, 'Start').click();
  const started = Date.now();
  await expect.poll(() => shown(page)).toBeGreaterThan(0.4);
  await press(page, 'First drip').click();
  await expect(page.getByText(/^First drip \d\.\d$/)).toBeVisible();

  await page.reload();
  await expect(press(page, 'Pause')).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
  expect(Math.abs((await shown(page)) - (Date.now() - started) / 1000)).toBeLessThan(0.7);

  await press(page, 'Back').click();
  await expect(inDock(page)).toHaveText(/^0:\d\d$/);
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page).toHaveURL(/\/settings/);
  await inDock(page).click();
  await expect(page).toHaveURL(/\/brew$/);
  await expect(inDock(page)).toHaveCount(0);

  await press(page, 'Pause').click();
  const paused = await digits(page).textContent();
  await page.reload();
  await expect(press(page, 'Resume')).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
  await expect(digits(page)).toHaveText(paused as string);

  await press(page, 'Reset').click();
  await expect(digits(page)).toHaveText('0.0');
  await press(page, 'Undo').click();
  await expect(digits(page)).toHaveText(paused as string);
  await page.goto('/');
  await expect(press(page, 'Brew')).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
  await expect(inDock(page)).toHaveCount(0);
});

test('what it times stays picked after a reload and a reset', async ({ page }) => {
  await signUp(page);
  await openTimer(page);
  await press(page, 'Immersion').click();
  await press(page, 'Start').click();
  await page.reload();
  await expect(press(page, 'Release')).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
  await press(page, 'Pause').click();
  // By the keyboard, whose click some browsers dress up as a pointer's.
  await press(page, 'Reset').focus();
  await page.keyboard.press('Enter');
  await expect(press(page, 'Start')).toBeVisible();
  await expect(press(page, 'Immersion')).toHaveAttribute('aria-pressed', 'true');
});

test('folding while it runs restarts nothing and loses no tap', async ({ page }) => {
  await signUp(page);
  await page.setViewportSize(DUO.folded);
  await openTimer(page);
  await press(page, 'Start').click();
  const [before] = await stored(page);
  await digits(page).evaluate((element) => element.setAttribute('data-same', ''));

  for (const size of [DUO_BETWEEN, DUO.unfoldedSideways, DUO_BETWEEN, DUO.folded, FOLD.unfolded]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(200);
  }
  await expect(page.locator('[data-same]')).toHaveCount(1);
  expect((await stored(page))[0]).toMatchObject({ id: before?.id, run: before?.run });
  await expect(press(page, 'Pause')).toBeVisible();

  // The finger is down as the phone folds, and lifts where the button no longer is.
  await page.setViewportSize(DUO.unfoldedSideways);
  await page.waitForTimeout(300);
  await press(page, 'Pause').hover();
  await page.mouse.down();
  await page.setViewportSize(DUO.folded);
  await page.waitForTimeout(300);
  await page.mouse.move(20, 400);
  await page.mouse.up();
  await expect(press(page, 'Resume')).toBeVisible();
});

test('the digits, the buttons and Save fit at every size', async ({ page }) => {
  test.skip(!!test.info().project.use.isMobile, 'Sets its own sizes, so once is enough');
  await signUp(page);
  await openTimer(page);
  await press(page, 'Start').click();
  for (const [name, size] of Object.entries(PAGE_SIZES))
    await test.step(`${name}, ${size.width} × ${size.height}`, async () => {
      await page.setViewportSize(size);
      await page.waitForTimeout(300);
      for (const target of [press(page, 'First drip'), press(page, 'Pause')]) {
        const box = await settled(target);
        expect(box.height).toBeGreaterThanOrEqual(64);
        expect(box.width).toBeGreaterThanOrEqual(72);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(size.width);
        await target.click({ trial: true });
      }
      const time = await settled(digits(page));
      expect(time.y).toBeGreaterThanOrEqual(0);
      // The longest times there are must fit on their line too.
      const spare = await digits(page).evaluate((element) =>
        ['59:59.9', '71:59:59'].map((text, hours) => {
          const copy = element.firstElementChild?.cloneNode() as HTMLElement;
          copy.textContent = text;
          copy.toggleAttribute('data-hours', hours > 0);
          copy.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap';
          element.append(copy);
          const { width } = copy.getBoundingClientRect();
          copy.remove();
          return element.clientWidth - width;
        }),
      );
      expect(Math.min(...spare)).toBeGreaterThanOrEqual(0);
      const { bottom } = await page
        .getByRole('region', { name: 'Brew timer' })
        .evaluate((element) => element.getBoundingClientRect());
      const dock = await page
        .locator('[data-dock]')
        .boundingBox({ timeout: 1 })
        .catch(() => null);
      // Save is in the dock, or under the timer with its gap (`BrewFrame`).
      if (dock) expect(bottom).toBeLessThan(dock.y);
      else expect(bottom + 16 + 56).toBeLessThanOrEqual(size.height);
    });
});

test('is the same timer in every tab', async ({ page, context }) => {
  await signUp(page);
  await openTimer(page);
  const other = await context.newPage();
  await openTimer(other);
  await press(page, 'Start').click();
  await expect(press(other, 'Pause')).toBeVisible();
  await press(other, 'Pause').click();
  await expect(press(page, 'Resume')).toBeVisible();
  expect(await digits(page).textContent()).toBe(await digits(other).textContent());
});

test('stays with its account, and goes as that signs out', async ({ page }) => {
  const ada = await signUp(page);
  await openTimer(page);
  await press(page, 'Start').click();
  await expect(press(page, 'Pause')).toBeVisible();
  const bob = await addAccount(page);
  await expect(inDock(page)).toHaveCount(0);
  await expect(press(page, 'Brew')).toBeVisible();
  await switchAccount(page, ada);
  await expectPageOf(page, ada);
  await expect(inDock(page)).toBeVisible();
  await signOutAccount(page, ada);
  await expectPageOf(page, bob);
  await expect(inDock(page)).toHaveCount(0);
  expect(await stored(page)).toEqual([]);
});

test('keeps the screen on while it runs, and asks again when the page comes back', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const log: string[] = [];
    Object.assign(window, { wakeLog: log });
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        request: async () => {
          log.push('on');
          const lock = new EventTarget() as EventTarget & { release: () => Promise<void> };
          lock.release = async () => {
            log.push('off');
            lock.dispatchEvent(new Event('release'));
          };
          return lock;
        },
      },
    });
  });
  const log = () => page.evaluate(() => (window as unknown as { wakeLog: string[] }).wakeLog);
  const setVisibility = (state: 'visible' | 'hidden') =>
    page.evaluate((value) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value });
      Object.defineProperty(document, 'hidden', { configurable: true, value: value === 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
  await signUp(page);
  await openTimer(page);
  await press(page, 'Start').click();
  await expect.poll(log).toEqual(['on']);
  await setVisibility('hidden');
  await expect.poll(log).toEqual(['on', 'off']);
  await setVisibility('visible');
  await expect.poll(log).toEqual(['on', 'off', 'on']);
  // Two presses closer than this are one wet finger's.
  await page.waitForTimeout(300);
  await press(page, 'Pause').click();
  await expect.poll(log).toEqual(['on', 'off', 'on', 'off']);
});
