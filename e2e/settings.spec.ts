import { DEFAULT_CAFFEINE_PRESETS } from '../packages/shared/src/userSettings.ts';
import { PAGE_SIZES } from './devices';
import { expect, type Page, test } from './fixtures';
import {
  APP_LOAD_TIMEOUT,
  disconnect,
  expectAgreement,
  expectBarOf,
  expectPageOf,
  expectServer,
  expectShown,
  openSettings,
  serverRows,
  settingsWrite,
  signUp,
  signUpAtBar,
  watchWrites,
  zoneShown,
} from './helpers';
import { resizeTo } from './sizes';

const DEFAULTS = DEFAULT_CAFFEINE_PRESETS.map(({ label }) => label);
const presets = (page: Page) => page.getByRole('list', { name: 'Presets' }).getByRole('listitem');
const presetNames = (page: Page) =>
  presets(page).evaluateAll((rows) => rows.map((row) => row.getAttribute('aria-label')));

async function choose(page: Page, preset: string, item: string) {
  // A menu still animating closed dismisses one reopened from its trigger.
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.getByRole('button', { name: `Change ${preset}`, exact: true }).click();
  await page.getByRole('menuitem', { name: item, exact: true }).click();
}

async function openCaffeine(page: Page) {
  const account = await signUp(page, undefined, '/settings/caffeine');
  await expect(presets(page)).toHaveCount(DEFAULTS.length, { timeout: APP_LOAD_TIMEOUT });
  return account;
}

test('the mode, the units and the time zone change at once, and stay', async ({ page }) => {
  const account = await signUpAtBar(page, 'Asia/Tokyo');
  await expectBarOf(page, account);
  const streamlined = page.getByRole('button', { name: 'Streamlined' });
  await expect(streamlined).toHaveAttribute('aria-pressed', 'true');
  // Nothing is written for a user who has only looked.
  const [untouched] = await serverRows(page.request, account, 'userSettings');
  expect(untouched?.updatedAt).toBe(untouched?.createdAt);

  await page.getByRole('button', { name: 'Guided' }).click();
  await expect(page.getByText(/^One change at a time/)).toBeVisible();
  await page.getByRole('button', { name: '°F' }).click();
  await page.getByRole('button', { name: 'Change currency, USD' }).click();
  // The list opens on the chosen one.
  await expect(page.getByRole('dialog').locator('[aria-pressed="true"]')).toBeInViewport({
    ratio: 1,
  });
  await page.getByRole('searchbox', { name: 'Search currencies' }).fill('eur');
  await page.getByRole('dialog').getByRole('button', { name: /^Euro/ }).click();
  await expect(page.getByRole('button', { name: 'Change currency, EUR' })).toBeFocused();

  await page.getByRole('button', { name: 'Change time zone' }).click();
  const search = page.getByRole('searchbox', { name: 'Search time zones' });
  await search.fill('sao paulo');
  await search.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(zoneShown(page, 'America/Sao_Paulo')).toBeVisible();
  await expect(page.getByText('Time zone set to America/Sao Paulo')).toBeVisible();

  await expectServer(page, account, 'userSettings', {
    mode: 'guided',
    tempUnit: 'f',
    currency: 'EUR',
  });
  await expectServer(page, account, 'bars', { timeZone: 'America/Sao_Paulo' });
  await page.reload();
  await expect(page.getByRole('button', { name: 'Guided' })).toHaveAttribute(
    'aria-pressed',
    'true',
    { timeout: APP_LOAD_TIMEOUT },
  );
});

test('settings change offline, each as a small write of its own, and survive a reload', async ({
  page,
  context,
}) => {
  const account = await openCaffeine(page);
  const reconnect = await disconnect(context);
  const writes = watchWrites(context);
  const limit = page.getByRole('spinbutton', { name: 'Daily limit, mg' });
  await page.getByRole('button', { name: 'Less daily limit' }).click({ clickCount: 3 });
  await expect(limit).toHaveValue('370');
  await page.getByLabel('Bedtime', { exact: true }).fill('23:15');
  // Left before either has rested.
  await openSettings(page, 'Appearance');
  const sound = page.getByRole('switch', { name: 'Sound' });
  await sound.click();
  await expect(sound).not.toBeChecked();
  const changes = { caffeineDailyLimitMg: 370, bedtime: '23:15', sound: false };
  await expectShown(page, 'userSettings', changes);

  await reconnect();
  await expectServer(page, account, 'userSettings', changes);
  await expectAgreement(page, account);
  const sent = new Set(writes.map(({ what }) => what));
  expect(sent).toEqual(
    new Set([
      settingsWrite({ caffeineDailyLimitMg: 370 }),
      settingsWrite({ bedtime: '23:15' }),
      settingsWrite({ sound: false }),
    ]),
  );
});

