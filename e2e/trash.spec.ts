import { stock } from './barStock';
import { expect, type Page, test } from './fixtures';
import {
  APP_LOAD_TIMEOUT,
  disconnect,
  expectAgreement,
  expectPageOf,
  openAs,
  serverRows,
  settled,
  signUp,
  sql,
  type TestAccount,
} from './helpers';

// What was deleted and whose Undo is gone comes back from the Trash as it was, on every device.

const TRASH = '/settings/trash';
const COLLECTIONS = ['bags', 'freezeIntervals', 'brewLogs', 'caffeineEntries'] as const;
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' });
const restores = (page: Page) => page.getByRole('button', { name: /^Restore / });
const toast = (page: Page, text: string) =>
  page.locator('[data-sonner-toast]').filter({ hasText: text });

/** A bar with a brew from the counter, one from the freezer and a drink. */
async function openTrash(page: Page) {
  const account = await signUp(page, undefined, TRASH);
  await expect(page.getByRole('heading', { name: 'The trash is empty' })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
  const at = await stock(page, { bags: [{ name: 'Kenya' }, { name: 'Huila', frozen: 100 }] });
  const ids = await page.evaluate(
    async ({ ids, machine, grinderId, portion }) => {
      const { logBrew } = await import(/* @vite-ignore */ '/src/lib/brews.ts');
      const caffeine = await import(/* @vite-ignore */ '/src/lib/caffeine.ts');
      const now = new Date().toISOString();
      const made = { brewerId: machine, grinderId, grindSetting: 4.3, brewedAt: now };
      const counter = logBrew({ ...made, bagId: ids[0], doseGrams: 18, servings: 0.5 });
      const frozen = logBrew({
        ...made,
        bagId: ids[1],
        doseGrams: 16.5,
        previousBrewId: counter,
        groundFrozen: true,
        freezeIntervalId: portion,
      });
      const drink = { source: 'custom', label: 'Tea', caffeineMg: 47, consumedAt: now };
      return { counter, frozen, tea: caffeine.addCaffeineEntry(drink) } as Record<string, string>;
    },
    { ...at, portion: at.portions[0]?.id },
  );
  await expectAgreement(page, account, COLLECTIONS);
  return { account, at, ids };
}

const removeAll = (page: Page, ids: Record<string, string>) =>
  page.evaluate(async (ids) => {
    const { removeBrew } = await import(/* @vite-ignore */ '/src/lib/brewActions.ts');
    const { removeDrink } = await import(/* @vite-ignore */ '/src/lib/caffeineActions.ts');
    const { caffeineEntries } = await import(
      /* @vite-ignore */ '/src/lib/synced/caffeineEntries.ts'
    );
    removeBrew(ids.counter);
    removeBrew(ids.frozen);
    removeDrink(caffeineEntries.get(ids.tea));
  }, ids);

/** All that the server has, but for when it was last written. */
async function server(page: Page, account: TestAccount) {
  const all = await Promise.all(COLLECTIONS.map((each) => serverRows(page.request, account, each)));
  return all.map((rows) =>
    rows
      .map(({ updatedAt: _, ...row }) => row)
      .sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1)),
  );
}

