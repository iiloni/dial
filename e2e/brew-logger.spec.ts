import { openBar } from './barStock';
import { DUO, DUO_BETWEEN, FOLD } from './devices';
import { expect, type Page, test } from './fixtures';
import {
  APP_LOAD_TIMEOUT,
  addAccount,
  disconnect,
  expectAgreement,
  expectPageOf,
  expectReachable,
  settled,
  signOutAccount,
  switchAccount,
} from './helpers';
import { testEverySize } from './sizes';

// The logger as someone uses it, on a real device's storage and connection. What each field does and
// what a brew is saved with is in `BrewLogger.test.tsx` and `brewForm.test.ts`.

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' });
const field = (page: Page, name: string) =>
  page.getByRole('group', { name, exact: true }).getByRole('spinbutton');
const toast = (page: Page, text: string) =>
  page.locator('[data-sonner-toast]').filter({ hasText: text });
const question = (page: Page) => page.getByRole('dialog', { name: 'How did it taste?' });
const card = (page: Page, name: string) => page.getByRole('article', { name, exact: true });

const KENYA = { name: 'Kenya', pulled: 4.3 };
const pullKenya = (page: Page) => button(page, 'Pull Kenya with Machine').click();

/** Answers it once a second touch of Save would no longer be ignored. */
async function answer(page: Page, taste: string) {
  await settled(question(page));
  await expect(async () => {
    await question(page).getByRole('button', { name: taste, exact: true }).click();
    await expect(
      question(page).getByRole('button', { name: taste, exact: true, pressed: true }),
    ).toBeVisible({ timeout: 300 });
  }).toPass();
}

async function skip(page: Page) {
  await expect(question(page)).toBeVisible();
  await expect(async () => {
    // The try before may have closed it, only slower than this waits.
    if ((await question(page).count()) > 0)
      await question(page).getByRole('button', { name: 'Skip' }).click({ timeout: 1000 });
    await expect(question(page)).toHaveCount(0, { timeout: 1000 });
  }).toPass();
}

test('an unchanged espresso takes four taps offline, and Undo brings it back', async ({
  page,
  context,
}) => {
  const { account } = await openBar(page, [KENYA]);
  await expectAgreement(page, account, ['bags', 'brewLogs']);
  const reconnect = await disconnect(context);
  // From the Bar: Pull, Start, Save and the taste.
  await pullKenya(page);
  await button(page, 'Start').click();
  // Some of a shot. How much depends on how busy the machine is.
  await expect
    .poll(async () => Number(await page.getByRole('timer').textContent()))
    .toBeGreaterThan(1);
  await button(page, 'Save').click();
  await expect(page).toHaveURL(/\/$/);
  await answer(page, 'Balanced');
  await question(page).getByRole('button', { name: 'Done' }).click();
  await expect(question(page)).toHaveCount(0);
  await expect(card(page, 'Kenya').getByText('214 g')).toBeVisible();
  const saved = await page.evaluate(async () => {
    const { brewLogs } = await import(/* @vite-ignore */ '/src/lib/synced/brewLogs.ts');
    const rows = [...brewLogs.values()] as { previousBrewId: string; brewTimeSeconds: number }[];
    return rows.find(({ previousBrewId }) => previousBrewId)?.brewTimeSeconds;
  });
  expect(saved).toBeGreaterThanOrEqual(1);

  await toast(page, 'Brew saved').getByRole('button', { name: 'Undo' }).click();
  await expect(page).toHaveURL(/\/brew/);
  await expect(button(page, 'Resume')).toBeVisible();
  await expect(field(page, 'Shot time')).toHaveValue(String(saved));
  await button(page, 'Back').click();
  await expect(card(page, 'Kenya').getByText('232 g')).toBeVisible();
  await button(page, 'Resume').click();
  await button(page, 'Save').click();
  await skip(page);
  await expect(card(page, 'Kenya').getByText('214 g')).toBeVisible();
  await reconnect();
  await expectAgreement(page, account, ['bags', 'brewLogs', 'caffeineEntries']);
});

test('a double tap on Save is one brew, and answers nothing', async ({ page }) => {
  const { account } = await openBar(page, [KENYA]);
  await pullKenya(page);
  await button(page, 'Save').dblclick();
  // The second tap must not have closed it either, which takes a moment to see.
  await expect(question(page)).toBeVisible();
  await page.waitForTimeout(1000);
  await expect(question(page)).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await expect(question(page).getByRole('button', { pressed: true })).toHaveCount(0);
  await skip(page);
  await expect(card(page, 'Kenya').getByText('214 g')).toBeVisible();
  await expectAgreement(page, account, ['bags', 'brewLogs', 'caffeineEntries']);
});

