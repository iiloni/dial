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
  /**
   * What the page itself says once its rows are there, for `openPage` to wait for. Not its title, its
   * tabs or the dock: they come first, and a page with only those has nothing to check.
   */
  shows: string;
  /** Narrows a long list there, and waits until it has: that adds no words of its own. */
  narrow?: (page: Page) => Promise<unknown>;
  /** What to open there, such as a sheet, and what that says. The page behind it doesn't count. */
  open?: [act: (page: Page) => Promise<unknown>, shows: string];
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

/** The shot that was logged, on the Bar and in the history. Without its time, which `save` changes. */
const SHOT = '18 g → 36 g · 4.3';
const BAR = { path: '/', shows: SHOT };
const EMPTY_BAR = { path: '/', shows: 'Your bar is empty' };
const BEANS = { path: '/cellar', shows: '250 g' };
const GEAR = { path: '/cellar?view=gear', shows: '0 to 10 by 0.1' };
const GRINDER = { path: grinderOf, shows: 'Adjust zero point' };
const HISTORY = { path: '/insights?view=history', shows: SHOT };

export const PAGES: Audited[] = [
  { name: 'Sign in', path: '/login', shows: 'Need an account? Sign up', as: 'nobody' },
  { name: 'The first question', path: '/', shows: 'How do you want to use Dial?', as: 'new' },
  { name: 'An empty Bar', ...EMPTY_BAR, as: 'empty' },
  { name: 'Bar', ...BAR },
  { name: 'Bar, Guided', ...BAR, as: 'guided' },
  { name: 'Another brewer', ...BAR, open: [press(/^Another brewer/), 'V60'] },
  { name: 'Add caffeine', ...BAR, open: [key('c'), 'Matcha'] },
  { name: 'Keyboard shortcuts', ...BAR, open: [key('?'), 'Close what is open'] },
  { name: 'Beans', ...BEANS },
  { name: 'A bag', path: ({ ids }) => `/cellar?bag=${ids[0]}`, shows: 'Finish bag' },
  { name: 'New bag', ...BEANS, open: [press('New bag'), 'Which coffee?'] },
  {
    name: 'Freeze',
    path: ({ ids }) => `/cellar?bag=${ids[0]}`,
    shows: 'Finish bag',
    open: [press('Freeze'), 'How much'],
  },
  { name: 'Gear', ...GEAR },
  { name: 'A grinder', ...GRINDER },
  { name: 'Swap burrs', ...GRINDER, open: [press(/^Swap burrs/), 'For when other burrs go in.'] },
  { name: 'New grinder', ...GEAR, open: [press('New grinder'), 'Which way is finer?'] },
  { name: 'What do you brew with?', ...GEAR, open: [press('New brewer'), 'Kalita Wave'] },
  { name: 'Caffeine', path: '/insights', shows: 'Active caffeine' },
  { name: 'History', ...HISTORY },
  { name: 'A brew', ...HISTORY, open: [press(/Kenya.*Harbor/), 'Delete brew'] },
  { name: 'History filters', ...HISTORY, open: [press('Filter'), 'Not tasted'] },
  { name: 'Drift', path: '/insights?view=drift', shows: 'Niche' },
  {
    name: 'Brew',
    path: ({ ids, machine }) => `/brew?bag=${ids[0]}&brewer=${machine}`,
    shows: 'Pre-infusion',
  },
  {
    name: 'Brew, Guided',
    path: ({ ids, machine }) => `/brew?bag=${ids[0]}&brewer=${machine}`,
    shows: 'Weigh the same dose every time',
    as: 'guided',
  },
  {
    name: 'Brew, pour-over',
    path: ({ ids, v60 }) => `/brew?bag=${ids[0]}&brewer=${v60}`,
    shows: 'Water temperature',
  },
  { name: 'How did it taste?', ...BAR, open: [save, 'Syrupy'], changes: true },
  {
    name: 'Advice',
    ...BAR,
    open: [advise, 'Apply to next shot'],
    as: 'guided',
    changes: true,
  },
  { name: 'Settings, Bar', path: '/settings/bar', shows: 'Temperature' },
  { name: 'Settings, Caffeine', path: '/settings/caffeine', shows: 'Bedtime cutoff' },
  { name: 'Settings, Appearance', path: '/settings/appearance', shows: 'Only on this device.' },
  { name: 'Settings, Account', path: '/settings/account', shows: 'This device' },
  { name: 'Settings, Update', path: '/settings/update', shows: 'Check for updates' },
  {
    name: 'Settings, Users',
    path: '/settings/admin/users',
    shows: 'Server accounts',
    narrow: findOne,
    as: 'admin',
  },
  {
    name: 'Settings, Backups',
    path: '/settings/admin/backups',
    shows: 'Back up this server',
    as: 'admin',
  },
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

/** What opens over a page, or beside it: a sheet, the pane with an open bag, or the first question. */
const OPENED = '[role="dialog"], [data-detail-pane], [data-mode-question]';
const ANYWHERE = `main, ${OPENED}`;

/** Where this is said in sight of the user, and not by the shell around the page. */
const words = (page: Page, text: string, where: string) =>
  page.locator(where).getByText(text).filter({ visible: true });

/**
 * Waits for a page or a sheet to say this. Any text would not do: the shell has some of its own, such as
 * the hidden "Skip to content", while the page's code and rows are on their way.
 */
const says = (page: Page, text: string, where: string) =>
  expect(words(page, text, where).first(), `The page never said "${text}"`).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });

/** Opens a page in a tab that `signInAs` signed in. Fails while it is blank or has only its shell. */
export async function openPage(
  page: Page,
  { path, shows, narrow, open }: Audited,
  bar: Bar | null,
) {
  if (typeof path !== 'string' && !bar) throw new Error('This page needs a bar');
  await page.goto(typeof path === 'string' ? path : path(bar as Bar));
  await says(page, shows, ANYWHERE);
  // For what flashes just after, and for rows that nothing above waits for.
  await page.waitForTimeout(1000);
  await narrow?.(page);
  if (open) {
    const [act, opened] = open;
    // Such as in the open bag that a sheet goes over. One that never opened would pass for one that did.
    const before = await words(page, opened, OPENED).count();
    expect(before, `"${opened}" is there before it is opened`).toBe(0);
    await act(page);
    await says(page, opened, OPENED);
  }
  await atRest(page);
}

/** Signs in as the page wants it, and returns what opens the page. */
export async function prepare(page: Page, audited: Audited) {
  const bar = await signInAs(page, audited.as);
  return () => openPage(page, audited, bar);
}
