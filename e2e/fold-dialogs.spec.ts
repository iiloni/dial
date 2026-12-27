import { openBar } from './barStock';
import { expect, type Page, test } from './fixtures';
import { settled } from './helpers';
import { resizeTo } from './sizes';

const WIDE = { width: 1440, height: 900 };
const FOLDED = { width: 382, height: 580 };

/** Opens a bag beside the page. */
async function openPane(page: Page) {
  await page.setViewportSize(WIDE);
  const { ids } = await openBar(page, [{ name: 'Kenya' }]);
  await page.evaluate(async (id) => {
    const { openDetail } = await import(/* @vite-ignore */ '/src/lib/detailView.ts');
    openDetail({ kind: 'bag', id });
  }, ids[0]);
  const pane = page.getByRole('complementary', { name: 'Kenya' });
  await settled(pane);
  return pane;
}

test.beforeEach(({ isMobile }) => {
  test.skip(isMobile, 'Sets its own sizes, so once is enough');
});

for (const { opener, role, name, inside, close } of [
  {
    opener: 'Delete bag',
    role: 'alertdialog',
    name: /^Delete/,
    inside: 'Delete bag',
    close: 'Cancel',
  },
  { opener: 'Edit bag', role: 'dialog', name: 'Edit bag', inside: 'Save', close: 'Close' },
  { opener: 'Freeze', role: 'dialog', name: 'Freeze', inside: /^Freeze/, close: 'Close' },
] as const)
  test(`"${opener}" stays in front of its bag as a phone folds, and closes first`, async ({
    page,
  }) => {
    const pane = await openPane(page);
    const from = pane.getByRole('button', { name: opener, exact: true });
    await from.click();
    const front = page.getByRole(role, { name });
    await settled(front);
    await resizeTo(page, FOLDED);

    const sheet = page.locator('[data-sheet]', { hasText: 'About this coffee' });
    await expect(sheet).toBeVisible();
    // A trial click fails where something else would take it, and `getByRole` where it is hidden
    // from a screen reader.
    await front.getByRole('button', { name: inside }).last().click({ trial: true });
    await expect
      .poll(() => front.evaluate((element) => element.contains(document.activeElement)))
      .toBe(true);

    // The view under it is no dialog yet, and still there after another fold and back.
    await resizeTo(page, WIDE);
    await resizeTo(page, FOLDED);
    const before = await settled(sheet);
    await front.getByRole('button', { name: close, exact: true }).click();
    await expect(front).toHaveCount(0);

    // Now the bag is the dialog, where it was, with the focus in it.
    const bag = page.getByRole('dialog', { name: 'Kenya', exact: true });
    await expect(bag).toBeVisible();
    expect(await settled(bag)).toEqual(before);
    await expect
      .poll(() => bag.evaluate((element) => element.contains(document.activeElement)))
      .toBe(true);
    // A question hands it to nothing in particular, with or without a fold.
    if (role === 'dialog')
      await expect(bag.getByRole('button', { name: opener, exact: true })).toBeFocused();
    await expect(page).toHaveURL(/bag=/);
    await page.keyboard.press('Escape');
    await expect(bag).toHaveCount(0);
    await expect(page).not.toHaveURL(/bag=/);
  });

test('Escape closes what is in front first, and a bag deleted from there goes with its sheet', async ({
  page,
}) => {
  const pane = await openPane(page);
  await pane.getByRole('button', { name: 'Edit bag' }).click();
  await settled(page.getByRole('dialog', { name: 'Edit bag' }));
  await resizeTo(page, FOLDED);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Edit bag' })).toHaveCount(0);
  const bag = page.getByRole('dialog', { name: 'Kenya', exact: true });
  await expect(bag).toBeVisible();

  await resizeTo(page, WIDE);
  await settled(pane);
  await pane.getByRole('button', { name: 'Delete bag' }).click();
  await settled(page.getByRole('alertdialog'));
  await resizeTo(page, FOLDED);
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete bag' }).click();
  await expect(page.locator('[data-sheet]')).toHaveCount(0);
  await expect(page).not.toHaveURL(/bag=/);
  // Nothing invisible is left over the page.
  await page.getByRole('link', { name: 'Cellar' }).click();
  await expect(page).toHaveURL(/\/cellar/);
});