test('a brew that is left comes back after a reload, a fold and another account', async ({
  page,
}) => {
  const { account } = await openBar(page, [KENYA, { name: 'Brazil' }]);
  await page.setViewportSize(DUO.folded);
  await pullKenya(page);
  await field(page, 'Yield').fill('41,5');
  // The number is still being typed as the phone unfolds.
  for (const size of [DUO_BETWEEN, DUO.unfoldedSideways, FOLD.unfolded, DUO.folded]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(200);
  }
  await expect(field(page, 'Yield')).toHaveValue('41,5');
  await button(page, 'More dose').click();
  await expect(field(page, 'Yield')).toHaveValue('41.5');
  await button(page, 'Iced').click();
  await page.reload();
  await expect(field(page, 'Yield')).toHaveValue('41.5', { timeout: APP_LOAD_TIMEOUT });
  await expect(field(page, 'Dose')).toHaveValue('18.1');
  await expect(button(page, 'Iced')).toHaveAttribute('aria-pressed', 'true');

  const bob = await addAccount(page);
  await expect(button(page, 'Brew')).toBeVisible();
  await expect(button(page, 'Resume')).toHaveCount(0);
  await switchAccount(page, account);
  await expectPageOf(page, account);
  await button(page, 'Resume').click();
  await expect(field(page, 'Yield')).toHaveValue('41.5');

  // Another brew takes its place, and Undo gives it back.
  await button(page, 'Back').click();
  await button(page, 'Pull Brazil with Machine').click();
  await expect(field(page, 'Dose')).toHaveValue('18.0');
  await toast(page, 'Put away the unsaved brew').getByRole('button', { name: 'Undo' }).click();
  await expect(field(page, 'Dose')).toHaveValue('18.1');
  await signOutAccount(page, account);
  await expectPageOf(page, bob);
  const kept = () =>
    page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('dial-brew-')));
  await expect.poll(kept).toEqual([]);
});

test('two tabs with one brew save it once', async ({ page, context }) => {
  const { account } = await openBar(page, [KENYA]);
  await pullKenya(page);
  await button(page, 'More dose').click();
  const other = await context.newPage();
  await other.goto('/brew');
  await expect(field(other, 'Dose')).toHaveValue('18.1', { timeout: APP_LOAD_TIMEOUT });
  await button(other, 'Save').click();
  await expect(question(other)).toBeVisible();
  // The first tab lets go of it.
  await expect(page).toHaveURL(/\/$/);
  await expect(card(page, 'Kenya').getByText('213.9 g')).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
  await expectAgreement(page, account, ['bags', 'brewLogs']);
});

test('a dose from the freezer and one from a finished bag are saved and corrected', async ({
  page,
}) => {
  const { account, machine, ids } = await openBar(page, [
    { name: 'Jar', frozen: 250 },
    { ...KENYA, grams: 30 },
  ]);
  const [jar] = ids;
  await page.goto(`/brew?bag=${jar}&brewer=${machine}`);
  await expect(page.getByRole('switch', { name: 'Ground from frozen' })).toBeChecked({
    timeout: APP_LOAD_TIMEOUT,
  });
  await button(page, 'Save').click();
  await skip(page);

  // 12 g are left: the brew is logged as it was made, and the bag is empty.
  await pullKenya(page);
  await expect(page.getByText('Only 12 g left')).toBeVisible();
  await button(page, 'Save').click();
  await answer(page, 'Watery');
  await question(page).getByRole('button', { name: 'Done' }).click();
  await button(page, 'Finish bag').click();
  await expect(card(page, 'Kenya')).toHaveCount(0);

  const brew = await page.evaluate(async () => {
    const { brewLogs } = await import(/* @vite-ignore */ '/src/lib/synced/brewLogs.ts');
    const rows = [...brewLogs.values()] as { id: string; deductedGrams: number }[];
    return rows.find(({ deductedGrams }) => deductedGrams === 12)?.id;
  });
  await page.goto(`/brew?edit=${brew}`);
  await expect(field(page, 'Dose')).toHaveValue('18.0', { timeout: APP_LOAD_TIMEOUT });
  await field(page, 'Dose').fill('11');
  await button(page, 'Save').click();
  await expect(toast(page, 'Changes saved')).toBeVisible();
  await expectAgreement(page, account, ['bags', 'brewLogs', 'freezeIntervals', 'caffeineEntries']);
});

test('the timer stays in view while the fields scroll on an upright phone', async ({ page }) => {
  await openBar(page, [KENYA]);
  await page.setViewportSize(DUO.folded);
  await pullKenya(page);
  const digits = page.getByRole('timer');
  await settled(digits);
  await page.getByRole('group', { name: 'Servings' }).scrollIntoViewIfNeeded();
  await expect(digits).toBeInViewport({ ratio: 1 });
  await button(page, 'Start').click({ trial: true });
  // What has the focus is below the timer, and above the dock.
  await field(page, 'Dose').focus();
  await field(page, 'Dose').click({ trial: true });
  // A keyboard on Android leaves too little for both.
  await page.setViewportSize({ width: 393, height: 480 });
  await page.waitForTimeout(300);
  await page.getByRole('group', { name: 'Servings' }).scrollIntoViewIfNeeded();
  await expect(digits).not.toBeInViewport();
});

testEverySize('The timer, a field and Save are', {
  open: async (page) => {
    await openBar(page, [KENYA]);
    await pullKenya(page);
  },
  check: async (page) => {
    await page.evaluate(() => window.scrollTo(0, 0));
    for (const target of [
      page.getByRole('timer'),
      button(page, 'Start'),
      // Its label is what a finger hits.
      page.getByRole('group', { name: 'Dose', exact: true }).locator('label'),
      button(page, 'More dose'),
      button(page, 'Save'),
      button(page, 'Back'),
    ])
      await expectReachable(page, target);
    // Down at the last field, Save is still there.
    const last = button(page, 'More servings');
    await last.scrollIntoViewIfNeeded();
    await expectReachable(page, last);
    await expectReachable(page, button(page, 'Save'));
  },
});