test('first changes from two tabs at once both survive', async ({ page, context }) => {
  const account = await openCaffeine(page);
  const second = await context.newPage();
  await second.goto('/settings/bar');
  await expectPageOf(second, account);
  await expect(second.getByRole('button', { name: '°F' })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
  // At once in the two, but one after the other in each: a page has one mouse.
  await Promise.all([
    page.getByRole('button', { name: 'More bedtime cutoff' }).click(),
    second
      .getByRole('button', { name: '°F' })
      .click()
      .then(() => second.getByRole('button', { name: 'Guided' }).click()),
  ]);
  const all = { bedtimeCutoffMg: 55, tempUnit: 'f', mode: 'guided' };
  await expectServer(page, account, 'userSettings', all);
  await expectShown(page, 'userSettings', all);
  await expectShown(second, 'userSettings', all);
  await expect(page.getByRole('spinbutton', { name: 'Bedtime cutoff, mg' })).toHaveValue('55');
});

test('presets are added, edited, removed and put in order without dragging', async ({ page }) => {
  const account = await openCaffeine(page);
  expect(await presetNames(page)).toEqual(DEFAULTS);
  await expect(page.getByRole('button', { name: 'Restore defaults' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Add preset' }).click();
  const sheet = page.getByRole('dialog', { name: 'New preset' });
  await expect(sheet.getByLabel('Name')).toBeFocused();
  await sheet.getByLabel('Name').fill('Mate');
  await sheet.getByRole('spinbutton', { name: 'Caffeine, mg' }).fill('85');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(presets(page).last()).toContainText('Mate');
  await expect(presets(page).last()).toContainText('85 mg');

  await choose(page, 'Mate', 'Move up');
  await expect.poll(() => presetNames(page)).toEqual([...DEFAULTS.slice(0, -1), 'Mate', 'Soda']);
  // The focus goes back to the row, wherever that is now.
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Change Mate' })).toBeFocused();
  // The same from its handle, which keeps the focus as the row goes.
  const handle = page.getByRole('button', { name: 'Reorder Mate' });
  await handle.focus();
  await handle.press('ArrowUp');
  await expect
    .poll(() => presetNames(page))
    .toEqual([...DEFAULTS.slice(0, -2), 'Mate', 'Energy Drink', 'Soda']);
  await expect(handle).toBeFocused();

  await choose(page, 'Matcha', 'Edit');
  const edit = page.getByRole('dialog', { name: 'Edit preset' });
  await edit.getByLabel('Name').fill('Ceremonial Matcha');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(presets(page).filter({ hasText: 'Ceremonial Matcha' })).toContainText('70 mg');

  await choose(page, 'Soda', 'Remove');
  await expect(presets(page).filter({ hasText: 'Soda' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(presets(page).last()).toContainText('Soda');

  await expectAgreement(page, account);
  await page.getByRole('button', { name: 'Restore defaults' }).click();
  await expect.poll(() => presetNames(page)).toEqual(DEFAULTS);
  await expectServer(page, account, 'userSettings', { caffeinePresets: null });
});

test('a preset is dragged by its handle', async ({ page }) => {
  await openCaffeine(page);
  const handle = page.getByRole('button', { name: 'Reorder Cafe Latte' });
  // Away from the edges, where a drag scrolls the page too.
  await handle.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  const from = await handle.boundingBox();
  const row = await presets(page).first().boundingBox();
  if (!from || !row) throw new Error('The list is not on screen');
  const x = from.x + from.width / 2;
  const y = from.y + from.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + row.height, { steps: 12 });
  await page.waitForTimeout(200);
  await page.mouse.up();
  await expect
    .poll(() => presetNames(page))
    .toEqual(['Drip Coffee', 'Cafe Latte', ...DEFAULTS.slice(2)]);
});

test('the Update page shows what the server runs', async ({ page }) => {
  await signUp(page, undefined, '/settings/update');
  const version = page.getByRole('region', { name: 'Version' });
  await expect(version.getByText('Development build')).toHaveCount(2, {
    timeout: APP_LOAD_TIMEOUT,
  });
  await expect(version.getByRole('status')).toHaveText(
    'You have the newest version from your server.',
  );
});

for (const name of ['bar', 'caffeine', 'appearance', 'trash', 'account', 'update'])
  test(`Settings, ${name}, is no wider than any screen`, async ({ page }) => {
    test.skip(!!test.info().project.use.isMobile, 'Sets its own sizes, so once is enough');
    await signUp(page, undefined, `/settings/${name}`);
    await expect(page.locator('[data-settings-page] :is(section, h2)').first()).toBeVisible({
      timeout: APP_LOAD_TIMEOUT,
    });
    for (const [size, viewport] of Object.entries(PAGE_SIZES))
      await test.step(size, async () => {
        await resizeTo(page, viewport);
        const over = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(over).toBe(0);
      });
  });
