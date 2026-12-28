import { expect, type Page, type Route, test } from './fixtures';
import {
  APP_LOAD_TIMEOUT,
  BAR_SETTINGS,
  disconnect,
  expectAgreement,
  expectBarOf,
  expectServer,
  expectStored,
  keptData,
  moveBar,
  newSession,
  queuedCount,
  SYNC_TIMEOUT,
  signOutAccount,
  signOutMark,
  signUpAtBar,
  syncStatus,
  type TestAccount,
  takenCount,
  takenOnDevice,
  watchWrites,
  zoneShown,
  zoneWrite,
} from './helpers';

// Changes the server has taken, followed by two tabs that read the log at different speeds
// (`docs/sync.md`, "Several tabs").

type Message = {
  value?: { time_zone?: string };
  headers: { control?: string; lsn?: string; op_position?: number };
};

/** Where a tab leaves when its comparison ended. */
type Comparing = { comparison: Promise<number> };

/**
 * Has a tab read the bar's log only up to where it moves to a zone, as if it had asked just before.
 * Its later requests are held.
 */
async function slowReader(page: Page) {
  let isHolding = false;
  let zone: string | null = null;
  const held: Route[] = [];
  async function answer(route: Route) {
    if (zone === null) return route.fallback();
    const response = await route.fetch();
    const messages: unknown = await response.json().catch(() => null);
    const end = Array.isArray(messages)
      ? messages.findIndex(({ value }: Message) => value?.time_zone === zone)
      : -1;
    if (end < 0) return route.fulfill({ response });
    const read = (messages as Message[]).slice(0, end);
    const last = read.at(-1);
    if (!last) throw new Error(`Nothing comes before ${zone}.`);
    isHolding = true;
    await route.fulfill({
      response,
      headers: {
        ...response.headers(),
        'electric-offset': `${last.headers.lsn}_${last.headers.op_position}`,
        'electric-up-to-date': '',
      },
      json: [...read, { headers: { control: 'up-to-date' } }],
    });
  }
  await page.route(/\/api\/shapes\/bars\?/, async (route) => {
    if (isHolding) held.push(route);
    else await answer(route);
  });
  /** Waits until the tab has read all it was given: only then does it ask for more. */
  const isWaiting = () =>
    expect.poll(() => held.length, { timeout: APP_LOAD_TIMEOUT }).toBeGreaterThan(0);
  return {
    isWaiting,
    hold: async () => {
      isHolding = true;
      await isWaiting();
    },
    readUntil: async (next: string) => {
      zone = next;
      isHolding = false;
      await Promise.all(held.splice(0).map(answer));
    },
  };
}

/** How far the device has read the log without the one change it keeps as taken. */
async function keptOffset(page: Page, account: TestAccount) {
  const [taken] = Object.values(await takenOnDevice(page, account));
  return taken ? (JSON.parse(taken).sent[0].sentAt.offset as string) : null;
}

test('a change shows after an offline restart though a slower tab read the log after a faster one', async ({
  page,
  context,
}) => {
  test.slow();
  const slow = await slowReader(page);
  const account = await signUpAtBar(page);
  await expectAgreement(page, account);
  await expectStored(page, 'bars', [{ timeZone: 'UTC' }]);
  await expect.poll(() => takenCount(page, account)).toBe(0);
  /** Another device moves the bar. */
  const move = async (timeZone: string) => {
    const moved = await page.request.patch('/api/bar', {
      headers: account.headers,
      data: { timeZone },
    });
    expect(moved.ok()).toBe(true);
  };

  // Something for the request that is under way, which may otherwise wait for it.
  const holding = slow.hold();
  await move('Europe/Paris');
  await holding;
  // Another device moves the bar twice, and then this one does.
  await move('Asia/Tokyo');
  await move('America/Lima');
  await moveBar(page, 'Asia/Seoul');
  await expect
    .poll(() => keptOffset(page, account), { timeout: APP_LOAD_TIMEOUT })
    .toEqual(expect.any(String));
  const before = await keptOffset(page, account);

  // A tab that opens now follows the change too, and has read both of the others.
  const second = await context.newPage();
  const fast = await slowReader(second);
  await fast.readUntil('Asia/Seoul');
  await second.goto(BAR_SETTINGS);
  await fast.isWaiting();
  await expect
    .poll(() => keptOffset(second, account), { timeout: APP_LOAD_TIMEOUT })
    .not.toBe(before);
  const further = await keptOffset(second, account);
  await expectStored(second, 'bars', [{ timeZone: 'America/Lima' }]);

  // The first tab only now reads the first of them.
  await slow.readUntil('America/Lima');
  await slow.isWaiting();
  // Nothing says when it has kept its place, if it does.
  await page.waitForTimeout(1000);
  // Soft, so that a failure also says what the next page shows.
  expect.soft(await keptOffset(page, account)).toBe(further);

  await disconnect(context);
  const reopened = await context.newPage();
  await Promise.all([page.close(), second.close()]);
  await reopened.goto(BAR_SETTINGS);
  await expectBarOf(reopened, account, 'Asia/Seoul');
});

