import { openBar } from './barStock';
import { expect, type Page } from './fixtures';
import {
  APP_LOAD_TIMEOUT,
  changeSettings,
  createAccount,
  openAs,
  settled,
  signIn,
} from './helpers';
import { atRest } from './paint';

// Every page, view and sheet, for the specs that look at all of them. Add one in a line.

type Bar = Awaited<ReturnType<typeof openBar>>;
export type Audited = {
  name: string;
  path: string | ((bar: Bar) => string);
  /** What to open there, such as a sheet. */
  open?: (page: Page) => Promise<unknown>;
  /** Seen by whom: an account with bags, gear and brews, one without, one that is new, nobody, or an admin. */
  as?: 'guided' | 'empty' | 'new' | 'nobody' | 'admin';
  /** Opening it changes what the account has, so it goes after the others that share it. */
  changes?: true;
};

const press = (name: string | RegExp) => (page: Page) =>
  page
    .getByRole('button', { name, exact: typeof name === 'string' })
    .first()
    .click({ timeout: APP_LOAD_TIMEOUT });
const key = (key: string) => (page: Page) => page.keyboard.press(key);
/** Pulls a shot of 18 s, and says that it was sour. */
async function save(page: Page) {
  // The logger starts from the last grind, so it needs the brews, which can come after their bag.
  await expect(page.getByRole('button', { name: /^Last Kenya/ })).toContainText('4.3', {
    timeout: APP_LOAD_TIMEOUT,
  });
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

export const PAGES: Audited[] = [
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
  { name: 'How did it taste?', path: '/', open: save, changes: true },
  { name: 'Advice', path: '/', open: advise, as: 'guided', changes: true },
  { name: 'Settings, Bar', path: '/settings/bar' },
  { name: 'Settings, Caffeine', path: '/settings/caffeine' },
  { name: 'Settings, Appearance', path: '/settings/appearance' },
  { name: 'Settings, Account', path: '/settings/account' },
  { name: 'Settings, Update', path: '/settings/update' },
  { name: 'Settings, Users', path: '/settings/admin/users', open: findOne, as: 'admin' },
  { name: 'Settings, Backups', path: '/settings/admin/backups', as: 'admin' },
];

/** Signs in as a page wants it, and returns the bar that was filled for it, if any. */
export async function signInAs(page: Page, as: Audited['as']) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  if (as === 'nobody') await page.goto('/login');
  else if (as === 'admin') {
    await page.goto('/login');
    await signIn(page, { email: 'admin@example.com' }, 'adminadmin');
    await expect(page).not.toHaveURL(/login/, { timeout: APP_LOAD_TIMEOUT });
  } else if (as === 'new' || as === 'empty') {
    const mode = as === 'new' ? null : 'guided';
    await openAs(page, await createAccount(page.request, undefined, mode), '/');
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
    return bar;
  }
  return null;
}

/** Opens a page in a tab that `signInAs` signed in. */
export async function openPage(page: Page, { path, open }: Audited, bar: Bar | null) {
  if (typeof path !== 'string' && !bar) throw new Error('This page needs a bar');
  await page.goto(typeof path === 'string' ? path : path(bar as Bar));
  await expect(page.locator('#root')).not.toBeEmpty({ timeout: APP_LOAD_TIMEOUT });
  // What a page says comes with its rows, a moment after the page itself.
  await expect(page.getByText(/\S/).first()).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
  await page.waitForTimeout(1000);
  await open?.(page);
  await atRest(page);
}

/** Signs in as the page wants it, and returns what opens the page. */
export async function prepare(page: Page, audited: Audited) {
  const bar = await signInAs(page, audited.as);
  return () => openPage(page, audited, bar);
}
