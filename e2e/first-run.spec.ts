import { stock } from './barStock';
import { DUO, DUO_BETWEEN, FOLD } from './devices';
import { expect, type Page, test } from './fixtures';
import {
  APP_LOAD_TIMEOUT,
  addAccount,
  changeSettings,
  chooseMode,
  createAccount,
  disconnect,
  expectPageOf,
  expectServer,
  expectShown,
  expectStored,
  openAs,
  signIn,
  sql,
  switchAccount,
  type TestAccount,
} from './helpers';
import { testEverySize } from './sizes';

const question = (page: Page) => page.getByRole('dialog', { name: 'How do you want to use Dial?' });
const answer = (page: Page, mode: 'Guided' | 'Streamlined') =>
  question(page).getByRole('button', { name: mode });
const empty = (page: Page) => page.getByRole('heading', { name: 'Your bar is empty' });
const asked = (page: Page) => expect(question(page)).toBeVisible({ timeout: APP_LOAD_TIMEOUT });

const newAccount = (page: Page) => createAccount(page.request, undefined, null);

/** Notes whether the question is drawn from now on, however briefly, over reloads too. */
async function watchQuestion(page: Page) {
  await page.context().addInitScript(() => {
    const look = () => {
      if (document.querySelector('[data-mode-question]')) sessionStorage.setItem('asked', 'yes');
      requestAnimationFrame(look);
    };
    look();
  });
  return () => page.evaluate(() => sessionStorage.getItem('asked') !== null);
}

