import type { TasteBucket } from '@dial/shared';
import { openBar } from './barStock';
import { DUO, DUO_BETWEEN } from './devices';
import { expect, type Locator, type Page, test } from './fixtures';
import { APP_LOAD_TIMEOUT, disconnect, expectAgreement, expectReachable, settled } from './helpers';
import { testEverySize } from './sizes';

// Guided as someone uses it. What the steps say after each kind of shot is in `guidedPlan.test.ts`.

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' });
const field = (page: Page, name: string) =>
  page.getByRole('group', { name, exact: true }).getByRole('spinbutton');
const steps = (page: Page) => page.getByRole('region', { name: 'Dialing in' });
const sheet = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true });
const pullKenya = (page: Page) => button(page, 'Pull Kenya with Machine').click();

const setMode = (page: Page, mode: 'guided' | 'streamlined') =>
  page.evaluate(async (chosen) => {
    const { updateUserSettings } = await import(/* @vite-ignore */ '/src/lib/userSettings.ts');
    updateUserSettings({ mode: chosen });
  }, mode);

/** A bag that gave one shot of 18 s, in Guided. Its taste comes with advice that waits. */
async function openGuided(page: Page, taste?: TasteBucket) {
  const bar = await openBar(page, [{ name: 'Kenya' }]);
  await setMode(page, 'guided');
  const { ids, machine, grinderId } = bar;
  if (taste)
    await page.evaluate(
      async ({ bagId, brewerId, grinder, tasted }) => {
        const { logBrew } = await import(/* @vite-ignore */ '/src/lib/brews.ts');
        const { setTaste } = await import(/* @vite-ignore */ '/src/lib/brewAdvice.ts');
        const id = logBrew({
          bagId,
          brewerId,
          grinderId: grinder,
          grindSetting: 4.3,
          brewedAt: new Date().toISOString(),
          drinkStyle: 'straight_espresso',
          doseGrams: 18,
          yieldGrams: 36,
          brewTimeSeconds: 18,
          guidedStep: 1,
        });
        setTaste(id, tasted);
      },
      { bagId: ids[0] as string, brewerId: machine, grinder: grinderId, tasted: taste },
    );
  return bar;
}

/** Saves the shot with its time, and answers how it tasted once the sheet takes touches. */
async function saveShot(page: Page, seconds: string, taste: string, headline: string) {
  await field(page, 'Shot time').fill(seconds);
  await button(page, 'Save').click();
  const question = sheet(page, 'How did it taste?');
  await settled(question);
  await expect(async () => {
    await question.getByRole('button', { name: taste, exact: true }).click({ timeout: 1000 });
    await expect(sheet(page, headline)).toBeVisible({ timeout: 300 });
  }).toPass();
}

test('three shots lead from sour to dialed in, the first offline and in a fold', async ({
  page,
  context,
}) => {
  const { account } = await openGuided(page);
  await page.setViewportSize(DUO.folded);
  await expectAgreement(page, account, ['bags', 'userSettings']);
  const reconnect = await disconnect(context);
  await pullKenya(page);
  await expect(steps(page).getByRole('listitem').first()).toHaveAttribute('aria-current', 'step');
  // Nothing says where to start on a new grinder, so the grind is open.
  await field(page, 'Grind').fill('4.3');
  await expect(field(page, 'Yield')).toHaveCount(0);
  await saveShot(page, '18', 'Sour / Sharp', 'Grind finer: 4.0');

  // The value that is being moved comes along as the phone unfolds.
  await button(page, 'More next grind').click();
  for (const size of [DUO_BETWEEN, DUO.unfoldedSideways, DUO.foldedSideways, DUO.folded]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(200);
  }
  await button(page, 'Apply to next shot').click();
  await expect(page.getByText('Next: 4.1')).toBeVisible();
  await reconnect();

  await pullKenya(page);
  await expect(steps(page).getByText('Grind finer: 4.1')).toBeVisible();
  await expect(field(page, 'Grind')).toHaveValue('4.1');
  await button(page, /^Yield 36 g/).click();
  await button(page, 'Change anyway').click();
  await field(page, 'Yield').fill('37');
  await page.setViewportSize(DUO.unfoldedSideways);
  await expect(field(page, 'Yield')).toHaveValue('37');
  await saveShot(page, '29', 'Sour / Sharp', 'Let it run to 42 g in the cup');
  await button(page, 'Apply to next shot').click();

  await pullKenya(page);
  await expect(field(page, 'Yield')).toHaveValue('42');
  await saveShot(page, '32', 'Balanced', "That's it. Keep this recipe");
  await button(page, 'Done').click();
  await pullKenya(page);
  await expect(steps(page).getByText('Dialed in')).toBeVisible();
  await expectAgreement(page, account, ['bags', 'brewLogs', 'userSettings']);
});

