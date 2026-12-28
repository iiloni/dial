import { type APIRequestContext, expect, type Page, test } from './fixtures';
import {
  APP_LOAD_TIMEOUT,
  type CollectionId,
  createAccount,
  expectAgreement,
  expectShown,
  SYNC_TIMEOUT,
  serverRows,
  shownRows,
  signUp,
  sql,
  type TestAccount,
} from './helpers';

// A page starts with the rows an earlier one saved, and asks the server only for what has changed
// since (docs/sync.md, "Down"). Here nothing of the app is open while it changes.

/** All but the settings: `caffeineEntries` is chosen by the user, and the others by their bar. */
const COLLECTIONS = [
  'bars',
  'grinders',
  'burrZeroEvents',
  'brewers',
  'coffees',
  'bags',
  'freezeIntervals',
  'brewLogs',
  'caffeineEntries',
] as const satisfies readonly CollectionId[];

/** A row in each collection of an account's bar. Returns the coffee's id. */
async function fill(request: APIRequestContext, { headers }: TestAccount, name: string) {
  const post = async (path: string, data: object) => {
    const id = crypto.randomUUID();
    const response = await request.post(`/api/${path}`, { headers, data: { id, ...data } });
    expect(response.ok(), `${path}: ${await response.text()}`).toBeTruthy();
    return id;
  };
  const grinderId = await post('grinders', { name, scaleMin: 0, scaleMax: 10, scaleStep: 0.1 });
  await post('burr-zero-events', {
    grinderId,
    eventType: 'adjust_zero',
    occurredAt: '2026-12-01T09:00:00.000Z',
  });
  const brewerId = await post('brewers', { name, archetype: 'espresso' });
  const coffeeId = await post('coffees', { name, roaster: 'Harbor' });
  const bagId = await post('bags', { coffeeId, initialWeightGrams: 250, currency: 'EUR' });
  await post('freeze-intervals', {
    bagId,
    weightGrams: 100,
    frozenAt: '2026-12-02T09:00:00.000Z',
  });
  // Its caffeine entry comes with it.
  await post('brews', { bagId, brewerId, doseGrams: 18, brewedAt: '2026-12-03T09:00:00.000Z' });
  return coffeeId;
}

/** The ids of the rows in the page and in the device's database, by collection. */
async function rows(page: Page) {
  const found: Record<string, { shown: string[]; saved: string[] }> = {};
  for (const id of COLLECTIONS) {
    const shown = (await shownRows(page, id)).map((row) => String(row.id)).sort();
    const saved = await page.evaluate(async (id) => {
      const { syncedCollections } = await import(/* @vite-ignore */ '/src/lib/syncedCollection.ts');
      const { adapter } = syncedCollections.get(id).collection.config.persistence;
      return ((await adapter.scanRows(id)) as { key: string }[]).map(({ key }) => String(key));
    }, id);
    found[id] = { shown, saved: saved.sort() };
  }
  return found;
}

/** What `rows` finds once the page and the device have what the server gives the account. */
async function rowsOf(request: APIRequestContext, account: TestAccount) {
  const found: Awaited<ReturnType<typeof rows>> = {};
  for (const id of COLLECTIONS) {
    const ids = (await serverRows(request, account, id)).map((row) => String(row.id)).sort();
    found[id] = { shown: ids, saved: ids };
  }
  return found;
}

/** Notes from where on the page asks for each shape. The first answer to `-1` is all of it. */
function askedFrom(page: Page) {
  const asked: Record<string, string[]> = {};
  page.on('request', (request) => {
    const url = new URL(request.url());
    const shape = url.pathname.match(/^\/api\/shapes\/(.+)$/)?.[1];
    if (shape) asked[shape] = [...(asked[shape] ?? []), url.searchParams.get('offset') ?? ''];
  });
  return asked;
}

