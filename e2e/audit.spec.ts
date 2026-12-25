import { openBar } from './barStock';
import { DESKTOP, DUO, DUO_BETWEEN, FOLD } from './devices';
import { expect, type Page, test } from './fixtures';
import {
  APP_LOAD_TIMEOUT,
  changeSettings,
  createAccount,
  openAs,
  settled,
  signIn,
} from './helpers';
import { atRest, lowContrast, watchFrames } from './paint';

// Every page in light and dark, as painted: whether all of it can be read, and whether nothing
// flashes as it opens and as the phone folds. Add a page to PAGES, in a line.

type Bar = Awaited<ReturnType<typeof openBar>>;
type Audited = {
  name: string;
  path: string | ((bar: Bar) => string);
  /** What to open there, such as a sheet. */
  open?: (page: Page) => Promise<unknown>;
  /** Seen by whom: an account with bags, gear and brews, one without, one that is new, nobody, or an admin. */
  as?: 'guided' | 'empty' | 'new' | 'nobody' | 'admin';
};

const press = (name: string | RegExp) => (page: Page) =>
  page
    .getByRole('button', { name, exact: typeof name === 'string' })
    .first()
    .click({ timeout: APP_LOAD_TIMEOUT });
const key = (key: string) => (page: Page) => page.keyboard.press(key);
/** Pulls a shot of 18 s, and says that it was sour. */
async function save(page: Page) {
  await press(/^Pull Kenya/)(page);
  await page
    .getByRole('group', { name: 'Shot time', exact: true })
    .getByRole('spinbutton')
    .fill('18');
  await press('Save')(page);
  await settled(page.getByRole('dialog', { name: 'How did it taste?' }));
}
async function advise(page: Page) {
  await save(page);
  await expect(async () => {
    await press('Sour / Sharp')(page);
    await expect(page.getByRole('dialog', { name: /finer/ })).toBeVisible({ timeout: 500 });
  }).toPass();
}

/** The list has every account that the tests made, which takes too long to measure. */
async function findOne(page: Page) {
  await page.getByRole('searchbox', { name: 'Search users' }).fill('user@example.com');
  await expect(page.getByText('user@example.com', { exact: true })).toBeVisible();
  await expect(page.getByText('admin@example.com', { exact: true })).toHaveCount(0);
}

const grinderOf = ({ grinderId }: Bar) => `/cellar?view=gear&grinder=${grinderId}`;

const PAGES: Audited[] = [
  { name: 'Sign in', path: '/login', as: 'nobody' },
  { name: 'The first question', path: '/', as: 'new' },
  { name: 'An empty Bar', path: '/', as: 'empty' },
  { name: 'Bar', path: '/' },
  { name: 'Bar, Guided', path: '/', as: 'guided' },
  { name: 'Another brewer', path: '/', open: press(/^Another brewer/) },
  { name: 'Add caffeine', path: '/', open: key('c') },
  { name: 'Keyboard shortcuts', path: '/', open: key('?') },
  { name: 'Beans', path: '/cellar' },
  { name: 'A bag', path: ({ ids }) => `/cellar?bag=${ids[0]}` },
  { name: 'New bag', path: '/cellar', open: press('New bag') },
  { name: 'Freeze', path: ({ ids }) => `/cellar?bag=${ids[0]}`, open: press('Freeze') },
  { name: 'Gear', path: '/cellar?view=gear' },
  { name: 'A grinder', path: grinderOf },
  { name: 'Swap burrs', path: grinderOf, open: press(/^Swap burrs/) },
  { name: 'New grinder', path: '/cellar?view=gear', open: press('New grinder') },
  { name: 'What do you brew with?', path: '/cellar?view=gear', open: press('New brewer') },
  { name: 'Caffeine', path: '/insights' },
  { name: 'History', path: '/insights?view=history' },
  { name: 'A brew', path: '/insights?view=history', open: press(/Kenya.*Harbor/) },
  { name: 'History filters', path: '/insights?view=history', open: press('Filter') },
  { name: 'Drift', path: '/insights?view=drift' },
  { name: 'Brew', path: ({ ids, machine }) => `/brew?bag=${ids[0]}&brewer=${machine}` },
  {
    name: 'Brew, Guided',
    path: ({ ids, machine }) => `/brew?bag=${ids[0]}&brewer=${machine}`,
    as: 'guided',
  },
  { name: 'Brew, pour-over', path: ({ ids, v60 }) => `/brew?bag=${ids[0]}&brewer=${v60}` },
  { name: 'How did it taste?', path: '/', open: save },
  { name: 'Advice', path: '/', open: advise, as: 'guided' },
  { name: 'Settings, Bar', path: '/settings/bar' },
  { name: 'Settings, Caffeine', path: '/settings/caffeine' },
  { name: 'Settings, Appearance', path: '/settings/appearance' },
  { name: 'Settings, Account', path: '/settings/account' },
  { name: 'Settings, Update', path: '/settings/update' },
  { name: 'Settings, Users', path: '/settings/admin/users', open: findOne, as: 'admin' },
  { name: 'Settings, Backups', path: '/settings/admin/backups', as: 'admin' },
];