test('another mode in the middle of a session keeps the brew, the timer and the place', async ({
  page,
}) => {
  await openGuided(page, 'sour');
  await pullKenya(page);
  await button(page, 'Start').click();
  // A wet finger touches twice, and the stepper comes where the button was.
  await button(page, 'Use 4.0').dblclick();
  await button(page, /^Dose 18 g/).click();
  await button(page, 'Change anyway').click();
  await button(page, 'More dose').click();
  await setMode(page, 'streamlined');
  await expect(steps(page)).toHaveCount(0);
  await expect(field(page, 'Dose')).toHaveValue('18.1');
  await expect(field(page, 'Grind')).toHaveValue('4.0');
  await expect(button(page, 'Pause')).toBeVisible();
  await page.reload();
  await expect(field(page, 'Dose')).toHaveValue('18.1', { timeout: APP_LOAD_TIMEOUT });
  await setMode(page, 'guided');
  await expect(steps(page).getByText('Grind finer: 4.0')).toBeVisible();
  await expect(steps(page).locator('[aria-current=step]')).toHaveText(/Coarse grind/);
  await expect(field(page, 'Dose')).toHaveValue('18.1');
  await expect(button(page, 'Pause')).toBeVisible();
});

async function expectInReach(page: Page, targets: Locator[]) {
  for (const target of targets) await expectReachable(page, target);
}

testEverySize('The step, its advice, the timer and Save are', {
  open: async (page) => {
    await openGuided(page, 'sour');
    await pullKenya(page);
  },
  check: async (page) => {
    await page.evaluate(() => window.scrollTo(0, 0));
    await expectInReach(page, [
      button(page, 'Start'),
      button(page, 'Save'),
      button(page, 'Not now'),
      button(page, 'Use 4.0'),
    ]);
    const locked = button(page, /^Yield 36 g/);
    await locked.scrollIntoViewIfNeeded();
    await locked.click({ trial: true });
  },
});

testEverySize('The field to change is', {
  open: async (page) => {
    await openGuided(page, 'sour');
    await pullKenya(page);
    await button(page, 'Use 4.0').click();
  },
  check: async (page) => {
    await page.evaluate(() => window.scrollTo(0, 0));
    await expectInReach(page, [
      button(page, 'Start'),
      button(page, 'Save'),
      button(page, 'More grind'),
    ]);
  },
});

testEverySize('The advice after a taste is', {
  open: async (page) => {
    await openGuided(page, 'sour');
    await page.evaluate(async () => {
      const { askTaste } = await import(/* @vite-ignore */ '/src/lib/tasteQuestion.ts');
      const { brewLogs } = await import(/* @vite-ignore */ '/src/lib/synced/brewLogs.ts');
      askTaste([...brewLogs.keys()][0]);
    });
  },
  check: async (page) => {
    await expect(sheet(page, 'Grind finer: 4.0')).toBeVisible();
    await expectInReach(page, [
      button(page, 'Change the taste'),
      button(page, 'More next grind'),
      button(page, 'Not now'),
      button(page, 'Apply to next shot'),
    ]);
  },
});
