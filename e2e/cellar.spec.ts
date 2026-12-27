import { DUO, DUO_BETWEEN } from './devices';
import { expect, type Page, test } from './fixtures';
import { APP_LOAD_TIMEOUT, disconnect, expectAgreement, settled, signUp } from './helpers';
import { resizeTo, testEverySize } from './sizes';
import { setTextZoom, zoomText } from './textZoom';

// The Beans tab and its open views, with the taps someone makes. What each write does to the rows is
// tested in `cellar-sync.spec.ts`.

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' });
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true });
const toast = (page: Page, text: string) =>
  page.locator('[data-sonner-toast]').filter({ hasText: text });

type Box = { x: number; y: number; width: number; height: number };

async function openCellar(page: Page) {
  const account = await signUp(page, undefined, '/cellar');
  await expect(page.getByRole('heading', { name: 'No coffee yet' })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
  return account;
}

/** The first bag of a new coffee, through its form. */
async function addFirst(page: Page, name = 'Kenya') {
  await button(page, 'New bag').click();
  const sheet = dialog(page, 'New bag');
  await sheet.getByRole('textbox', { name: 'Name' }).fill(name);
  await sheet.getByRole('button', { name: 'Add 250 g' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^250 g/ })).toBeVisible();
}

test('a coffee and its bags are added and used offline, and the server gets it all', async ({
  page,
  context,
}) => {
  const account = await openCellar(page);
  const reconnect = await disconnect(context);
  await addFirst(page);

  // Another bag of it: New bag, the coffee, Add.
  await button(page, 'New bag').click();
  await dialog(page, 'Which coffee?')
    .getByRole('button', { name: /^Kenya/ })
    .click();
  await button(page, 'Add 250 g').click();
  await expect(page.getByRole('button', { name: /^250 g/ })).toHaveCount(2);

  await page
    .getByRole('button', { name: /^250 g/ })
    .first()
    .click();
  await button(page, 'Freeze').click();
  const freeze = dialog(page, 'Freeze');
  await freeze.getByText('Half, 125 g').click();
  await expect(freeze.getByText('Leaves 125 g + 125 g frozen')).toBeVisible();
  await freeze.getByRole('button', { name: 'Freeze 125 g' }).click();
  await expect(toast(page, 'Froze 125 g: 125 g + 125 g frozen')).toBeVisible();

  // Undo is over the open view, and leaves it open.
  await toast(page, 'Froze 125 g').getByRole('button', { name: 'Undo' }).click();
  await expect(button(page, 'Thaw')).toHaveCount(0);
  await expect(button(page, 'Finish bag')).toBeVisible();

  await button(page, 'Freeze').click();
  await freeze.getByRole('button', { name: 'Freeze 250 g' }).click();
  await expect(toast(page, 'Froze 250 g: 250 g frozen')).toBeVisible();
  await button(page, 'Thaw').first().click();
  await dialog(page, 'Thaw').getByRole('button', { name: 'Thaw 250 g' }).click();
  await expect(toast(page, 'Thawed 250 g: 250 g')).toBeVisible();
  await button(page, 'Finish bag').click();
  await expect(toast(page, 'Finished Kenya')).toBeVisible();
  await expect(button(page, 'Reopen')).toBeVisible();

  await reconnect();
  await expectAgreement(page, account, ['coffees', 'bags', 'freezeIntervals']);
});

test('a form and what is typed in it survive a fold, and closing it can be undone', async ({
  page,
}) => {
  await openCellar(page);
  await page.setViewportSize(DUO.folded);
  await button(page, 'New bag').click();
  const sheet = dialog(page, 'New bag');
  const name = sheet.getByRole('textbox', { name: 'Name' });
  await name.fill('Kenya');
  for (const size of [DUO_BETWEEN, DUO.unfolded, DUO_BETWEEN, DUO.folded]) {
    await page.setViewportSize(size);
    await expect(name).toHaveValue('Kenya');
    await expect(name).toBeFocused();
  }
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await toast(page, 'Discarded the bag of Kenya').getByRole('button', { name: 'Undo' }).click();
  await expect(name).toHaveValue('Kenya');
});

