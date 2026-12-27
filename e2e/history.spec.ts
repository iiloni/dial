import { DESKTOP, DUO } from './devices';
import { expect, type Page, test } from './fixtures';
import {
  APP_LOAD_TIMEOUT,
  disconnect,
  expectAgreement,
  expectPageOf,
  serverRows,
  settled,
  signUp,
  sql,
} from './helpers';
import { resizeTo, testEverySize } from './sizes';

// History as someone looks back through it. The words of a session and the filters are in the tests of
// their parts, and what a delete makes of every row in `brews-sync.spec.ts`.

const HISTORY = '/insights?view=history';
const days = (page: Page) => page.getByRole('list', { name: 'Brews by day' });
const rows = (page: Page) => days(page).getByRole('button');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** The filters that are on. */
const chips = (page: Page) => page.getByRole('list', { name: 'Filters on' }).getByRole('listitem');
const toast = (page: Page, text: string) =>
  page.locator('[data-sonner-toast]').filter({ hasText: text });

/** Not a fixed date, which the app would show with its year from January on. */
const daysAgo = (days: number) => {
  const date = new Date(Date.now() - days * 86_400_000);
  return date.toISOString().slice(0, 10);
};
const ROASTED = daysAgo(20);
/** As a filter names the bag of a coffee. */
const bagName = (page: Page, coffee: string) =>
  page.evaluate(
    async ([coffee, roasted, today]) => {
      const { dateText } = await import(/* @vite-ignore */ '/src/lib/cellarText.ts');
      return `${coffee}, roasted ${dateText(roasted, today)}`;
    },
    [coffee, ROASTED, daysAgo(0)],
  );

type Shot = {
  coffee: string;
  /** Hours ago. */
  ago: number;
  grind?: number;
  time?: number;
  taste?: string;
  /** Leads back to the shot before it in the list. */
  chained?: boolean;
};