/** Waits until each shape has had an answer, after which it asks again. */
async function expectAllAsked(asked: Record<string, string[]>) {
  for (const id of COLLECTIONS)
    await expect
      .poll(() => asked[id]?.length ?? 0, { message: id, timeout: APP_LOAD_TIMEOUT })
      .toBeGreaterThan(1);
}

/** Waits until all that the server has is on the device, and leaves the app, as closing it does. */
async function leave(page: Page, account: TestAccount) {
  const all = await rowsOf(page.request, account);
  await expect.poll(() => rows(page), { timeout: SYNC_TIMEOUT }).toEqual(all);
  await page.goto('about:blank');
}

test('a start asks only for what has changed since the last', async ({ page }) => {
  const account = await signUp(page);
  const coffee = await fill(page.request, account, 'Kenya');
  await leave(page, account);
  // The second start goes on from what the first saved, though little of it had changed.
  for (const name of ['Huila', 'Yirgacheffe']) {
    const renamed = await page.request.patch(`/api/coffees/${coffee}`, {
      headers: account.headers,
      data: { name },
    });
    expect(renamed.ok()).toBeTruthy();
    const asked = askedFrom(page);
    await page.goto('/');
    await expectShown(page, 'coffees', { name });
    await expectAllAsked(asked);
    await expectAgreement(page, account, COLLECTIONS);
    await leave(page, account);
    for (const id of COLLECTIONS) expect(asked[id], `${name}: ${id}`).not.toContain('-1');
  }
});

test.describe('the rows of a bar the user no longer belongs to', () => {
  test.skip(({ isMobile }) => isMobile, 'What the device keeps does not depend on the layout.');

  /** A device with the rows of two bars, which only the database can bring about. */
  async function visited(page: Page) {
    const account = await signUp(page);
    await fill(page.request, account, 'Kenya');
    // From before: `serverRows` does not follow rows that move out.
    const own = await rowsOf(page.request, account);
    const other = await createAccount(page.request);
    await fill(page.request, other, 'Boathouse');
    const [bar] = await serverRows(page.request, other, 'bars');
    const member = `('${String(bar?.id)}', '${account.user.id}')`;
    // Postgres can hold back the last commit on a quiet server, so another follows (`db/walNudge.ts`).
    const nudge = "SELECT pg_logical_emit_message(true, 'dial_nudge', '')";
    const change = async (statement: string) => {
      await sql(statement);
      await sql(nudge);
    };
    await change(`INSERT INTO bar_members (bar_id, user_id) VALUES ${member}`);
    await expect
      .poll(async () => (await rows(page)).coffees?.saved.length, { timeout: SYNC_TIMEOUT })
      .toBe(2);
    // All of the bar's but what the other user drank: caffeine is each user's own.
    await leave(page, account);
    return {
      own,
      removeFromBar: () => change(`DELETE FROM bar_members WHERE (bar_id, user_id) = ${member}`),
    };
  }

  test('are gone at the next start, when that happened with the app closed', async ({ page }) => {
    const { own, removeFromBar } = await visited(page);
    await removeFromBar();
    await page.goto('/');
    await expect.poll(() => rows(page), { timeout: SYNC_TIMEOUT }).toEqual(own);

    // And that start left the device with rows to go on from.
    await page.goto('about:blank');
    const asked = askedFrom(page);
    await page.goto('/');
    await expectAllAsked(asked);
    await expect.poll(() => rows(page), { timeout: SYNC_TIMEOUT }).toEqual(own);
    for (const id of COLLECTIONS) expect(asked[id], id).not.toContain('-1');
  });

  test('go from a page that had gone on from saved rows', async ({ page }) => {
    const { own, removeFromBar } = await visited(page);
    const asked = askedFrom(page);
    await page.goto('/');
    await expectAllAsked(asked);
    expect((await rows(page)).coffees?.shown).toHaveLength(2);
    for (const id of COLLECTIONS) expect(asked[id], id).not.toContain('-1');
    await removeFromBar();
    await expect.poll(() => rows(page), { timeout: SYNC_TIMEOUT }).toEqual(own);
  });
});
