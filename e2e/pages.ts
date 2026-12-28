import { openBar } from './barStock';
import { type Browser, type BrowserContext, expect, type Page } from './fixtures';
import {
  APP_LOAD_TIMEOUT,
  changeSettings,
  createAccount,
  openAs,
  queuedCount,
  SYNC_TIMEOUT,
  settled,
  signIn,
} from './helpers';
import { atRest } from './paint';
import { modulesLoaded } from './server-connection';
import { standsStill } from './sizes';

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
  /** Opening it changes what the account has, so it never comes before others that share the account. */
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

/** Turns filters on, unless the device remembers them from the last time that the page was open. */
const filterBy =
  (...names: string[]) =>
  async (page: Page) => {
    if (await page.getByRole('button', { name: `Filter, ${names.length} on` }).isVisible()) return;
    await press('Filter')(page);
    const sheet = page.getByRole('dialog', { name: 'Filter' });
    for (const name of names)
      await sheet.getByRole('button', { name, exact: true }).first().click();
    await sheet.getByRole('button', { name: /^Show / }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole('list', { name: 'Filters on' }).getByRole('listitem')).toHaveCount(
      names.length,
    );
  };

/** Has the header say that a change is blocked. `blocked-changes.spec.ts` has one that really is. */
async function block(page: Page) {
  await page.evaluate(async () => {
    const { getSyncStatus, updateSyncStatus } = await import(
      /* @vite-ignore */ '/src/lib/syncStatus.ts'
    );
    // One of the changes that filled the bar would end it as it gets through.
    while (getSyncStatus().pending > 0) await new Promise((resolve) => setTimeout(resolve, 50));
    const blocked = { id: 'blocked', title: 'the brew of House Espresso', kind: 'made' };
    updateSyncStatus({ blocked, pending: 12, offline: false });
  });
  await press(/^Blocked/)(page);
}
async function askToDiscard(page: Page) {
  await block(page);
  await press('Discard change…')(page);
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
  { name: 'A blocked change', ...BAR, open: [block, 'Discard change…'] },
  { name: 'Discard it?', ...BAR, open: [askToDiscard, 'Keep it'] },
  { name: 'Keyboard shortcuts', ...BAR, open: [key('?'), 'Close what is open'] },
  { name: 'Beans', ...BEANS },
  { name: 'Beans, filtered', ...BEANS, narrow: filterBy('Unopened', 'Harbor'), changes: true },
  { name: 'A bag', path: ({ ids }) => `/cellar?bag=${ids[0]}`, shows: 'Finish bag' },
  {
    name: 'A question',
    path: ({ ids }) => `/cellar?bag=${ids[2]}`,
    shows: 'Finish bag',
    open: [press('Delete bag'), 'To put it away and keep it'],
  },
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
  {
    name: 'History, filtered',
    ...HISTORY,
    narrow: filterBy('Balanced', 'Not tasted'),
    changes: true,
  },
  { name: 'A brew', ...HISTORY, open: [press(/Kenya.*Harbor/), 'Made with'] },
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
  { name: 'Settings, Trash', path: '/settings/trash', shows: 'goes for good only when' },
  {
    name: 'Settings, Trash, empty',
    path: '/settings/trash',
    shows: 'The trash is empty',
    as: 'empty',
  },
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

/** The bar that was filled for who is signed in, if any, and how many rows of each collection they have. */
export type SignedIn = { bar: Bar | null; rows: Record<string, number> };

/** Signs in as a page wants it. The rows can still be on their way to the server. */
export async function signInAs(page: Page, as: Audited['as']): Promise<SignedIn> {
  const bar = await fillBar(page, as);
  return { bar, rows: bar ? (await countRows(page)).shown : {} };
}

/** How many rows of each collection a page shows, and how many the device has stored. */
const countRows = (page: Page) =>
  page.evaluate(async () => {
    const { syncedCollections } = await import(/* @vite-ignore */ '/src/lib/syncedCollection.ts');
    const shown: Record<string, number> = {};
    const stored: Record<string, number> = {};
    for (const [id, { collection }] of syncedCollections) {
      const { adapter } = collection.config.persistence;
      shown[id] = collection.size;
      // A browser without a database for them has an adapter without this.
      stored[id] = adapter.scanRows ? (await adapter.scanRows(id)).length : collection.size;
    }
    return { shown, stored };
  });

/** Deletes a brew and a drink, which leaves everything else as it was. */
const fillTrash = (page: Page, { ids, machine }: Pick<Bar, 'ids' | 'machine'>) =>
  page.evaluate(
    async ([bagId, brewerId]) => {
      const { logBrew, deleteBrew } = await import(/* @vite-ignore */ '/src/lib/brews.ts');
      const caffeine = await import(/* @vite-ignore */ '/src/lib/caffeine.ts');
      const now = new Date().toISOString();
      deleteBrew(logBrew({ bagId, brewerId, brewedAt: now, doseGrams: 17, yieldGrams: 30 }));
      const drink = { source: 'custom', label: 'Tea', caffeineMg: 47, consumedAt: now };
      caffeine.deleteCaffeineEntry(caffeine.addCaffeineEntry(drink));
    },
    [ids[0], machine],
  );

/** Signs in, and fills a bar for who has one. */
async function fillBar(page: Page, as: Audited['as']) {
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
    // Not `networkidle`: a production build always has requests for data open.
    await modulesLoaded(page);
  } else {
    const bar = await openBar(page, [
      { name: 'Kenya', pulled: 4.3 },
      { name: 'Huila', frozen: 100 },
      { name: 'Sidamo', opened: false },
    ]);
    await fillTrash(page, bar);
    if (as === 'guided') await changeSettings(page, { mode: 'guided' });
    return bar;
  }
  return null;
}