test('a bag without brews has a bin, which asks first', async ({ page }) => {
  await openCellar(page);
  await addFirst(page);
  await page.getByRole('button', { name: /^250 g/ }).click();
  await button(page, 'Delete bag').click();
  const question = page.getByRole('alertdialog', { name: 'Delete this bag of Kenya?' });
  await expect(question.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(question).toHaveCount(0);
  await expect(button(page, 'Finish bag')).toBeVisible();

  await button(page, 'Delete bag').click();
  await question.getByRole('button', { name: 'Delete bag' }).click();
  await expect(button(page, 'Finish bag')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^250 g/ })).toHaveCount(0);
});

test('a long name leaves room for the bin, the pencil and Close with large text', async ({
  page,
}) => {
  test.skip(!!test.info().project.use.isMobile, 'Sets its own sizes, so once is enough');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await zoomText(page, 1);
  await openCellar(page);
  await addFirst(page, 'Ethiopia Yirgacheffe Kochere Natural Anaerobic');
  await page.getByRole('button', { name: /^250 g/ }).click();
  for (const zoom of [1, 1.3, 2])
    for (const size of [DUO.folded, { width: 393, height: 852 }]) {
      await setTextZoom(page, zoom);
      await resizeTo(page, size);
      const boxes = [];
      for (const name of ['Delete bag', 'Edit bag', 'Close']) {
        await expect(button(page, name)).toBeInViewport({ ratio: 1 });
        const box = await button(page, name).boundingBox();
        if (!box) throw new Error(`${name} has no box`);
        expect(box.width).toBeGreaterThanOrEqual(43.5);
        expect(box.height).toBeGreaterThanOrEqual(43.5);
        boxes.push(box);
      }
      const [bin, pencil, close] = boxes as [Box, Box, Box];
      // In one row, the bin with room beside it and never next to Close.
      expect(bin.y).toBeCloseTo(close.y, 0);
      expect(pencil.x - (bin.x + bin.width)).toBeGreaterThanOrEqual(7.5);
      expect(close.x).toBeGreaterThanOrEqual(pencil.x + pencil.width);
      // No word of the name is broken.
      const name = page.getByRole('heading', { name: /^Ethiopia/ });
      expect(await name.evaluate((each) => each.scrollWidth <= each.clientWidth)).toBe(true);
    }
});

test('a slash searches the coffees from any page, and Escape clears it', async ({ page }) => {
  test.skip(!!test.info().project.use.isMobile, 'A phone has no keyboard');
  await openCellar(page);
  await addFirst(page);
  await page.getByRole('link', { name: 'Insights' }).click();
  await expect(page).toHaveURL(/\/insights$/);
  await page.keyboard.press('/');
  const search = page.getByRole('searchbox', { name: 'Search coffees' });
  await expect(search).toBeFocused();
  await page.keyboard.type('zz');
  await expect(page.getByRole('heading', { name: 'No coffee matches' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(search).toHaveValue('');
  await expect(page.getByRole('button', { name: /^250 g/ })).toBeVisible();
});

testEverySize('the list, a view and its sheets are', {
  open: async (page) => {
    await openCellar(page);
    await addFirst(page, 'A coffee with quite a long name from far away');
  },
  check: async (page) => {
    for (const target of [button(page, 'Filter'), button(page, 'New bag')])
      await expect(target).toBeInViewport({ ratio: 0.99 });
    await page.getByRole('button', { name: /^250 g/ }).click();
    for (const name of ['Delete bag', 'Edit bag', 'Close'])
      await expect(button(page, name)).toBeInViewport({ ratio: 0.99 });
    await button(page, 'Freeze').click();
    const action = dialog(page, 'Freeze').getByRole('button', { name: 'Freeze 250 g' });
    await settled(action);
    await expect(action).toBeInViewport({ ratio: 0.99 });
    await page.keyboard.press('Escape');
    await expect(dialog(page, 'Freeze')).toHaveCount(0);
    await button(page, 'Close').click();
    await expect(page).toHaveURL(/\/cellar$/);
  },
});
