import { DUO, DUO_BETWEEN, PAGE_SIZES } from './devices';
import { expect, type Page, test } from './fixtures';
import { APP_LOAD_TIMEOUT, disconnect, expectAgreement, settled, signUp } from './helpers';

// The Gear tab, a grinder with its Burr & Zero Log and a brewer, with the taps someone makes. What
// each write does to the rows is tested in `cellar-sync.spec.ts`.

// Each has an account of its own.
test.describe.configure({ mode: 'parallel' });

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' });
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true });
const toast = (page: Page, text: string) =>
  page.locator('[data-sonner-toast]').filter({ hasText: text });

async function openGear(page: Page) {
  const account = await signUp(page, undefined, '/cellar?view=gear');
  await expect(page.getByRole('heading', { name: 'No grinders yet' })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
  return account;
}

async function addGrinder(page: Page, name = 'Niche') {
  await button(page, 'New grinder').click();
  const sheet = dialog(page, 'New grinder');
  await sheet.getByRole('textbox', { name: 'Name' }).fill(name);
  await sheet.getByRole('button', { name: '0.1', exact: true }).click();
  await sheet.getByRole('button', { name: 'Add grinder' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(button(page, new RegExp(`^${name}`))).toBeVisible();
}

test('gear is added, logged and put away offline, and the server gets it all', async ({
  page,
  context,
}) => {
  const account = await openGear(page);
  const reconnect = await disconnect(context);
  await addGrinder(page);

  await button(page, 'New brewer').click();
  await button(page, 'AeroPress').click();
  await button(page, 'Add brewer').click();
  await expect(button(page, /^AeroPress.*1:14 · 88 °C/)).toBeVisible();

  await button(page, /^Niche/).click();
  await button(page, /^Adjust zero point/).click();
  const zero = dialog(page, 'Adjust zero point');
  await zero.getByRole('spinbutton', { name: 'The same grind now reads' }).fill('1.5');
  await page.keyboard.press('Enter');
  await expect(zero.getByText('A grind that was 20.0. The same grind is now 21.5.')).toBeVisible();
  await zero.getByRole('button', { name: 'Log it' }).click();
  await expect(button(page, /^Adjusted zero point/)).toBeVisible();

  await button(page, /^Swap burrs/).click();
  await dialog(page, 'Swap burrs').getByRole('button', { name: 'Log the swap' }).click();
  await expect(button(page, /^Swapped burrs/)).toBeVisible();
  // Undo is over the open view, and leaves it open.
  await toast(page, 'Swapped burrs').getByRole('button', { name: 'Undo' }).click();
  await expect(button(page, /^Swapped burrs/)).toHaveCount(0);

  await button(page, 'Archive grinder').click();
  await expect(button(page, 'Bring it back')).toBeVisible();
  await button(page, 'Close').click();
  await button(page, '1 archived').click();
  await expect(button(page, /^Niche/)).toBeVisible();

  await reconnect();
  await expectAgreement(page, account, ['grinders', 'burrZeroEvents', 'brewers']);
});

test('a form survives a fold, and closing it can be undone', async ({ page }) => {
  await openGear(page);
  await page.setViewportSize(DUO.folded);
  await button(page, 'New grinder').click();
  const sheet = dialog(page, 'New grinder');
  const name = sheet.getByRole('textbox', { name: 'Name' });
  await name.fill('Niche');
  for (const size of [DUO_BETWEEN, DUO.unfolded, DUO_BETWEEN, DUO.folded]) {
    await page.setViewportSize(size);
    await expect(name).toHaveValue('Niche');
    await expect(name).toBeFocused();
  }
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await toast(page, 'Discarded Niche').getByRole('button', { name: 'Undo' }).click();
  await expect(name).toHaveValue('Niche');
});

// In parts, because every size opens and closes a view and a sheet.
const SIZES = Object.entries(PAGE_SIZES);
for (const [part, sizes] of [
  ['an iPhone Duo', SIZES.filter(([name]) => name.startsWith('duo'))],
  ['a Z Fold', SIZES.filter(([name]) => name.startsWith('fold'))],
  ['the rest', SIZES.filter(([name]) => !/^(duo|fold)/.test(name))],
] as const)
  test(`the list, a grinder and its log are in reach at every size of ${part}`, async ({
    page,
  }) => {
    test.skip(!!test.info().project.use.isMobile, 'Sets its own sizes, so once is enough');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openGear(page);
    await addGrinder(page, 'A grinder with quite a long name from far away');
    for (const [name, size] of sizes)
      await test.step(`${name}, ${size.width} × ${size.height}`, async () => {
        await page.setViewportSize(size);
        await page.waitForTimeout(300);
        await expect(button(page, 'New grinder')).toBeInViewport({ ratio: 0.99 });
        const sideways = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(sideways).toBe(0);
        await button(page, /^A grinder/).click();
        await button(page, /^Adjust zero point/).click();
        const sheet = dialog(page, 'Adjust zero point');
        const amount = sheet.getByRole('button', { name: 'More the same grind now reads' });
        await settled(amount);
        await amount.click();
        await amount.click();
        await expect(sheet.getByText(/is now 20\.1/)).toBeInViewport({ ratio: 0.99 });
        await expect(sheet.getByRole('button', { name: 'Log it' })).toBeInViewport({ ratio: 0.99 });
        await expect(amount).toBeInViewport({ ratio: 0.99 });
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);
        await button(page, 'Close').click();
        await expect(page).toHaveURL(/\/cellar\?view=gear$/);
      });
  });