/** What opens over a page, or beside it: a sheet, the pane with an open bag, or the first question. */
const OPENED = '[role="dialog"], [role="alertdialog"], [data-detail-pane], [data-mode-question]';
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

/** Whether a page has at least these rows, also those that `shows` doesn't name. */
const hasRows = (page: Page, rows: SignedIn['rows']) =>
  page.evaluate(async (rows) => {
    if (Object.keys(rows).length === 0) return true;
    const { syncedCollections } = await import(/* @vite-ignore */ '/src/lib/syncedCollection.ts');
    return Object.entries(rows).every(
      ([id, count]) => (syncedCollections.get(id)?.collection.size ?? 0) >= count,
    );
  }, rows);

/**
 * Opens a page in a tab that is signed in for it. Fails while it is blank or has only its shell.
 * `watched` is for a page that is recorded: it looks on for a second after the page is there, since
 * what flashes late shows only to one who keeps looking.
 */
export async function openPage(
  page: Page,
  { path, shows, narrow, open }: Audited,
  { bar, rows }: SignedIn,
  { watched = false } = {},
) {
  if (typeof path !== 'string' && !bar) throw new Error('This page needs a bar');
  await page.goto(typeof path === 'string' ? path : path(bar as Bar));
  await says(page, shows, ANYWHERE);
  await expect
    .poll(() => hasRows(page, rows), {
      message: 'The page never had all rows',
      intervals: [20],
      timeout: APP_LOAD_TIMEOUT,
    })
    .toBe(true);
  if (watched) await page.waitForTimeout(1000);
  else await standsStill(page);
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

type Account = SignedIn & { context: BrowserContext; token: string };
/** The account with bags, gear and brews that the tests of this worker share. It ends with its browser. */
let shared: Account | undefined;

/** Whether the account still has its session: restoring a backup, for one, ends it. */
async function isSignedIn({ context, token }: Account) {
  const session = await context.request.get('/api/auth/get-session', {
    headers: { Authorization: `Bearer ${token}` },
  });
  return session.ok() && (await session.json()) !== null;
}

/**
 * Waits until the server has what was made and the device has stored it, so that the next tab can start
 * from that. One that is opened sooner starts from nothing, and its sync can hang for half a minute.
 */
async function handOver(page: Page, { bar }: SignedIn) {
  const id = bar?.account;
  if (id) await expect.poll(() => queuedCount(page, id), { timeout: SYNC_TIMEOUT }).toBe(0);
  await expect(async () => {
    const { shown, stored } = await countRows(page);
    expect(stored).toEqual(shown);
  }).toPass({ intervals: [100], timeout: SYNC_TIMEOUT });
}

/**
 * A tab that is signed in as the page wants it, and what opens the page there. Signing up and filling a
 * bar takes longer than most checks, so a worker does it once for the pages that see the usual account
 * and leave it as it is. The others are too few to share one.
 *
 * `close` is for the end of a test that passed. One that failed leaves the tab for Playwright's picture,
 * and the next test gets another worker.
 */
export async function prepare(browser: Browser, audited: Audited) {
  const shares = !audited.as && !audited.changes;
  if (shares && shared && !(await isSignedIn(shared))) {
    await shared.context.close();
    shared = undefined;
  }
  const known = shares ? shared : undefined;
  const context = known?.context ?? (await browser.newContext());
  const page = await context.newPage();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const signedIn = known ?? (await signInAs(page, audited.as));
  return {
    page,
    openPage: (how?: { watched: boolean }) => openPage(page, audited, signedIn, how),
    close: async () => {
      if (!shares) return context.close();
      if (!known) {
        // At the end, since by now most of it is done.
        await handOver(page, signedIn);
        const token = await page.evaluate(() => localStorage.getItem('dial-auth-token'));
        shared = { ...signedIn, context, token: token ?? '' };
      }
      await page.close();
    },
  };
}
