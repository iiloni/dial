import { DUO, DUO_BETWEEN, PAGE_SIZES } from './devices';
import { expect, type Page, test } from './fixtures';
import { APP_LOAD_TIMEOUT, disconnect, expectAgreement, settled, signUp } from './helpers';

// The Bar as someone uses it in the morning. What it picks and says for every kind of history is in the
// tests of its parts, and in `nextBrew.test.ts` of the engine.

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' });
const card = (page: Page, name: string) => page.getByRole('article', { name, exact: true });
const toast = (page: Page, text: string) =>
  page.locator('[data-sonner-toast]').filter({ hasText: text });

type Stock = {
  /** `frozen` grams go into a portion, and all of them make it a frozen bag. */
  bags: { name: string; opened?: boolean; frozen?: number; pulled?: number }[];
};

/** Gear and bags, through the code their forms use. Returns the ids of the bags and the gear. */
const stock = (page: Page, { bags }: Stock) =>
  page.evaluate(async (wanted) => {
    const { addCoffee } = await import(/* @vite-ignore */ '/src/lib/coffees.ts');
    const { addBag, freezeBag } = await import(/* @vite-ignore */ '/src/lib/bags.ts');
    const { addBrewer } = await import(/* @vite-ignore */ '/src/lib/brewers.ts');
    const { addGrinder } = await import(/* @vite-ignore */ '/src/lib/grinders.ts');
    const { logBrew } = await import(/* @vite-ignore */ '/src/lib/brews.ts');
    const { freezeIntervals } = await import(
      /* @vite-ignore */ '/src/lib/synced/freezeIntervals.ts'
    );
    const scale = { scaleMin: 0, scaleMax: 10, scaleStep: 0.1 };
    const grinderId: string = addGrinder({ name: 'Niche', ...scale });
    const machine: string = addBrewer({ name: 'Machine', archetype: 'espresso' });
    const v60: string = addBrewer({ name: 'V60', archetype: 'pour_over' });
    const ids: string[] = [];
    for (const { name, opened = true, frozen, pulled } of wanted) {
      const bagId = addBag({
        coffeeId: addCoffee({ name, roaster: 'Harbor' }),
        initialWeightGrams: 250,
        currency: 'EUR',
        roastDate: '2026-12-01',
        openedDate: opened ? '2026-12-10' : null,
      }) as string;
      ids.push(bagId);
      if (pulled !== undefined)
        logBrew({
          bagId,
          brewerId: machine,
          grinderId,
          grindSetting: pulled,
          brewedAt: new Date().toISOString(),
          drinkStyle: 'straight_espresso',
          doseGrams: 18,
          yieldGrams: 36,
          brewTimeSeconds: 29,
          tasteBucket: 'balanced',
        });
      if (frozen) freezeBag(bagId, { weightGrams: frozen });
    }
    const portions = [...freezeIntervals.values()] as { id: string; bagId: string }[];
    return { ids, portions: portions.map(({ id, bagId }) => ({ id, bagId })), machine, v60 };
  }, bags);