const SIZES = {
  'duo folded': DUO.folded,
  'duo folded sideways': DUO.foldedSideways,
  'duo unfolded': DUO.unfolded,
  'fold folded': FOLD.folded,
  'fold unfolded': FOLD.unfolded,
  desktop: DESKTOP,
};
const SCHEMES = ['light', 'dark'] as const;

/** Signs in as the page wants it, and returns what opens the page. */
async function prepare(page: Page, { path, as, open }: Audited) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  let address = typeof path === 'string' ? path : '';
  if (as === 'nobody') await page.goto(address);
  else if (as === 'admin') {
    await page.goto('/login');
    await signIn(page, { email: 'admin@example.com' }, 'adminadmin');
    await expect(page).not.toHaveURL(/login/, { timeout: APP_LOAD_TIMEOUT });
  } else if (as === 'new' || as === 'empty') {
    const mode = as === 'new' ? null : 'guided';
    await openAs(page, await createAccount(page.request, undefined, mode), address);
    // Firefox can crash when a page that is still starting is loaded again.
    await expect(page.locator('[data-page-header]').first()).toBeAttached({
      timeout: APP_LOAD_TIMEOUT,
    });
    await page.waitForLoadState('networkidle').catch(() => {});
  } else {
    const bar = await openBar(page, [
      { name: 'Kenya', pulled: 4.3 },
      { name: 'Huila', frozen: 100 },
      { name: 'Sidamo', opened: false },
    ]);
    if (as === 'guided') await changeSettings(page, { mode: 'guided' });
    if (typeof path !== 'string') address = path(bar);
  }
  return async () => {
    await page.goto(address);
    await expect(page.locator('#root')).not.toBeEmpty({ timeout: APP_LOAD_TIMEOUT });
    // What a page says comes with its rows, a moment after the page itself.
    await expect(page.getByText(/\S/).first()).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
    await page.waitForTimeout(1000);
    await open?.(page);
    await atRest(page);
  };
}

test.describe('can be read, as painted', () => {
  test.describe.configure({ mode: 'parallel' });
  for (const audited of PAGES)
    test(audited.name, async ({ page }, info) => {
      const openPage = await prepare(page, audited);
      await openPage();
      // A phone's own page, with its touch styles, and every size on a computer.
      const own = page.viewportSize() ?? DESKTOP;
      const sizes = info.project.use.isMobile ? { phone: own } : SIZES;
      const problems: string[] = [];
      for (const [size, viewport] of Object.entries(sizes)) {
        await page.setViewportSize(viewport);
        // Longer than a fold takes to settle.
        await page.waitForTimeout(250);
        for (const scheme of SCHEMES) {
          await page.emulateMedia({ colorScheme: scheme });
          await page.evaluate(() => window.scrollTo(0, 0));
          const found = await lowContrast(page);
          problems.push(...found.map((problem) => `${size}, ${scheme}: ${problem}`));
        }
      }
      expect(problems).toEqual([]);
    });
});

test.describe('opens and folds without a wrong frame', () => {
  test.describe.configure({ mode: 'parallel' });
  for (const audited of PAGES)
    test(audited.name, async ({ page, browserName }, info) => {
      test.skip(browserName !== 'chromium', 'Records frames through Chromium’s own protocol');
      test.skip(!!info.project.use.isMobile, 'Sets its own sizes, so once is enough');
      const openPage = await prepare(page, audited);
      for (const scheme of SCHEMES) {
        // The device's own scheme is the other one, which is what a flash would show.
        await page.emulateMedia({ colorScheme: scheme === 'dark' ? 'light' : 'dark' });
        await page.evaluate(
          (theme) => localStorage.setItem('dial-theme', JSON.stringify(theme)),
          scheme,
        );
        await page.setViewportSize(DUO.folded);
        // Once before, so that the page it is recorded from has the scheme too.
        await openPage();
        const stop = await watchFrames(page, scheme);
        await openPage();
        for (const size of [DUO_BETWEEN, DUO.unfolded, DUO_BETWEEN, DUO.folded]) {
          await page.setViewportSize(size);
          await page.waitForTimeout(size === DUO_BETWEEN ? 60 : 400);
        }
        const { wrong, count } = await stop();
        expect(wrong, `${scheme}, ${count} frames`).toEqual([]);
        expect(count).toBeGreaterThan(3);
      }
    });
});