/** Signs up at a bar where these were brewed, the first one first. Returns the ids. */
async function openHistory(page: Page, shots: Shot[]) {
  const account = await signUp(page, undefined, HISTORY);
  await expect(page.getByRole('heading', { name: 'No brews yet' })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
  const ids = await page.evaluate(
    async ({ shots, roastDate, openedDate }) => {
      const { addCoffee } = await import(/* @vite-ignore */ '/src/lib/coffees.ts');
      const { addBag } = await import(/* @vite-ignore */ '/src/lib/bags.ts');
      const { addBrewer } = await import(/* @vite-ignore */ '/src/lib/brewers.ts');
      const { addGrinder } = await import(/* @vite-ignore */ '/src/lib/grinders.ts');
      const { logBrew } = await import(/* @vite-ignore */ '/src/lib/brews.ts');
      const scale = { scaleMin: 0, scaleMax: 10, scaleStep: 0.1 };
      const grinderId: string = addGrinder({ name: 'Niche', ...scale });
      const brewerId: string = addBrewer({ name: 'Machine', archetype: 'espresso' });
      const bags = new Map<string, { coffeeId: string; bagId: string }>();
      const brews: string[] = [];
      for (const { coffee, ago, grind = 4.3, time = 28, taste, chained } of shots) {
        let bag = bags.get(coffee);
        if (!bag) {
          const coffeeId: string = addCoffee({ name: coffee, roaster: 'Harbor' });
          const bagId: string = addBag({
            coffeeId,
            initialWeightGrams: 250,
            currency: 'EUR',
            priceCents: 1650,
            roastDate,
            openedDate,
          });
          bag = { coffeeId, bagId };
          bags.set(coffee, bag);
        }
        brews.push(
          logBrew({
            bagId: bag.bagId,
            brewerId,
            grinderId,
            grindSetting: grind,
            brewTimeSeconds: time,
            tasteBucket: taste ?? null,
            previousBrewId: chained ? brews.at(-1) : null,
            brewedAt: new Date(Date.now() - ago * 3_600_000).toISOString(),
            drinkStyle: 'straight_espresso',
            doseGrams: 18,
            yieldGrams: 36,
          }),
        );
      }
      return { grinderId, brewerId, brews, bags: Object.fromEntries(bags) };
    },
    { shots, roastDate: ROASTED, openedDate: daysAgo(10) },
  );
  await expect(rows(page)).toHaveCount(shots.length);
  return { account, ...ids };
}

test('a brew reads as it was logged after everything it was made with has changed', async ({
  page,
}) => {
  const { grinderId, brewerId, bags } = await openHistory(page, [{ coffee: 'Kenya', ago: 1 }]);
  await page.evaluate(
    async ([grinderId, brewerId, coffeeId, bagId]) => {
      const { updateCoffee } = await import(/* @vite-ignore */ '/src/lib/coffees.ts');
      const { updateBag } = await import(/* @vite-ignore */ '/src/lib/bags.ts');
      const { updateBrewer } = await import(/* @vite-ignore */ '/src/lib/brewers.ts');
      const { updateGrinder } = await import(/* @vite-ignore */ '/src/lib/grinders.ts');
      updateCoffee(coffeeId, { name: 'Renamed', roaster: 'Nobody', archived: true });
      updateBag(bagId, { priceCents: 9900, currency: 'EUR', roastDate: null, finished: true });
      updateBrewer(brewerId, { name: 'Other machine', archived: true });
      updateGrinder(grinderId, { name: 'Other grinder', archived: true });
    },
    [grinderId, brewerId, bags.Kenya?.coffeeId, bags.Kenya?.bagId],
  );
  const row = rows(page).first();
  await expect(row).toContainText('Kenya · Harbor');
  await expect(row).toContainText('Machine · ');
  await expect(row).toContainText('€1.19');
  await expect(row).not.toContainText('Other');

  await row.click();
  await expect(page.getByRole('heading', { name: 'Kenya', exact: true })).toBeVisible();
  await expect(page.getByRole('definition').filter({ hasText: /^Niche$/ })).toBeVisible();
  await expect(page.getByRole('definition').filter({ hasText: /^Machine$/ })).toBeVisible();
  await expect(page.getByText(/^(Renamed|Other)/)).toHaveCount(0);
});

test('a brew shows the shots that led to it, and Delete brings everything back with Undo', async ({
  page,
  context,
}) => {
  const { account, brews } = await openHistory(page, [
    { coffee: 'Kenya', ago: 5, grind: 4.5, time: 22, taste: 'sour' },
    { coffee: 'Kenya', ago: 4, grind: 4.3, time: 25, taste: 'sour', chained: true },
    { coffee: 'Kenya', ago: 3, grind: 4.1, time: 28, taste: 'balanced', chained: true },
  ]);
  const collections = ['bags', 'brewLogs', 'caffeineEntries'] as const;
  await expectAgreement(page, account, collections);
  const server = async () => {
    const all = await Promise.all(
      collections.map((each) => serverRows(page.request, account, each)),
    );
    // Restoring changes the row again, and nothing else of it.
    return all.map((each) =>
      each
        .map(({ updatedAt: _, ...row }) => row)
        .sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1)),
    );
  };
  const before = await server();
  const undone = async () =>
    (await serverRows(page.request, account, 'brewLogs')).find(({ id }) => id === brews[1]);
  const written = (await undone())?.updatedAt;

  await rows(page).first().click();
  const shots = page.getByRole('list', { name: 'Shots' }).getByRole('button');
  await expect(shots).toHaveCount(3);
  await expect(shots.nth(1)).toContainText('0.2 finer, 3 s longer');
  await expect(shots.nth(2)).toContainText('0.2 finer, 3 s longer');

  // The one in the middle goes, offline, and the chain holds.
  const reconnect = await disconnect(context);
  await shots.nth(1).click();
  await expect(page.getByText('Shot 2 of 3')).toBeVisible();
  await button(page, 'Delete brew').click();
  await expect(toast(page, 'Deleted the brew of Kenya')).toBeVisible();
  await expect(rows(page)).toHaveCount(2);
  await rows(page).first().click();
  await expect(shots).toHaveCount(2);
  await expect(shots.nth(1)).toContainText('0.4 finer, 6 s longer');

  await toast(page, 'Deleted').getByRole('button', { name: 'Undo' }).click();
  await expect(shots).toHaveCount(3);
  await reconnect();
  // The device shows what the server had before the delete, so they also agree before either write
  // has arrived. The restore is the last one.
  await expect(async () => {
    const row = await undone();
    expect(row?.updatedAt).not.toEqual(written);
    expect(row?.deletedAt).toBeNull();
  }).toPass({ timeout: APP_LOAD_TIMEOUT });
  await expectAgreement(page, account, collections);
  expect(await server()).toEqual(before);

  // Deleted for good, the server has the weight back and the caffeine gone.
  await button(page, 'Delete brew').click();
  await expect(rows(page)).toHaveCount(2);
  await expectAgreement(page, account, collections);
  const [bag] = await serverRows(page.request, account, 'bags');
  expect(bag).toMatchObject({ remainingWeightGrams: 250 - 36 });
  const entries = await serverRows(page.request, account, 'caffeineEntries');
  expect(entries.filter(({ deletedAt }) => deletedAt !== null).map(({ id }) => id)).toEqual([
    brews[2],
  ]);
});