async function openBar(page: Page, bags: Stock['bags']) {
  const account = await signUp(page);
  await expect(page.getByRole('heading', { name: 'Your bar is empty' })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
  return { account, ...(await stock(page, { bags })) };
}
const expectBrew = (page: Page, bag: string | undefined, brewer: string) =>
  expect
    .poll(() => {
      const { pathname, searchParams } = new URL(page.url());
      return [pathname, searchParams.get('bag'), searchParams.get('brewer')];
    })
    .toEqual(['/brew', bag, brewer]);

test('the last recipe is made again with one tap, from its row and from the dock', async ({
  page,
}) => {
  const { ids, machine, v60 } = await openBar(page, [
    { name: 'Brazil' },
    { name: 'Kenya', pulled: 4.3 },
  ]);
  const [brazil, kenya] = ids;
  // The one brewed last is first.
  await expect(page.getByRole('article').first()).toHaveAttribute('aria-label', 'Kenya');
  await expect(card(page, 'Kenya').getByText('232 g')).toBeVisible();
  await expect(card(page, 'Kenya').getByText('18 g → 36 g · 4.3 · 29 s')).toBeVisible();

  await button(page, 'Pull Kenya with Machine').click();
  await expectBrew(page, kenya, machine);
  await expect(page.getByText('18 g → 36 g · 4.3')).toBeVisible();
  await expect(page.getByText('From the counter')).toBeVisible();
  // The address is enough to show it again.
  await page.reload();
  await expect(page.getByText('18 g → 36 g · 4.3')).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
  await button(page, 'Back').click();

  await button(page, 'Another brewer for Brazil').click();
  const picker = page.getByRole('dialog', { name: 'Brew Brazil with' });
  await settled(picker);
  await picker.getByRole('button', { name: /V60/ }).click();
  await expectBrew(page, brazil, v60);
  await button(page, 'Back').click();

  await button(page, 'Brew').click();
  await expectBrew(page, kenya, machine);
});

test('a frozen bag is brewed from its portion or thawed, and an unopened one opened', async ({
  page,
}) => {
  const { account, ids, portions, machine } = await openBar(page, [
    { name: 'Jar', frozen: 250 },
    { name: 'Kenya', opened: false },
  ]);
  const freezer = button(page, /^In the freezer/);
  await expect(freezer).toHaveAttribute('aria-expanded', 'false');
  await freezer.click();
  await button(page, 'Brew from frozen: Jar with Machine').click();
  await expectBrew(page, ids[0], machine);
  await expect(page.getByText('Ground from frozen')).toBeVisible();
  expect(portions).toHaveLength(1);
  await button(page, 'Back').click();

  await button(page, 'Open Kenya').click();
  await expect(toast(page, 'Kenya')).toBeVisible();
  await expect(button(page, 'Pull Kenya with Machine')).toBeVisible();
  await expect(button(page, 'Open Kenya')).toHaveCount(0);

  if ((await freezer.getAttribute('aria-expanded')) === 'false') await freezer.click();
  await button(page, 'Thaw Jar').click();
  await page
    .getByRole('dialog', { name: 'Thaw' })
    .getByRole('button', { name: 'Thaw 250 g' })
    .click();
  await expect(card(page, 'Jar').getByText('250 g')).toBeVisible();
  await expect(freezer).toHaveCount(0);
  await expectAgreement(page, account, ['bags', 'freezeIntervals']);
});

test('a drink from outside is added offline with two taps, and Undo takes it back', async ({
  page,
  context,
}) => {
  const { account } = await openBar(page, [{ name: 'Kenya' }]);
  await expectAgreement(page, account, ['bags', 'brewers']);
  const reconnect = await disconnect(context);
  const chip = page.getByRole('link', { name: /Open caffeine/ });
  const add = async (name: RegExp) => {
    await button(page, 'Add caffeine').click();
    const sheet = page.getByRole('dialog', { name: 'What did you drink?' });
    await settled(sheet);
    await sheet.getByRole('button', { name }).click();
    await expect(sheet).toHaveCount(0);
  };
  await add(/Black Tea/);
  await expect(chip).toContainText('47 mg today');
  await add(/Matcha/);
  await expect(chip).toContainText('117 mg today');
  await toast(page, 'Added Matcha').getByRole('button', { name: 'Undo' }).click();
  await expect(chip).toContainText('47 mg today');
  await reconnect();
  await expectAgreement(page, account, ['caffeineEntries']);
  await chip.click();
  await expect(page).toHaveURL(/\/insights$/);
});

test('one open bag needs no scrolling, and everything is in reach at every size', async ({
  page,
}) => {
  test.skip(!!test.info().project.use.isMobile, 'Sets its own sizes, so once is enough');
  await openBar(page, [{ name: 'Kenya', pulled: 4.3 }]);
  const dock = page.getByRole('navigation', { name: 'Main' });
  for (const [name, size] of Object.entries(PAGE_SIZES))
    await test.step(`${name}, ${size.width} × ${size.height}`, async () => {
      await page.setViewportSize(size);
      await page.waitForTimeout(300);
      const another = await settled(button(page, 'Another brewer for Kenya'));
      for (const target of [
        button(page, 'Add caffeine'),
        card(page, 'Kenya').getByText('232 g'),
        button(page, 'Pull Kenya with Machine'),
        button(page, 'Another brewer for Kenya'),
      ])
        await expect(target).toBeInViewport({ ratio: 0.99 });
      const { width, height } = size;
      const bar = await settled(dock);
      // A dock along the bottom covers nothing of the card.
      if (bar.width > bar.height) expect(another.y + another.height).toBeLessThanOrEqual(bar.y);
      expect(bar.x + bar.width).toBeLessThanOrEqual(width);
      expect(bar.y + bar.height).toBeLessThanOrEqual(height);
      const sideways = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(sideways).toBe(0);
    });
});

test('a fold keeps the freezer unfolded and a sheet open', async ({ page }) => {
  await openBar(page, [{ name: 'Kenya' }, { name: 'Jar', frozen: 250 }]);
  await page.setViewportSize(DUO.folded);
  await button(page, /^In the freezer/).click();
  await button(page, 'Another brewer for Kenya').click();
  const picker = page.getByRole('dialog', { name: 'Brew Kenya with' });
  for (const size of [DUO_BETWEEN, DUO.unfolded, DUO.unfoldedSideways, DUO.folded]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(300);
    await expect(picker.getByRole('button', { name: /V60/ })).toBeInViewport({ ratio: 0.99 });
  }
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(button(page, 'Thaw Jar')).toBeVisible();
});
