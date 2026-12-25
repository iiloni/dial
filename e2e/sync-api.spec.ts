import { type APIRequestContext, expect, test } from './fixtures';
import {
  type CollectionId,
  createAccount,
  readShape,
  serverRows,
  type TestAccount,
} from './helpers';

// What the server and the real Electric say together. `apps/server` covers the rest of the proxy.

/** Ids are a bar's own, so every account can have the same ones. */
const ID = '019bd4c0-0000-7000-8000-000000000001';
const FROZEN = '2026-11-01T08:00:00.000Z';

type Create = [path: string, data: object];
/** What makes a row of each kind, after the rows it needs. */
const GRINDER: Create = [
  'grinders',
  { id: ID, name: 'Niche', scaleMin: 0, scaleMax: 40, scaleStep: 1 },
];
const COFFEE: Create = ['coffees', { id: ID, name: 'Kenya' }];
const BAG: Create = ['bags', { id: ID, coffeeId: ID, initialWeightGrams: 250, currency: 'EUR' }];
const PORTION: Create = [
  'freeze-intervals',
  { id: ID, bagId: ID, frozenAt: FROZEN, weightGrams: 100 },
];
const BREWER: Create = ['brewers', { id: ID, name: 'V60', archetype: 'pour_over' }];
const BREW: Create = [
  'brews',
  { id: ID, bagId: ID, brewerId: ID, doseGrams: 18, brewedAt: '2026-11-25T07:30:00.000Z' },
];

/** Every route that edits a synced row, with an edit of it. A new one belongs here. */
const EDITS: {
  path: string;
  shape: CollectionId;
  data: Record<string, unknown>;
  /** Creates, for what the server does not make by itself. */
  after?: Create[];
}[] = [
  { path: 'bar', shape: 'bars', data: { timeZone: 'Asia/Seoul' } },
  { path: 'user-settings', shape: 'userSettings', data: { caffeineDailyLimitMg: 300 } },
  { path: `grinders/${ID}`, shape: 'grinders', data: { isDefault: true }, after: [GRINDER] },
  {
    path: `burr-zero-events/${ID}`,
    shape: 'burrZeroEvents',
    data: { note: 'Kony' },
    after: [
      GRINDER,
      ['burr-zero-events', { id: ID, grinderId: ID, eventType: 'swap_burrs', occurredAt: FROZEN }],
    ],
  },
  {
    path: `brewers/${ID}`,
    shape: 'brewers',
    data: { defaultWaterTempC: 93.5 },
    after: [BREWER],
  },
  {
    path: `coffees/${ID}`,
    shape: 'coffees',
    data: { origins: ['Peru', 'Kenya'], tastingNotes: ['Plum "jam"'] },
    after: [COFFEE],
  },
  {
    path: `bags/${ID}`,
    shape: 'bags',
    data: { remainingWeightGrams: 99.5, roastDate: '2026-10-20' },
    after: [COFFEE, BAG],
  },
  {
    path: `freeze-intervals/${ID}`,
    shape: 'freezeIntervals',
    data: { frozenAt: FROZEN, thawedAt: '2026-11-20T08:00:00.000Z' },
    after: [COFFEE, BAG, PORTION],
  },
  {
    path: `brews/${ID}`,
    shape: 'brewLogs',
    data: { doseGrams: 20.5, extractionParams: [{ name: 'Bloom', value: '45 "s"' }] },
    after: [COFFEE, BAG, BREWER, BREW],
  },
  {
    path: `caffeine-entries/${ID}`,
    shape: 'caffeineEntries',
    data: { label: 'Tea', caffeineMg: 47, servings: 1.5 },
    after: [
      [
        'caffeine-entries',
        { id: ID, source: 'custom', label: 'Cola', caffeineMg: 34, consumedAt: FROZEN },
      ],
    ],
  },
];

async function create(request: APIRequestContext, account: TestAccount, rows: Create[]) {
  for (const [path, data] of rows) {
    const response = await request.post(`/api/${path}`, { headers: account.headers, data });
    expect(response.status(), path).toBe(201);
  }
}

/**
 * Longer than Electric takes to stream a commit. Postgres can miss the wake-up for one, and then
 * it arrives with the next commit, or by itself after up to 20 s (docs/sync.md, "Known limits").
 * That is said rather than failed.
 */
const SOON_MS = 5_000;
const STREAM_TIMEOUT = 30_000;

for (const { path, shape, data, after = [] } of EDITS)
  test(`PATCH /api/${path.replace(ID, ':id')} streams its txid, and so does the same edit again @api`, async ({
    request,
  }) => {
    const account = await createAccount(request);
    await create(request, account, after);
    const edit = async () => {
      const response = await request.patch(`/api/${path}`, { headers: account.headers, data });
      expect(response.ok()).toBeTruthy();
      const { txid } = await response.json();
      expect(txid).toEqual(expect.any(Number));
      return txid as number;
    };
    // The first makes the row where there is none, and a device waits for each of them.
    let { place } = await readShape(request, shape, account);
    const seen = new Set<number>();
    for (let sent = 0; sent < 3; sent++) {
      const txid = await edit();
      expect(seen).not.toContain(txid);
      const started = Date.now();
      await expect
        .poll(
          async () => {
            const read = await readShape(request, shape, account, place);
            place = read.place;
            for (const { headers } of read.messages)
              for (const streamed of headers.txids ?? []) seen.add(streamed);
            return seen.has(txid);
          },
          { message: `txid ${txid} streams`, timeout: STREAM_TIMEOUT, intervals: [50, 100, 250] },
        )
        .toBe(true);
      const took = Date.now() - started;
      if (took > SOON_MS) console.warn(`PATCH /api/${path} streamed only after ${took} ms`);
    }
    expect(await serverRows(request, account, shape)).toEqual([expect.objectContaining(data)]);
  });