test('filters narrow the list, stay on the device, and a bag opens its own', async ({ page }) => {
  const { account, bags } = await openHistory(page, [
    { coffee: 'Kenya', ago: 30, taste: 'sour' },
    { coffee: 'Kenya', ago: 5, taste: 'balanced' },
    { coffee: 'Brazil', ago: 2 },
  ]);
  await button(page, 'Filter').click();
  const sheet = page.getByRole('dialog', { name: 'Filter' });
  await settled(sheet);
  await sheet
    .getByRole('group', { name: 'Coffee' })
    .getByRole('button', { name: 'Kenya', exact: true })
    .click();
  await sheet.getByRole('button', { name: 'Balanced' }).click();
  await sheet.getByRole('button', { name: 'Show 1 brew' }).click();
  await expect(page.getByText('1 brew', { exact: true })).toBeVisible();
  await expect(chips(page)).toHaveText(['Kenya', 'Balanced']);
  await expect(rows(page)).toHaveCount(1);

  await page.reload();
  await expectPageOf(page, account);
  await expect(chips(page)).toHaveText(['Kenya', 'Balanced'], { timeout: APP_LOAD_TIMEOUT });
  // One comes off by itself, and from the keyboard the focus goes on to the other.
  await button(page, 'Remove Balanced filter').press('Enter');
  await expect(rows(page)).toHaveCount(2);
  await expect(button(page, 'Remove Kenya filter')).toBeFocused();
  await button(page, 'Filter, 1 on').click();
  await settled(sheet);
  await sheet.getByRole('button', { name: 'Balanced' }).click();
  await sheet.getByRole('button', { name: 'Show 1 brew' }).click();
  await button(page, 'Filter, 2 on').click();
  await settled(sheet);
  await sheet.getByRole('button', { name: 'Balanced' }).click();
  await sheet.getByRole('button', { name: 'Watery' }).click();
  await sheet.getByRole('button', { name: 'Show 0 brews' }).click();
  await expect(page.getByRole('heading', { name: 'No brews match' })).toBeVisible();
  await button(page, 'Clear filters').click();
  await expect(rows(page)).toHaveCount(3);

  await page.goto(`/cellar?bag=${bags.Kenya?.bagId}`);
  await button(page, 'All 2 brews in History').click({ timeout: APP_LOAD_TIMEOUT });
  await expect(page).toHaveURL(/\/insights\?view=history$/);
  const bag = await bagName(page, 'Kenya');
  await expect(page.getByText('2 brews', { exact: true })).toBeVisible();
  await expect(chips(page)).toHaveText([bag]);
  await expect(rows(page)).toHaveCount(2);
});