test.describe('while another tab is busy comparing what is kept', () => {
  test.skip(({ isMobile }) => isMobile, 'What the device stores does not depend on the layout.');

  /**
   * Opens a tab that asks what is kept of a change, and is too busy to hear it until `finish`. The
   * first tab has the outbox.
   */
  async function busyTab(page: Page, account: TestAccount) {
    const other = await page.context().newPage();
    await other.goto(BAR_SETTINGS);
    await expectBarOf(other, account);
    let hold = (_: Route) => {};
    const busy = new Promise<Route>((resolve) => {
      hold = resolve;
    });
    await other.route('**/busy', (route) => hold(route));
    // Not awaited before it is busy: with a trace, Playwright ends a step only once it has a picture
    // of its page.
    const asked = other.evaluate(async (userId) => {
      const { openOutbox } = await import(/* @vite-ignore */ '/src/lib/localStore.ts');
      const { taken } = await openOutbox(userId);
      await taken.take('compared', 'made up');
      const { get } = IDBObjectStore.prototype;
      await new Promise<void>((resolve) => {
        IDBObjectStore.prototype.get = function (key) {
          if (key === 'taken:compared') {
            IDBObjectStore.prototype.get = get;
            setTimeout(() => {
              // Nothing else runs in the tab until this is answered.
              const request = new XMLHttpRequest();
              request.open('GET', '/busy', false);
              request.send();
            });
            resolve();
          }
          return get.call(this, key);
        };
        const over = () => Date.now();
        (window as unknown as Comparing).comparison = taken
          .forget('compared', 'as found')
          .then(over, over);
      });
    }, account.user.id);
    const held = await busy;
    return {
      other,
      finish: async () => {
        await held.fulfill({ body: '' });
        await asked;
      },
      /** When the comparison was over. */
      comparedAt: () => other.evaluate(() => (window as unknown as Comparing).comparison),
    };
  }

  test('a change made in the first outlives its page, and is sent once', async ({
    page,
    context,
  }) => {
    test.slow();
    const account = await signUpAtBar(page);
    await expectAgreement(page, account);
    await expectStored(page, 'bars', [{ timeZone: 'UTC' }]);
    await expect.poll(() => takenCount(page, account)).toBe(0);
    const { other, finish, comparedAt } = await busyTab(page, account);
    // What the busy tab has open brings it nothing before the change below is sent.
    const reconnect = await disconnect(context, undefined, page);
    // The page would ask first if it had not heard yet that the change is stored. One that is killed
    // cannot.
    page.on('dialog', (dialog) => dialog.accept());
    await moveBar(page, 'Asia/Seoul');
    await page.reload();
    const left = await page.evaluate(() => performance.timeOrigin);
    await finish();
    expect(await queuedCount(page, account)).toBe(1);
    // The other tab was still at it as the first one left the page. Otherwise this shows nothing.
    expect(await comparedAt()).toBeGreaterThan(left);

    const writes = watchWrites(context);
    await reconnect();
    await expectServer(page, account, 'bars', { timeZone: 'Asia/Seoul' });
    for (const tab of [page, other]) {
      await expect(syncStatus(tab)).toHaveCount(0, { timeout: SYNC_TIMEOUT });
      await expect(zoneShown(tab, 'Asia/Seoul')).toBeVisible({ timeout: SYNC_TIMEOUT });
      await expectAgreement(tab, account);
    }
    expect(await queuedCount(page, account)).toBe(0);
    expect(writes).toContainEqual({ what: zoneWrite('Asia/Seoul'), token: account.token });
    expect(writes.filter(({ what }) => what === zoneWrite('Asia/Seoul'))).toHaveLength(1);
  });

  test('a sign-out in the first leaves nothing behind, and sends nothing', async ({
    page,
    context,
  }) => {
    test.slow();
    const account = await signUpAtBar(page);
    await expectAgreement(page, account);
    await expect.poll(() => takenCount(page, account)).toBe(0);
    const { other, finish } = await busyTab(page, account);
    const reconnect = await disconnect(context, '**/api/bar');
    await moveBar(page, 'Asia/Seoul');
    await expect.poll(() => queuedCount(page, account)).toBe(1);
    const leaving = signOutAccount(page, account);
    const mark = signOutMark(account);
    await page.waitForFunction((mark) => localStorage.getItem(mark) === 'true', mark);
    // The other tab hears what it had asked for only now. The browser deletes nothing before that.
    await finish();
    await leaving;
    await expect(page.getByLabel('Email')).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
    await reconnect();
    await expect(other.getByLabel('Email')).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
    await expect.poll(() => keptData(page), { timeout: SYNC_TIMEOUT }).toEqual([]);
    // Whichever tab got to send it would have by now.
    await page.waitForTimeout(2000);
    const back = await newSession(page.request, account);
    await expectServer(page, back, 'bars', { timeZone: 'UTC' });
    expect(await keptData(page)).toEqual([]);
  });
});