test('an account streams only its own rows @api', async ({ request }) => {
  const ada = await createAccount(request, 'America/St_Johns');
  const bob = await createAccount(request, 'Pacific/Chatham');
  const limit = async ({ headers }: TestAccount, caffeineDailyLimitMg: number) =>
    expect(
      (
        await request.patch('/api/user-settings', { headers, data: { caffeineDailyLimitMg } })
      ).status(),
    ).toBe(200);
  await limit(ada, 1111);
  await limit(bob, 222);
  const adasBar = String((await serverRows(request, ada, 'bars'))[0]?.id);
  for (const shape of ['bars', 'userSettings'] as const) {
    const { place } = await readShape(request, shape, ada);
    expect(await serverRows(request, ada, shape)).toHaveLength(1);
    expect(await serverRows(request, bob, shape)).toHaveLength(1);
    for (const way of [
      '',
      'table=user',
      'where=true',
      `where=id='${adasBar}'`,
      `params[1]=${ada.user.id}`,
      `params=${JSON.stringify({ 1: ada.user.id })}`,
      'subset__where=true',
      'log=changes_only',
      'replica=full',
      `barId=${adasBar}&bar_id=${adasBar}&userId=${ada.user.id}&user_id=${ada.user.id}`,
    ]) {
      const response = await request.get(`/api/shapes/${shape}?offset=-1&${encodeURI(way)}`, {
        headers: { ...bob.headers, 'X-Bar-Id': adasBar, 'X-User-Id': ada.user.id },
      });
      expect(response.ok(), way).toBeTruthy();
      expect(response.headers()['cache-control'], way).toBe('no-store');
      const body = await response.text();
      for (const secret of [adasBar, ada.user.id, 'America/St_Johns', '1111'])
        expect(body, `${shape}?${way}`).not.toContain(secret);
    }
    // Another account's place in its log is not one in this account's.
    const { offset, handle } = place;
    const read = await request.get(
      `/api/shapes/${shape}?${new URLSearchParams({ offset, handle })}`,
      {
        headers: bob.headers,
      },
    );
    expect(read.status()).toBe(409);
    expect(await read.text()).not.toContain(ada.user.id);
  }
});

type Write = [method: string, path: string, data?: object];

/** Sends each write, and expects its `txid` in every one of the shapes before the next. */
async function expectOneTxid(
  request: APIRequestContext,
  account: TestAccount,
  shapes: readonly CollectionId[],
  writes: Write[],
) {
  const places = new Map<CollectionId, { offset: string; handle: string }>();
  for (const shape of shapes) places.set(shape, (await readShape(request, shape, account)).place);
  for (const [method, path, data] of writes) {
    const { headers } = account;
    const response = await request.fetch(`/api/${path}`, { method, headers, data });
    const { txid } = await response.json();
    expect(txid, `${method} ${path}`).toEqual(expect.any(Number));
    for (const shape of shapes) {
      const seen = new Set<number>();
      await expect
        .poll(
          async () => {
            const read = await readShape(request, shape, account, places.get(shape));
            places.set(shape, read.place);
            for (const { headers } of read.messages)
              for (const streamed of headers.txids ?? []) seen.add(streamed);
            return seen.has(txid);
          },
          { message: `${method} ${path} in ${shape}`, timeout: STREAM_TIMEOUT },
        )
        .toBe(true);
    }
  }
}

test('a freeze and all that follows it stream the portion and the bag with one txid @api', async ({
  request,
}) => {
  const account = await createAccount(request);
  await create(request, account, [COFFEE, BAG]);
  const part = ID.replace(/1$/, '2');
  const thaw = { frozenAt: FROZEN, thawedAt: '2026-11-20T08:00:00.000Z' };
  await expectOneTxid(
    request,
    account,
    ['bags', 'freezeIntervals'],
    [
      ['POST', ...PORTION],
      [
        'POST',
        'freeze-intervals',
        { ...thaw, frozenAt: undefined, id: part, splitFrom: ID, weightGrams: 30 },
      ],
      ['PATCH', `freeze-intervals/${ID}`, thaw],
      // Again, which moves nothing.
      ['PATCH', `freeze-intervals/${ID}`, thaw],
      ['PATCH', `freeze-intervals/${ID}`, { ...thaw, thawedAt: null }],
      ['DELETE', `freeze-intervals/${ID}`],
      // Its last portion goes with the bag.
      ['DELETE', `bags/${ID}`],
    ],
  );
  expect(await serverRows(request, account, 'bags')).toEqual([]);
  expect(await serverRows(request, account, 'freezeIntervals')).toEqual([]);
});

test('a brew and all that follows it stream every row it changes with one txid @api', async ({
  request,
}) => {
  const account = await createAccount(request);
  await create(request, account, [COFFEE, BAG, PORTION, BREWER]);
  const [path, brew] = BREW;
  const shapes = ['brewLogs', 'caffeineEntries', 'bags', 'freezeIntervals'] as const;
  await expectOneTxid(request, account, shapes, [
    ['POST', path, { ...brew, groundFrozen: true, freezeIntervalId: ID }],
    // These move nothing, and a device waits for them all the same.
    ['PATCH', `brews/${ID}`, { rating: 4 }],
    ['PATCH', `brews/${ID}`, { rating: 4 }],
    ['PATCH', `brews/${ID}`, { doseGrams: 20 }],
    ['PATCH', `brews/${ID}`, { deleted: true }],
    ['PATCH', `brews/${ID}`, { deleted: true }],
    // It goes for good with its bag, and so does its caffeine.
    ['DELETE', `bags/${ID}`],
  ]);
  for (const shape of shapes) expect(await serverRows(request, account, shape)).toEqual([]);
});