test('in Guided a skipped taste leads to advice after the last shot, and to none before it', async ({
  page,
}) => {
  const { brews } = await openHistory(page, [
    { coffee: 'Kenya', ago: 3, time: 18 },
    { coffee: 'Kenya', ago: 2, time: 18, chained: true },
  ]);
  await page.evaluate(async () => {
    const { updateUserSettings } = await import(/* @vite-ignore */ '/src/lib/userSettings.ts');
    updateUserSettings({ mode: 'guided' });
  });
  const shots = page.getByRole('list', { name: 'Shots' }).getByRole('button');
  const question = page.getByRole('dialog', { name: 'How did it taste?' });
  const advice = page.getByRole('dialog', { name: /^Grind finer/ });
  const answers = () =>
    page.evaluate(async (ids) => {
      const { brewLogs } = await import(/* @vite-ignore */ '/src/lib/synced/brewLogs.ts');
      return ids.map((id) => {
        const { tasteBucket, guidedRecommendation, guidedAccepted } = brewLogs.get(id);
        return [tasteBucket, guidedRecommendation?.field ?? null, guidedAccepted];
      });
    }, brews);
  const sayItWasSour = async () => {
    await button(page, 'How did it taste?').click();
    await settled(question);
    await question.getByRole('button', { name: 'Sour / Sharp', exact: true }).click();
    await expect(question).toBeHidden();
    await expect(button(page, 'How did it taste?')).toBeHidden();
  };

  // The shot after it was made already, so there is nothing left to advise.
  await rows(page).nth(1).click();
  await expect(shots).toHaveCount(2);
  await sayItWasSour();
  await expect(advice).toBeHidden();
  expect(await answers()).toEqual([
    ['sour', null, null],
    [null, null, null],
  ]);

  await shots.nth(1).click();
  await expect(page.getByText('Shot 2 of 2')).toBeVisible();
  await sayItWasSour();
  await settled(advice);
  await advice.getByRole('button', { name: 'Apply to next shot' }).click();
  await expect(advice).toBeHidden();
  expect(await answers()).toEqual([
    ['sour', null, null],
    ['sour', 'grindSetting', true],
  ]);
});

test('an open brew is given the taste that was skipped, and is edited in place', async ({
  page,
}) => {
  await openHistory(page, [{ coffee: 'Kenya', ago: 2 }]);
  await rows(page).first().click();
  await button(page, 'How did it taste?').click();
  const question = page.getByRole('dialog', { name: 'How did it taste?' });
  await settled(question);
  await question.getByRole('button', { name: 'Balanced' }).click();
  await question.getByRole('button', { name: 'Done' }).click();
  await expect(question).toBeHidden();
  await expect(button(page, 'How did it taste?')).toBeHidden();
  await expect(page.getByLabel('The brew').getByText('Balanced')).toBeVisible();

  await button(page, 'Edit brew').click();
  await expect(page).toHaveURL(/\/brew\?edit=/);
  await page.getByRole('spinbutton', { name: 'Yield' }).fill('37');
  await button(page, 'Save').click();
  await expect(page.getByLabel('The brew')).toContainText('18 g → 37 g');

  // What was drunk of it leads there as well.
  await page.goto('/insights');
  await page
    .getByRole('button', { name: /^Kenya/ })
    .first()
    .click({ timeout: APP_LOAD_TIMEOUT });
  await button(page, 'Open the brew').click();
  await expect(page.getByRole('dialog', { name: 'Kenya' }).getByText('How much')).toBeHidden();
  await expect(page.getByLabel('The brew')).toContainText('18 g → 37 g');
  await button(page, 'Edit brew').click({ trial: true });
});

/** Copies the only brew of an account back through the years, five for each day. */
export const copyBrew = (brewId: string, count: number) =>
  sql(`do $$ declare cols text; begin
    select string_agg(quote_ident(column_name), ',') into cols from information_schema.columns
      where table_name = 'brew_logs' and column_name not in ('id', 'brewed_at');
    execute format('insert into brew_logs (id, brewed_at, %1$s) select gen_random_uuid(),
      brewed_at - n * interval ''288 minutes'', %1$s
      from brew_logs, generate_series(1, ${count}) n where id = ''${brewId}''', cols);
  end $$`);