test('what was deleted comes back offline after a restart, as it was, on another device too', async ({
  page,
  context,
  browser,
}) => {
  const { account, ids } = await openTrash(page);
  const before = await server(page, account);
  await removeAll(page, ids);
  await expect(restores(page)).toHaveCount(3);
  await expectAgreement(page, account, COLLECTIONS);
  expect(await server(page, account)).not.toEqual(before);
  await page.reload();
  await expectPageOf(page, account);
  await expect(restores(page)).toHaveCount(3, { timeout: APP_LOAD_TIMEOUT });
  await expect(toast(page, 'Deleted')).toHaveCount(0);

  const other = await browser.newContext();
  const device = await other.newPage();
  await openAs(device, account, TRASH);
  await expect(restores(device)).toHaveCount(3, { timeout: APP_LOAD_TIMEOUT });

  const reconnect = await disconnect(context);
  await button(page, /^Restore Kenya/).click();
  await expect(toast(page, 'Restored the brew of Kenya')).toBeVisible();
  await button(page, /^Restore Huila/).click();
  await button(page, /^Restore Tea/).click();
  await expect(page.getByRole('heading', { name: 'The trash is empty' })).toBeVisible();
  await reconnect();
  await expect(device.getByRole('heading', { name: 'The trash is empty' })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
  await expectAgreement(page, account, COLLECTIONS);
  await expectAgreement(device, account, COLLECTIONS);
  expect(await server(page, account)).toEqual(before);
  await other.close();
});

test('a brew comes back though its grinder is gone and the rest is put away', async ({ page }) => {
  const { account, at, ids } = await openTrash(page);
  await removeAll(page, ids);
  await page.evaluate(async ({ ids, machine, grinderId }) => {
    const { updateBag } = await import(/* @vite-ignore */ '/src/lib/bags.ts');
    const { updateBrewer } = await import(/* @vite-ignore */ '/src/lib/brewers.ts');
    const { deleteGrinder } = await import(/* @vite-ignore */ '/src/lib/grinders.ts');
    updateBag(ids[0], { finished: true });
    updateBrewer(machine, { name: 'Renamed', archived: true });
    deleteGrinder(grinderId);
  }, at);
  await expect(page.getByText(/^Machine/).first()).toBeVisible();
  await button(page, /^Restore Kenya/).click();
  await expect(restores(page)).toHaveCount(2);
  await expectAgreement(page, account, COLLECTIONS);
  const brew = (await serverRows(page.request, account, 'brewLogs')).find(
    ({ id }) => id === ids.counter,
  );
  expect(brew).toMatchObject({ deletedAt: null, deductedGrams: 18, grinderId: null });
  await page.goto(`/insights?view=history&brew=${ids.counter}`);
  await expect(page.getByRole('definition').filter({ hasText: /^Niche$/ })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
});

test('a bag says that it takes its deleted brews out of the Trash', async ({ page }) => {
  const { account, at, ids } = await openTrash(page);
  await removeAll(page, ids);
  await expect(restores(page)).toHaveCount(3);
  await expectAgreement(page, account, COLLECTIONS);
  await page.goto(`/cellar?bag=${at.ids[0]}`);
  await button(page, 'Delete bag').click({ timeout: APP_LOAD_TIMEOUT });
  const question = page.getByRole('alertdialog');
  await settled(question);
  await expect(question).toContainText('1 deleted brew in the Trash will go with it.');
  await question.getByRole('button', { name: 'Delete bag' }).click();
  await expect(question).toBeHidden();
  await page.goto(TRASH);
  await expect(restores(page)).toHaveCount(2, { timeout: APP_LOAD_TIMEOUT });
  await expect(button(page, /^Restore Kenya/)).toHaveCount(0);
});

test('a long Trash opens in parts, and follows another device', async ({ page }) => {
  const { account, ids } = await openTrash(page);
  await sql(
    `insert into caffeine_entries (bar_id, id, user_id, source, consumed_at, label, caffeine_mg, servings, deleted_at)
     select bar_id, gen_random_uuid(), user_id, 'custom', now() - n * interval '1 hour', 'Mate ' || n, 80, 1, now() - n * interval '1 hour'
     from caffeine_entries, generate_series(1, 400) n where id = '${ids.tea}'`,
  );
  await expect(restores(page)).toHaveCount(50, { timeout: APP_LOAD_TIMEOUT });
  await expectAgreement(page, account, ['caffeineEntries']);
  await expect(restores(page).first()).toHaveAccessibleName(/^Restore Mate 1,/);
  // Another device deletes one, and brings another back.
  await sql(`update caffeine_entries set deleted_at = now() where id = '${ids.tea}'`);
  await sql(
    `update caffeine_entries set deleted_at = null where label = 'Mate 1' and user_id = (select user_id from caffeine_entries where id = '${ids.tea}')`,
  );
  await expect(restores(page).first()).toHaveAccessibleName(/^Restore Tea/);
  await expect(button(page, /^Restore Mate 1,/)).toHaveCount(0);
  await button(page, 'Show more').click();
  await expect(restores(page)).toHaveCount(100);

  // By keyboard, one after the other.
  await restores(page).first().focus();
  await page.keyboard.press('Enter');
  await expect(restores(page).first()).toBeFocused();
  await expect(restores(page).first()).toHaveAccessibleName(/^Restore Mate 2,/);
  await expect(page.locator('[data-slide-leaving]')).toHaveCount(0);
});
