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
    await page.setViewportSize(size);
    await page.waitForTimeout(200);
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
      await page.setViewportSize(size);
      await page.waitForTimeout(300);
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