test('a list of thousands draws what is in view, and folding keeps the place', async ({
  page,
  isMobile,
}) => {
  test.skip(!!isMobile, 'Sets its own sizes, so once is enough');
  await page.setViewportSize(DUO.folded);
  const { account, brews } = await openHistory(page, [{ coffee: 'Kenya', ago: 1 }]);
  await expectAgreement(page, account, ['brewLogs']);
  await copyBrew(brews[0] ?? '', 3000);
  await expect(page.getByText('3,001 brews')).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
  expect(await rows(page).count()).toBeLessThan(60);

  // The end is where it says, whatever was guessed about the days before it.
  await expect(async () => {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(days(page).locator(':scope > li').last()).toHaveAttribute(
      'aria-posinset',
      (await days(page).locator(':scope > li').last().getAttribute('aria-setsize')) ?? '',
      { timeout: 500 },
    );
  }).toPass();
  await page.evaluate(() => window.scrollTo(0, 40_000));
  /** The day at the top of the page, which another width must not change. */
  const inSight = () =>
    days(page).evaluate((list) => {
      const top = [...list.children].find((day) => day.getBoundingClientRect().bottom > 1);
      return Number(top?.getAttribute('data-index'));
    });
  await expect.poll(inSight).toBeGreaterThan(20);
  const day = await inSight();
  for (const size of [DUO.unfolded, DESKTOP, DUO.folded]) {
    await resizeTo(page, size);
    await page.waitForTimeout(500);
    expect(Math.abs((await inSight()) - day)).toBeLessThanOrEqual(1);
  }

  // Beside a list, the pane narrows it step by step. The brew that opened it stays in sight.
  await resizeTo(page, DESKTOP);
  await page.waitForTimeout(500);
  const beside = await inSight();
  await days(page)
    .locator(`[data-index="${beside + 1}"]`)
    .getByRole('button')
    .first()
    .click();
  const open = days(page).locator('[aria-current="true"]');
  await expect(open).toBeInViewport();
  await page.waitForTimeout(1000);
  await expect(open).toBeInViewport();
  expect(Math.abs((await inSight()) - beside)).toBeLessThanOrEqual(1);
  // Another page meanwhile keeps a scroll of its own.
  await page.getByRole('link', { name: 'Cellar', exact: true }).click();
  await page.getByRole('article', { name: 'Kenya' }).waitFor();
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.getByRole('link', { name: 'Insights', exact: true }).click();
  await expect(open).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(open).toHaveCount(0);
  await page.waitForTimeout(1000);
  expect(Math.abs((await inSight()) - beside)).toBeLessThanOrEqual(1);
  await resizeTo(page, DUO.folded);
  await page.waitForTimeout(500);
  expect(Math.abs((await inSight()) - day)).toBeLessThanOrEqual(2);

  // Another page and back is the same place, and the list of a bag starts at its top.
  await page.getByRole('link', { name: 'Cellar', exact: true }).click();
  await page.getByRole('article', { name: 'Kenya' }).waitFor();
  await page.getByRole('link', { name: 'Insights', exact: true }).click();
  await expect.poll(inSight).toBe(await inSight());
  expect(Math.abs((await inSight()) - day)).toBeLessThanOrEqual(1);
  await rows(page).nth(8).click();
  await button(page, 'Open its bag').click();
  await button(page, 'All 3,001 brews in History').click();
  const bag = await bagName(page, 'Kenya');
  await expect(page.getByText('3,001 brews', { exact: true })).toBeVisible();
  await expect(chips(page)).toHaveText([bag]);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

testEverySize('History, a brew and its filters are', {
  open: async (page) => {
    await openHistory(page, [
      { coffee: 'Kenya', ago: 5, grind: 4.5, time: 22, taste: 'sour' },
      { coffee: 'Kenya', ago: 4, grind: 4.3, time: 25, taste: 'balanced', chained: true },
    ]);
  },
  check: async (page) => {
    await expect(rows(page).first()).toBeInViewport({ ratio: 1 });
    await button(page, 'Filter').click();
    const sheet = page.getByRole('dialog', { name: 'Filter' });
    await settled(sheet);
    await expect(sheet.getByRole('button', { name: 'Show 2 brews' })).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();

    await rows(page).first().click();
    await expect(button(page, 'Pull again')).toBeInViewport({ ratio: 1 });
    await expect(button(page, 'Edit brew')).toBeInViewport({ ratio: 1 });
    await expect(button(page, 'Delete brew')).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await expect(button(page, 'Pull again')).toBeHidden();
  },
});