test('a new account chooses first, and nothing else closes the question', async ({ page }) => {
  const account = await newAccount(page);
  await openAs(page, account, '/');
  await asked(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('2');
  await page.mouse.click(5, 5);
  await expect(question(page)).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  // Another address asks too.
  await page.goto('/settings/appearance');
  await asked(page);
  await page.goto('/');
  await asked(page);

  // By keyboard alone: the focus is in the question, then on its answers.
  await page.keyboard.press('Tab');
  await expect(answer(page, 'Guided')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(question(page)).toHaveCount(0);
  await expect(empty(page)).toBeVisible();
  await expect(page.locator('#main-content')).toBeFocused();
  await expectServer(page, account, 'userSettings', { mode: 'guided' });
  const wasAsked = await watchQuestion(page);
  await page.evaluate(() => sessionStorage.removeItem('asked'));
  await page.reload();
  await expect(empty(page)).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
  expect(await wasAsked()).toBe(false);
});

test('an account that has chosen is not asked on a new device, whatever comes first', async ({
  page,
}) => {
  const account = await createAccount(page.request, undefined, 'guided');
  const wasAsked = await watchQuestion(page);
  // Its settings are the last to come.
  await page.route('**/api/shapes/userSettings**', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.fallback();
  });
  await openAs(page, account, '/');
  await expectPageOf(page, account);
  await expect(empty(page)).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
  await expectShown(page, 'userSettings', { mode: 'guided' });
  expect(await wasAsked()).toBe(false);
});

test('a device that does not know yet does not ask until it does', async ({ page, context }) => {
  const account = await newAccount(page);
  const wasAsked = await watchQuestion(page);
  const reconnect = await disconnect(context);
  await openAs(page, account, '/');
  await expect(empty(page)).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
  await page.waitForTimeout(1000);
  expect(await wasAsked()).toBe(false);
  await reconnect();
  await asked(page);

  // Asked, and offline again before the answer.
  const reconnectAgain = await disconnect(context);
  await answer(page, 'Streamlined').click();
  await expect(question(page)).toHaveCount(0);
  await page.reload();
  await expect(empty(page)).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
  await expect(question(page)).toHaveCount(0);
  await page.evaluate(() => sessionStorage.removeItem('asked'));
  await reconnectAgain();
  await expectServer(page, account, 'userSettings', { mode: 'streamlined' });
  expect(await wasAsked()).toBe(false);
});

test('a brew that is on its way is finished before the question comes', async ({
  page,
  context,
}) => {
  const account = await newAccount(page);
  const reconnect = await disconnect(context);
  await openAs(page, account, '/');
  await expect(empty(page)).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
  await stock(page, { bags: [{ name: 'Kenya' }] });
  await page.keyboard.press('b');
  await page.getByRole('button', { name: 'Start', exact: true }).click({
    timeout: APP_LOAD_TIMEOUT,
  });
  await reconnect();
  await expectStored(page, 'bars', [{ timeZone: 'UTC' }]);
  await page.waitForTimeout(1000);
  await expect(question(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Back' }).click();
  await asked(page);
});

test('a new account gets to its first saved shot in ten presses and one name', async ({ page }) => {
  await page.setViewportSize(DUO.folded);
  await openAs(page, await newAccount(page), '/');
  await asked(page);
  let presses = 0;
  const press = async (name: string | RegExp) => {
    presses++;
    await page.getByRole('button', { name, exact: typeof name === 'string' }).click();
  };
  await press(/^Guided/);
  await press(/^Add your brewer/);
  await press('Espresso machine');
  await press('Add brewer');
  await press(/^Add your bag/);
  // The cursor is in the only field that has to be filled in.
  await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toBeFocused();
  await page.keyboard.type('Kenya');
  await press('Add 250 g');
  await press('Pull Kenya with Espresso machine');
  await press('Start');
  await press('Pause');
  await press('Save');
  await expect(page.getByRole('dialog', { name: 'How did it taste?' })).toBeVisible();
  expect(presses).toBe(10);
});

test('one tab answers for the other', async ({ page, context }) => {
  await openAs(page, await newAccount(page), '/');
  await asked(page);
  const other = await context.newPage();
  await other.goto('/cellar');
  await asked(other);
  await answer(page, 'Guided').click();
  await expect(question(other)).toHaveCount(0, { timeout: APP_LOAD_TIMEOUT });
  await expectShown(other, 'userSettings', { mode: 'guided' });
});

test('each account on a device answers for itself', async ({ page }) => {
  const first = await newAccount(page);
  await openAs(page, first, '/');
  await chooseMode(page, 'Guided');
  await expectServer(page, first, 'userSettings', { mode: 'guided' });
  const chosen = await addAccount(page);
  await expect(empty(page)).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
  await expect(question(page)).toHaveCount(0);
  await switchAccount(page, first);
  await expectPageOf(page, first);
  await expect(question(page)).toHaveCount(0);
  await expectServer(page, chosen, 'userSettings', { mode: 'streamlined' });

  // A third that is new, by the form.
  const third: TestAccount = await newAccount(page);
  await page.getByRole('button', { name: /^Account: / }).click();
  await page.getByRole('link', { name: 'Add account' }).click();
  await signIn(page, third);
  await chooseMode(page, 'Streamlined');
  await expectServer(page, third, 'userSettings', { mode: 'streamlined' });
  await expectServer(page, first, 'userSettings', { mode: 'guided' });
});

test('settings that are taken back to before the choice ask again', async ({ page }) => {
  // What a restored backup from before the choice does to an open page.
  const account = await newAccount(page);
  await openAs(page, account, '/');
  await chooseMode(page, 'Guided');
  await expectServer(page, account, 'userSettings', { mode: 'guided' });
  await sql(`delete from user_settings where user_id = '${account.user.id}'`);
  await asked(page);
  await answer(page, 'Streamlined').click();
  await expectServer(page, account, 'userSettings', { mode: 'streamlined' });
});

test('a skipped step stays away on this device, and another still offers it', async ({
  page,
  browser,
}) => {
  const account = await createAccount(page.request);
  await openAs(page, account, '/');
  const skip = (of: Page, step: string) => of.getByRole('button', { name: `Skip: ${step}` });
  await skip(page, 'Add your grinder').click({ timeout: APP_LOAD_TIMEOUT });
  await expect(skip(page, 'Add your grinder')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Add your brewer/ })).toBeFocused();
  await page.reload();
  await expect(skip(page, 'Add your brewer')).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
  await expect(skip(page, 'Add your grinder')).toHaveCount(0);

  const elsewhere = await browser.newPage();
  await openAs(elsewhere, account, '/');
  await expect(skip(elsewhere, 'Add your grinder')).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
  await elsewhere.close();
});

test('the question and the steps after it stay as the phone folds', async ({ page }) => {
  await page.setViewportSize(DUO.folded);
  await openAs(page, await newAccount(page), '/');
  await asked(page);
  await page.keyboard.press('Tab');
  for (const size of [DUO_BETWEEN, DUO.unfoldedSideways, FOLD.unfolded, DUO.foldedSideways]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(250);
    await expect(answer(page, 'Guided')).toBeFocused();
    await expect(answer(page, 'Streamlined')).toBeInViewport({ ratio: 0.99 });
  }
  await answer(page, 'Guided').click();
  await expect(empty(page)).toBeVisible();
  await page.getByRole('button', { name: /^Add your bag/ }).click();
  const form = page.getByRole('dialog');
  await expect(form).toBeVisible();
  await form.getByLabel('Name').first().fill('Kenya');
  for (const size of [DUO.unfolded, DUO_BETWEEN, DUO.folded]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(250);
    await expect(form.getByLabel('Name').first()).toHaveValue('Kenya');
  }
});

testEverySize('The question and both answers are', {
  open: async (page) => {
    await openAs(page, await newAccount(page), '/');
    await asked(page);
  },
  check: async (page) => {
    for (const mode of ['Guided', 'Streamlined'] as const) {
      await expect(answer(page, mode)).toBeInViewport({ ratio: 0.99 });
      await answer(page, mode).click({ trial: true });
    }
    await expect(page.getByText('You can change this in Settings')).toBeInViewport({ ratio: 0.99 });
  },
});

testEverySize('The setup steps are', {
  open: async (page) => {
    await openAs(page, await newAccount(page), '/');
    await chooseMode(page, 'Guided');
  },
  check: async (page) => {
    for (const step of ['Add your grinder', 'Add your brewer', 'Add your bag']) {
      await page.getByRole('button', { name: new RegExp(`^${step}`) }).click({ trial: true });
      await page.getByRole('button', { name: `Skip: ${step}` }).click({ trial: true });
    }
  },
});

test('the keyboard: every shortcut, the list of them, and none while typing', async ({ page }) => {
  await openAs(page, await createAccount(page.request), '/');
  await expect(empty(page)).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
  await changeSettings(page, { mode: 'streamlined' });
  const sheet = (name: string) => page.getByRole('dialog', { name });
  await page.keyboard.press('c');
  await expect(sheet('What did you drink?')).toBeVisible();
  // It has the keys until it is closed.
  await page.keyboard.press('2');
  await expect(page).toHaveURL(/\/$/);
  await page.keyboard.press('Escape');
  await expect(sheet('What did you drink?')).toHaveCount(0);

  await page.keyboard.press('?');
  await expect(sheet('Keyboard shortcuts').getByText('Search the cellar')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet('Keyboard shortcuts')).toHaveCount(0);

  await page.keyboard.press('/');
  await expect(page).toHaveURL(/\/cellar$/);
  await page.keyboard.press('3');
  await expect(page).toHaveURL(/\/insights$/);
  await page.keyboard.press('1');
  await expect(page).toHaveURL(/\/$/);
  await page.getByRole('button', { name: /^Add your bag/ }).click();
  const field = page.getByRole('dialog').getByLabel('Name').first();
  await field.pressSequentially('bc/123?');
  await expect(field).toHaveValue('bc/123?');
  await expect(page).toHaveURL(/\/$/);
  await expect(sheet('What did you drink?')).toHaveCount(0);
});

test('Appearance leads to the shortcuts where there is a mouse', async ({ page }) => {
  await openAs(page, await createAccount(page.request), '/settings/appearance');
  await expect(page.getByRole('button', { name: 'Dark' })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
  const show = page.getByRole('button', { name: 'Show keyboard shortcuts' });
  if (test.info().project.use.isMobile) return expect(show).toHaveCount(0);
  await show.click();
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
});
