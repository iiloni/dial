import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { API_PROTOCOL_HEADER, API_PROTOCOL_VERSION } from '@dial/shared';
import type { PersistedTx } from '@tanstack/db-sqlite-persistence-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  countQueuedWrites,
  createOnlineDetector,
  deleteLocalDatabase,
  openLocalDatabase,
  openOutbox,
} from './localStore';
import { updateSyncStatus } from './syncStatus';

const mocks = vi.hoisted(() => ({ open: vi.fn(), back: () => {} }));
vi.mock('./compatibility', async (original) => ({
  ...(await original<typeof import('./compatibility')>()),
  onServerBack: (listener: () => void) => {
    mocks.back = listener;
    return () => {};
  },
}));
vi.mock('@tanstack/browser-db-sqlite-persistence', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/browser-db-sqlite-persistence')>()),
  openBrowserWASQLiteOPFSDatabase: mocks.open,
}));

afterEach(() => vi.restoreAllMocks());

const goesOn = async () => true;

function shareSqlite() {
  const sqlite = new DatabaseSync(':memory:');
  mocks.open.mockImplementation(async () => ({
    execute: async <T>(sql: string, params: readonly unknown[] = []): Promise<readonly T[]> => {
      // The real one answers from a worker, so tabs take turns by statement.
      await new Promise((resolve) => setTimeout(resolve));
      try {
        return sqlite.prepare(sql).all(...(params as SQLInputValue[])) as T[];
      } catch (error) {
        // The real OPFS worker serializes SQLite errors and creates an Error in this realm.
        throw new Error(String(error));
      }
    },
    close: () => sqlite.close(),
  }));
  let saving: Promise<unknown> = Promise.resolve();
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: {
      request: (name: string, options: unknown, callback = options as () => Promise<unknown>) => {
        // A leader holds its lock for as long as the page lives.
        if (!name.endsWith(':save')) return callback();
        saving = saving.catch(() => {}).then(callback);
        return saving;
      },
    },
  });
  Object.defineProperty(navigator, 'storage', {
    configurable: true,
    value: { getDirectory: async () => ({ keys: async function* () {} }) },
  });
  return sqlite;
}

it('resyncs an upgraded collection without resetting other collections during leadership', async () => {
  const sqlite = shareSqlite();
  const local = await openLocalDatabase('schema-routing-test');
  expect(local).not.toBeNull();
  if (!local) throw new Error('Database failed to open');
  try {
    const resolve = local.persistence.resolvePersistenceForCollection;
    if (!resolve) throw new Error('Missing collection resolver');
    const bars = resolve({
      collectionId: 'bars',
      mode: 'sync-present',
      schemaVersion: 1,
    });
    const oldBags = resolve({
      collectionId: 'bags',
      mode: 'sync-present',
      schemaVersion: 1,
    });
    await oldBags.adapter.applyCommittedTx('bags', {
      txId: 'old-bag',
      term: 1,
      seq: 1,
      rowVersion: 1,
      mutations: [{ type: 'insert', key: 'bag', value: { id: 'bag' } }],
      collectionMetadataMutations: [
        { type: 'set', key: 'electric:resume', value: { handle: 'old-shape', offset: '0_inf' } },
      ],
    });
    const bags = resolve({
      collectionId: 'bags',
      mode: 'sync-present',
      schemaVersion: 2,
    });
    await bars.adapter.applyCommittedTx('bars', {
      txId: 'saved-note',
      term: 1,
      seq: 1,
      rowVersion: 1,
      mutations: [{ type: 'insert', key: 'note', value: { id: 'note', text: 'Keep offline' } }],
    });
    await bags.adapter.getStreamPosition?.('bags');
    expect(await bags.adapter.loadCollectionMetadata?.('bags')).toEqual([]);
    expect(await bags.adapter.scanRows?.('bags')).toEqual([]);

    // Leadership reads the stream position through the coordinator, rather than the
    // collection's direct adapter. The previous wiring used bags' version here.
    bars.coordinator?.subscribe('bars', () => {});
    bags.coordinator?.subscribe('bags', () => {});
    await vi.waitFor(() => {
      expect(bars.coordinator?.isLeader('bars')).toBe(true);
      expect(bags.coordinator?.isLeader('bags')).toBe(true);
    });
    expect(await bars.adapter.scanRows?.('bars')).toEqual([
      expect.objectContaining({ key: 'note', value: { id: 'note', text: 'Keep offline' } }),
    ]);
    expect(
      sqlite
        .prepare(
          'SELECT collection_id, schema_version FROM collection_registry ORDER BY collection_id',
        )
        .all(),
    ).toEqual([
      { collection_id: 'bags', schema_version: 2 },
      { collection_id: 'bars', schema_version: 1 },
    ]);
  } finally {
    await local.destroy(goesOn);
  }
});

describe('saving rows from several tabs', () => {
  const resume = (handle: string, offset: string, requiresTagState = false) => ({
    kind: 'resume' as const,
    handle,
    offset,
    shapeId: 'shape',
    updatedAt: 0,
    requiresTagState,
  });
  type Saved = { id: string; name: string };
  const put = (...rows: Saved[]): PersistedTx['mutations'] =>
    rows.map((value) => ({ type: 'update', key: value.id, value }));

  /** What one tab streams, saved the way the library saves it. */
  async function openTab(schemaVersion = 1) {
    const local = await openLocalDatabase('tabs-test');
    const adapter = local?.persistence.resolvePersistenceForCollection?.({
      collectionId: 'bags',
      mode: 'sync-present',
      schemaVersion,
    }).adapter;
    if (!adapter) throw new Error('Database failed to open');
    const position = await adapter.getStreamPosition?.('bags');
    let seq = position?.latestSeq ?? 0;
    const save = (
      state: ReturnType<typeof resume> | { kind: 'reset'; updatedAt: number },
      mutations: PersistedTx['mutations'] = [],
      truncate = false,
    ) => {
      seq += 1;
      return adapter.applyCommittedTx('bags', {
        txId: `${Math.random()}`,
        term: position?.latestTerm || 1,
        seq,
        rowVersion: seq,
        truncate,
        mutations,
        collectionMetadataMutations: [{ type: 'set', key: 'electric:resume', value: state }],
      });
    };
    return {
      local,
      save,
      snapshot: (state: ReturnType<typeof resume>, ...rows: Saved[]) =>
        save(state, put(...rows), true),
      rows: async () =>
        Object.fromEntries(
          ((await adapter.scanRows?.('bags')) ?? []).map(({ value }) => [value.id, value.name]),
        ),
      state: async () =>
        (await adapter.loadCollectionMetadata?.('bags'))?.find(
          ({ key }) => key === 'electric:resume',
        )?.value,
    };
  }
  const a = { id: 'a', name: 'A' };
  const b = { id: 'b', name: 'B' };
  const c = { id: 'c', name: 'C' };

  it('keeps what both saved when they numbered it alike', async () => {
    shareSqlite();
    const one = await openTab();
    await one.snapshot(resume('h', '0_inf'), a);
    const two = await openTab();
    // The second tab's first answer brings more than the first's. Both are save number 2.
    await Promise.all([
      one.save(resume('h', '5_0'), put(b)),
      two.save(resume('h', '6_0'), put(b, c)),
    ]);
    expect(await one.rows()).toEqual({ a: 'A', b: 'B', c: 'C' });
    expect(await one.state()).toMatchObject({ offset: '6_0' });
  });

  it('does not let a slow tab put older rows or an older offset back', async () => {
    shareSqlite();
    const fast = await openTab();
    await fast.snapshot(resume('h', '0_inf'), a);
    const slow = await openTab();
    await fast.save(resume('h', '5_0'), put({ id: 'a', name: 'A1' }));
    await fast.save(resume('h', '12_0'), put({ id: 'a', name: 'A2' }));
    await slow.save(resume('h', '5_0'), put({ id: 'a', name: 'A1' }));
    expect(await fast.rows()).toEqual({ a: 'A2' });
    expect(await fast.state()).toMatchObject({ offset: '12_0' });
    // Nor a snapshot it asked for earlier.
    await slow.snapshot(resume('h', '5_0'), { id: 'a', name: 'A1' });
    expect(await fast.rows()).toEqual({ a: 'A2' });
    // Once it has caught up it saves again.
    await slow.save(resume('h', '13_2'), put(b));
    await slow.save(resume('h', '13_10'), put(c));
    expect(await fast.rows()).toEqual({ a: 'A2', b: 'B', c: 'C' });
  });

  it('claims no rows past a save that failed, until it has them all again', async () => {
    const sqlite = shareSqlite();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const tab = await openTab();
    await tab.snapshot(resume('h', '0_inf'), a);
    sqlite.exec('PRAGMA query_only = 1');
    await tab.save(resume('h', '5_0'), put(b));
    sqlite.exec('PRAGMA query_only = 0');
    expect(warn).toHaveBeenCalledOnce();
    await tab.save(resume('h', '6_0'), put(c));
    expect(await tab.rows()).toEqual({ a: 'A' });
    expect(await tab.state()).toMatchObject({ offset: '0_inf' });
    // Another tab that has them all carries on, and then so does this one.
    const other = await openTab();
    await other.save(resume('h', '7_0'), put(b, c));
    await tab.save(resume('h', '7_0'));
    await tab.save(resume('h', '8_0'), put({ id: 'a', name: 'A2' }));
    expect(await tab.rows()).toEqual({ a: 'A2', b: 'B', c: 'C' });
  });

  it('keeps a tab that streams an old log from adding to a new one', async () => {
    shareSqlite();
    const old = await openTab();
    await old.snapshot(resume('old', '0_inf'), a);
    const tab = await openTab();
    await tab.save({ kind: 'reset', updatedAt: 0 });
    // Neither while the new rows are on their way nor once they are there.
    await old.save(resume('old', '5_0'), put(b));
    expect(await tab.state()).toMatchObject({ kind: 'reset' });
    await tab.snapshot(resume('new', '0_inf'), c);
    await old.save(resume('old', '9_0'), put(a));
    expect(await tab.rows()).toEqual({ c: 'C' });
    expect(await tab.state()).toMatchObject({ handle: 'new', offset: '0_inf' });
  });

  it('goes on saving in one tab after another closed before it had its snapshot', async () => {
    shareSqlite();
    const tab = await openTab();
    await tab.snapshot(resume('h', '0_inf', true), a);
    // Every page starts such rows over, and this one gets no further.
    const closed = await openTab();
    await closed.save({ kind: 'reset', updatedAt: 0 });
    await tab.save(resume('h', '5_0', true), put(b));
    expect(await tab.rows()).toEqual({ a: 'A', b: 'B' });
    expect(await tab.state()).toMatchObject({ offset: '5_0' });
    // One that does get its snapshot neither puts rows back nor keeps the first from saving.
    const second = await openTab();
    await second.save({ kind: 'reset', updatedAt: 0 });
    await second.snapshot(resume('h', '4_0', true), a);
    await tab.save(resume('h', '6_0', true), put(c));
    await second.save(resume('h', '7_0', true), put({ id: 'a', name: 'A2' }));
    expect(await tab.rows()).toEqual({ a: 'A2', b: 'B', c: 'C' });
  });

  it('starts over where rows could have been resumed and turned out wrong', async () => {
    shareSqlite();
    const tab = await openTab();
    await tab.snapshot(resume('h', '0_inf', false), a);
    await tab.save({ kind: 'reset', updatedAt: 0 });
    expect(await tab.state()).toMatchObject({ kind: 'reset' });
    // Nor is a reset left out that brings rows, which would be lost with it.
    for (const truncate of [false, true]) {
      await tab.snapshot(resume('h', '9_0', true), a);
      await tab.save({ kind: 'reset', updatedAt: 0 }, truncate ? [] : put(b), truncate);
      expect(await tab.state()).toMatchObject({ kind: 'reset' });
      expect(await tab.rows()).toEqual(truncate ? {} : { a: 'A', b: 'B' });
    }
  });

  it('keeps a tab of the previous version out of an upgraded collection', async () => {
    shareSqlite();
    const previous = await openTab(1);
    await previous.snapshot(resume('v1', '0_inf'), a);
    const upgraded = await openTab(2);
    expect(await upgraded.rows()).toEqual({});
    await previous.save(resume('v1', '5_0'), put(b));
    expect(await upgraded.rows()).toEqual({});
    await upgraded.snapshot(resume('v2', '0_inf'), c);
    expect(await upgraded.rows()).toEqual({ c: 'C' });
  });

  it('does not tell other tabs what this one saved', async () => {
    shareSqlite();
    const post = vi.spyOn(BroadcastChannel.prototype, 'postMessage');
    const { local } = await openTab();
    const coordinator = local?.persistence.coordinator;
    coordinator?.publish('bags', {
      v: 1,
      dbName: 'tabs-test',
      collectionId: 'bags',
      senderId: 'tab',
      ts: 0,
      payload: { type: 'tx:committed' },
    });
    expect(post).not.toHaveBeenCalled();
  });
});

describe('a database that stops answering while the server cannot be reached', () => {
  let answering: Promise<void>;
  let answer = () => {};
  const stop = () => {
    answering = new Promise((resolve) => {
      answer = resolve;
    });
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function open() {
    shareSqlite();
    const sqlite = await mocks.open();
    mocks.open.mockResolvedValue({
      ...sqlite,
      execute: (...asked: unknown[]) => answering.then(() => sqlite.execute(...asked)),
    });
    const local = await openLocalDatabase('silent-test');
    const read = (collectionId: string) =>
      local?.persistence
        .resolvePersistenceForCollection?.({
          collectionId,
          mode: 'sync-present',
          schemaVersion: 1,
        })
        .adapter.loadSubset(collectionId, {});
    let isOver = false;
    void local?.whileAnswering(new Promise(() => {})).then(() => {
      isOver = true;
    });
    return { read, isOver: () => isOver };
  }

  it('ends the wait for it after ten seconds, but not the reading', async () => {
    stop();
    const { read, isOver } = await open();
    const rows = read('bags');
    await vi.advanceTimersByTimeAsync(9000);
    expect(isOver()).toBe(false);
    await vi.advanceTimersByTimeAsync(2000);
    expect(isOver()).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    answer();
    await vi.advanceTimersByTimeAsync(100);
    expect(await rows).toEqual([]);
  });

  it('counts from its last answer, however long all of them take', async () => {
    stop();
    const { read, isOver } = await open();
    for (const id of ['a', 'b', 'c', 'd']) {
      const rows = read(id);
      await vi.advanceTimersByTimeAsync(8000);
      answer();
      await vi.advanceTimersByTimeAsync(100);
      expect(await rows).toEqual([]);
      stop();
    }
    expect(isOver()).toBe(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(isOver()).toBe(true);
  });

  it('is waited for while a proxy’s 401 keeps the shapes from the app, though the check works', async () => {
    const { compatibleShapeFetch } = await import('./compatibility');
    const mark = { [API_PROTOCOL_HEADER]: String(API_PROTOCOL_VERSION) };
    let shape = () => new Response(null, { status: 401 });
    vi.stubGlobal('fetch', async (input: string) => {
      if (input.includes('/api/shapes/')) return shape();
      const range = { min: API_PROTOCOL_VERSION, max: API_PROTOCOL_VERSION };
      const answer = input.endsWith('/api/compatibility') ? range : { user: {} };
      return Response.json(answer, { headers: mark });
    });
    const ask = () => compatibleShapeFetch('http://server/api/shapes/bags');
    await expect(ask()).rejects.toBeInstanceOf(TypeError);
    stop();
    const { read } = await open();
    const givenUp = vi.fn();
    Promise.resolve(read('bags')).then(givenUp, givenUp);
    await vi.advanceTimersByTimeAsync(35_000);
    expect(givenUp).not.toHaveBeenCalled();
    shape = () => new Response('[]', { headers: { ...mark, 'electric-handle': '1' } });
    await ask();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(givenUp).toHaveBeenCalledOnce();
    updateSyncStatus({ offline: false });
  });
});

describe('a database that says nothing as a page starts', () => {
  const mark = { [API_PROTOCOL_HEADER]: String(API_PROTOCOL_VERSION) };
  const range = { min: API_PROTOCOL_VERSION, max: API_PROTOCOL_VERSION };
  const rows = () => new Response('[]', { headers: { ...mark, 'electric-handle': '1' } });
  const lost = () => Promise.reject(new TypeError('Failed to fetch'));
  let check: () => Response | Promise<Response>;
  let shape: (name: string) => Response | Promise<Response>;

  beforeEach(() => {
    shareSqlite();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    // The browser's own runs on the real clock.
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const stop = new AbortController();
      setTimeout(() => stop.abort(new DOMException('Timed out', 'TimeoutError')), ms);
      return stop.signal;
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    check = () => Response.json(range, { headers: mark });
    shape = rows;
    const answer = (pathname: string) => {
      if (pathname === '/api/compatibility') return check();
      if (pathname.startsWith('/api/shapes/')) return shape(pathname.split('/').at(-1) ?? '');
      return Response.json({ user: {} }, { headers: mark });
    };
    vi.stubGlobal(
      'fetch',
      (input: string, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
          Promise.resolve(answer(new URL(input, 'https://dial.example').pathname)).then(
            resolve,
            reject,
          );
        }),
    );
  });
  afterEach(() => {
    updateSyncStatus({ incompatibility: null, signedOut: false, offline: false });
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /**
   * Asks the device how far it has `bars` and then `bags`, as a page does before it asks the server
   * for either. It says so of each once told to. `givenUp` is called with those that the page then
   * takes from the server.
   */
  async function start() {
    const sqlite = await mocks.open();
    const answers = new Map<unknown, () => void>();
    mocks.open.mockResolvedValue({
      ...sqlite,
      execute: async (sql: string, params: readonly unknown[] = []) => {
        if (sql.includes('FROM collection_metadata'))
          await new Promise<void>((resolve) => answers.set(params[0], resolve));
        return sqlite.execute(sql, params);
      },
    });
    const givenUp = vi.fn();
    vi.mocked(console.warn).mockImplementation((text: string) => {
      const [, id] = /takes all of (\w+) from the server/.exec(text) ?? [];
      if (id) givenUp(id);
    });
    const local = await openLocalDatabase('silent-test');
    const adapters = ['bars', 'bags'].map(
      (collectionId) =>
        local?.persistence.resolvePersistenceForCollection?.({ collectionId, mode: 'sync-present' })
          .adapter ?? expect.unreachable(),
    );
    let isReady = false;
    void Promise.all([
      adapters[0]?.getStreamPosition?.('bars'),
      adapters[1]?.getStreamPosition?.('bags'),
    ]).then(() => {
      isReady = true;
    });
    while (!isReady) await vi.advanceTimersByTimeAsync(1);
    void adapters[0]?.loadCollectionMetadata?.('bars');
    void adapters[1]?.loadCollectionMetadata?.('bags');
    await vi.advanceTimersByTimeAsync(10);
    return {
      givenUp,
      answer: (id: string) => {
        const give = answers.get(id) ?? expect.unreachable();
        give();
      },
    };
  }

  it('is given up after ten seconds if the server gives its rows', async () => {
    const { givenUp } = await start();
    await vi.advanceTimersByTimeAsync(9900);
    expect(givenUp).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(givenUp.mock.calls).toEqual([['bars'], ['bags']]);
  });

  it('is given up at most ten seconds later if the server gives them slowly', async () => {
    shape = () => new Promise((resolve) => setTimeout(() => resolve(rows()), 9900));
    const { givenUp } = await start();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(givenUp.mock.calls).toEqual([['bars'], ['bags']]);
  });

  type Trouble = { check?: typeof check; shape?: typeof shape; signedOut?: boolean };
  it.each<[string, Trouble]>([
    ['the server cannot be reached', { check: lost }],
    [
      'the server needs a newer app',
      { check: () => Response.json({ min: 90, max: 90 }, { headers: mark }) },
    ],
    ['the session has ended', { signedOut: true }],
    // No shape was asked for yet: that waits for the device too.
    [
      'a proxy refuses the shapes, though the check works',
      { shape: () => new Response(null, { status: 401 }) },
    ],
    [
      'a sign-in page answers for the shapes',
      { shape: () => new Response('<html>Sign in</html>') },
    ],
    ['the shapes cannot be reached', { shape: lost }],
    ...[409, 429, 500, 503].map((status): [string, Trouble] => [
      `the server answers with a ${status}`,
      { shape: () => new Response('[]', { status, headers: mark }) },
    ]),
    ['the server takes too long', { shape: () => new Promise(() => {}) }],
  ])('is waited for while %s, and given up once the server gives the rows', async (_, trouble) => {
    check = trouble.check ?? check;
    shape = trouble.shape ?? shape;
    updateSyncStatus({ signedOut: trouble.signedOut ?? false });
    const { givenUp } = await start();
    await vi.advanceTimersByTimeAsync(45_000);
    expect(givenUp).not.toHaveBeenCalled();
    check = () => Response.json(range, { headers: mark });
    updateSyncStatus({ signedOut: false });
    shape = rows;
    await vi.advanceTimersByTimeAsync(21_000);
    expect(givenUp.mock.calls).toEqual([['bars'], ['bags']]);
  });

  it('is waited for only for the shapes that a proxy refuses', async () => {
    shape = (name) => (name === 'bars' ? new Response(null, { status: 401 }) : rows());
    const { givenUp } = await start();
    await vi.advanceTimersByTimeAsync(45_000);
    expect(givenUp.mock.calls).toEqual([['bags']]);
  });

  it('is not given up if it has answered while the server was asked, unless it is silent again', async () => {
    let answerCheck = () => {};
    check = () =>
      new Promise((resolve) => {
        answerCheck = () => resolve(Response.json(range, { headers: mark }));
      });
    const { givenUp, answer } = await start();
    await vi.advanceTimersByTimeAsync(10_000);
    // It does one thing at a time, so the bags were in line behind the bar.
    answer('bars');
    await vi.advanceTimersByTimeAsync(4000);
    answerCheck();
    await vi.advanceTimersByTimeAsync(5900);
    expect(givenUp).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    answerCheck();
    await vi.advanceTimersByTimeAsync(10);
    expect(givenUp.mock.calls).toEqual([['bags']]);
  });
});

describe('opening browser SQLite', () => {
  const failure = Object.assign(new Error('Directory not found'), { code: 'INTERNAL' });
  const storage = { getDirectory: async () => ({ keys: async function* () {} }) };

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    mocks.open.mockReset().mockResolvedValue({ execute: async () => [] });
    const locks = new Map<string, Promise<unknown>>();
    vi.stubGlobal('navigator', {
      storage,
      locks: {
        request: (name: string, _options: unknown, run: () => Promise<unknown>) => {
          const turn = (locks.get(name) ?? Promise.resolve()).then(run, run);
          locks.set(name, turn);
          return turn;
        },
      },
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('lets only one worker clean up temporary directories, even across accounts', async () => {
    const request = vi.spyOn(navigator.locks, 'request');
    let release = () => {};
    mocks.open.mockReturnValueOnce(
      new Promise((resolve) => {
        release = () => resolve({ execute: async () => [] });
      }),
    );
    const first = openLocalDatabase('one');
    await vi.waitFor(() => expect(mocks.open).toHaveBeenCalledOnce());
    const second = openLocalDatabase('two');
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    expect(mocks.open).toHaveBeenCalledOnce();
    release();
    const tabs = await Promise.all([first, second]);
    expect(mocks.open).toHaveBeenCalledTimes(2);
    expect(tabs.every(Boolean)).toBe(true);
    await Promise.all(tabs.map((tab) => tab?.destroy(goesOn)));
  });

  it('retries a worker initialization race once', async () => {
    mocks.open.mockRejectedValueOnce(failure);
    const tab = await openLocalDatabase('one');
    expect(tab).not.toBeNull();
    expect(mocks.open).toHaveBeenCalledTimes(2);
    expect(console.warn).not.toHaveBeenCalled();
    await tab?.destroy(goesOn);
  });

  it('falls back if the second worker also fails', async () => {
    mocks.open.mockRejectedValue(failure);
    expect(await openLocalDatabase('one')).toBeNull();
    expect(mocks.open).toHaveBeenCalledTimes(2);
    expect(console.warn).toHaveBeenCalledWith(expect.any(String), failure);
  });

  it('opens once without waiting forever for another tab to initialize', async () => {
    const waited = new AbortController();
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(waited.signal);
    vi.spyOn(navigator.locks, 'request').mockImplementation(async () => {
      waited.abort();
      throw waited.signal.reason;
    });
    const tab = await openLocalDatabase('one');
    expect(tab).not.toBeNull();
    expect(mocks.open).toHaveBeenCalledOnce();
    await tab?.destroy(goesOn);
  });

  it.each(['OPFS', 'Web Locks'])('skips the worker without %s', async (missing) => {
    if (missing === 'OPFS') vi.stubGlobal('navigator', { storage: {}, locks: navigator.locks });
    else vi.stubGlobal('navigator', { storage });
    expect(await openLocalDatabase('one')).toBeNull();
    expect(mocks.open).not.toHaveBeenCalled();
  });

  it('does not retry when the worker lacks OPFS sync access', async () => {
    mocks.open.mockRejectedValue(new Error('Browser OPFS sync access is not available'));
    expect(await openLocalDatabase('one')).toBeNull();
    expect(mocks.open).toHaveBeenCalledOnce();
  });

  it('closes an opened database if the coordinator cannot start', async () => {
    const close = vi.fn();
    mocks.open.mockResolvedValue({ execute: async () => [], close });
    vi.stubGlobal('BroadcastChannel', undefined);
    expect(await openLocalDatabase('one')).toBeNull();
    expect(close).toHaveBeenCalledOnce();
    expect(mocks.open).toHaveBeenCalledOnce();
  });
});

it('does not hold up a sign-out when the database never closes', async () => {
  vi.useFakeTimers();
  shareSqlite();
  const inUse = new DOMException('In use', 'NoModificationAllowedError');
  Object.defineProperty(navigator, 'storage', {
    configurable: true,
    value: {
      getDirectory: async () => ({
        async *keys() {
          yield 'dial-stuck-test.sqlite';
        },
        removeEntry: async () => {
          throw inUse;
        },
      }),
    },
  });
  mocks.open.mockResolvedValue({ execute: async () => [], close: () => new Promise(() => {}) });
  try {
    const local = await openLocalDatabase('stuck-test');
    const gone = vi.fn();
    const failed = vi.fn();
    void local?.destroy(goesOn).then(gone, failed);
    await vi.advanceTimersByTimeAsync(4000);
    expect(failed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    // The next page to load deletes it then.
    expect(failed).toHaveBeenCalledExactlyOnceWith(inUse);
    expect(gone).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it.each([
  ['closes', undefined],
  // As SQLite says when a statement still runs. The package has ended its worker all the same.
  ['fails to close', new Error('unable to close')],
])(
  'lets other tabs read a collection once it %s, though its own read never ends',
  async (_, error) => {
    let end = () => {};
    let isClosed = false;
    shareSqlite();
    const database = await mocks.open();
    mocks.open.mockResolvedValueOnce({
      ...database,
      // The worker is ended as the database closes, and answers nothing that it was asked before.
      execute: async (sql: string, params: readonly unknown[]) => {
        if (isClosed) throw new Error('The connection is closed');
        return sql.includes('FROM collection_metadata')
          ? new Promise(() => {})
          : database.execute(sql, params);
      },
      close: () =>
        new Promise<void>((resolve, reject) => {
          end = () => {
            isClosed = true;
            if (error) reject(error);
            else resolve();
          };
        }),
    });
    const openBags = async () => {
      const local = await openLocalDatabase('cut-off-test');
      const adapter = local?.persistence.resolvePersistenceForCollection?.({
        collectionId: 'bags',
        mode: 'sync-present',
      }).adapter;
      if (!local || !adapter) throw new Error('Database failed to open');
      // Makes the tables.
      await adapter.getStreamPosition?.('bags');
      return { local, adapter };
    };
    const stuck = await openBags();
    const cutOff = vi.fn();
    void stuck.adapter.loadCollectionMetadata?.('bags').then(cutOff, cutOff);
    // This one has yet to get its turn when the database closes.
    void stuck.adapter.loadCollectionMetadata?.('bags').then(cutOff, cutOff);
    const other = await openBags();
    const read = vi.fn();
    void other.adapter.loadCollectionMetadata?.('bags').then(read);
    const gone = stuck.local.destroy(goesOn).catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, 100));
    // Until then it could still save.
    expect(read).not.toHaveBeenCalled();
    end();
    await gone;
    await vi.waitFor(() => expect(read).toHaveBeenCalledWith([]));
    // Told that the device has nothing, the page that closed it would ask the server for everything.
    expect(cutOff).not.toHaveBeenCalled();
  },
);

describe('deleting a database whose files are partly in use', () => {
  const inUse = new DOMException('In use', 'NoModificationAllowedError');

  function storeFiles(names: string[], held: string) {
    const files = new Set(names);
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: {
        getDirectory: async () => ({
          async *keys() {
            yield* [...files];
          },
          removeEntry: async (name: string) => {
            if (name === held) throw inUse;
            files.delete(name);
          },
        }),
      },
    });
    return files;
  }

  it('deletes the others, says that one is left, and leaves another account alone', async () => {
    const files = storeFiles(
      ['dial-ada.sqlite-journal', 'dial-ada.sqlite-wal', 'dial-ada.sqlite', 'dial-ada2.sqlite'],
      'dial-ada.sqlite-journal',
    );
    await expect(deleteLocalDatabase('ada', goesOn)).rejects.toBe(inUse);
    expect([...files]).toEqual(['dial-ada.sqlite-journal', 'dial-ada2.sqlite']);
  });

  it('keeps the journal of a database that stays, which may need it', async () => {
    const names = ['dial-ada.sqlite-journal', 'dial-ada.sqlite'];
    const files = storeFiles(names, 'dial-ada.sqlite');
    await expect(deleteLocalDatabase('ada', goesOn)).rejects.toBe(inUse);
    expect([...files]).toEqual(names);
  });

  it('leaves the rest once the account has signed in again', async () => {
    const files = storeFiles(['dial-ada.sqlite', 'dial-ada.sqlite-journal'], '');
    await deleteLocalDatabase('ada', async () => files.size === 2);
    expect([...files]).toEqual(['dial-ada.sqlite-journal']);
  });
});

describe('starting several tabs at once', () => {
  function useLocks(
    request: (
      name: string,
      options: { signal: AbortSignal },
      hold: () => Promise<void>,
    ) => Promise<void>,
  ) {
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
  }

  /** Notes the tab of each statement. Tabs are named in the order they open the database. */
  function watchStatements() {
    const open = mocks.open.getMockImplementation();
    const asked: string[] = [];
    let tabs = 0;
    mocks.open.mockImplementation(async () => {
      const tab = String.fromCharCode('a'.charCodeAt(0) + tabs++);
      const database = await open?.();
      return {
        ...database,
        execute: (...statement: unknown[]) => {
          asked.push(tab);
          return database.execute(...statement);
        },
      };
    });
    return asked;
  }

  const openTab = () => openLocalDatabase('starting-test');

  /** Has a tab start three collections. */
  const start = (local: Awaited<ReturnType<typeof openTab>>) =>
    Promise.all(
      ['bars', 'bags', 'brewLogs'].map((collectionId) =>
        local?.persistence
          .resolvePersistenceForCollection?.({ collectionId, mode: 'sync-present' })
          .adapter.getStreamPosition?.(collectionId),
      ),
    );

  it('lets one ask all it needs before the next', async () => {
    shareSqlite();
    let turns = Promise.resolve();
    useLocks((_name, _options, hold) => {
      turns = turns.then(hold);
      return turns;
    });
    const asked = watchStatements();
    const tabs = [await openTab(), await openTab(), await openTab()];
    const started = await Promise.all(tabs.map(start));
    expect(started.flat().map((position) => position?.latestSeq)).toEqual(Array(9).fill(0));
    expect(asked.join('')).toMatch(/^a{20,}b{20,}c{20,}$/);
    // The last one ends its turn too, so a tab opened later does not wait for it.
    await turns;
  });

  it('does not wait for a tab that is stuck', async () => {
    shareSqlite();
    const asked = watchStatements();
    const tab = await openTab();
    const waited = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(waited.signal);
    useLocks(
      (_name, { signal }) =>
        new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
        }),
    );
    const starting = start(tab);
    await vi.waitFor(() => expect(timeout).toHaveBeenCalledOnce());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(asked).toEqual([]);
    waited.abort();
    expect(await starting).toHaveLength(3);
  });

  it.each(['has its turn', 'still waits for its turn'])(
    'does not wait for one that closed its database while it %s',
    async (when) => {
      shareSqlite();
      let turns = Promise.resolve();
      let beginTurns = () => {};
      if (when !== 'has its turn')
        turns = new Promise((resolve) => {
          beginTurns = resolve;
        });
      useLocks((name, _options, hold) => {
        if (!name.endsWith(':start')) return hold();
        turns = turns.then(hold);
        return turns;
      });
      const database = await mocks.open();
      const execute = vi.fn(() => new Promise(() => {}));
      mocks.open.mockResolvedValueOnce({ ...database, execute, close: async () => {} });
      const stuck = await openTab();
      void start(stuck);
      if (when === 'has its turn') await vi.waitFor(() => expect(execute).toHaveBeenCalled());
      await stuck?.destroy(goesOn);
      beginTurns();
      const other = await openTab();
      expect(await start(other)).toHaveLength(3);
      await turns;
    },
  );
});

it('rejects an outbox count when its transactions store cannot be read', async () => {
  const close = vi.fn();
  const failure = new Error('Store unavailable');
  const request = {
    onsuccess: () => {},
    result: {
      close,
      transaction: () => {
        throw failure;
      },
    },
  };
  vi.stubGlobal('indexedDB', { open: () => request });
  try {
    const count = countQueuedWrites('unreadable');
    // It asks first which of them are done.
    await new Promise((resolve) => setTimeout(resolve));
    request.onsuccess();
    await expect(count).rejects.toBe(failure);
    expect(close).toHaveBeenCalledOnce();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('keeps writes in memory where there is no IndexedDB', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('indexedDB', undefined);
  try {
    const outbox = await openOutbox('private-window');
    expect(outbox.durable).toBe(false);
    await outbox.storage.set('tx:1', 'write');
    expect(await outbox.storage.keys()).toEqual(['tx:1']);
    expect(await outbox.storage.get('tx:1')).toBe('write');
    await outbox.destroy(goesOn);
    expect(await outbox.storage.keys()).toEqual([]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it('tells a connection from a server that is back', () => {
  const detector = createOnlineDetector();
  const connection = vi.fn();
  const stop = detector.onConnection(connection);
  mocks.back();
  detector.wakeOutbox();
  expect(connection).not.toHaveBeenCalled();
  window.dispatchEvent(new Event('online'));
  expect(connection).toHaveBeenCalledOnce();
  stop();
  detector.dispose();
});

it('goes on after a listener that fails, and is quiet once disposed', () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const detector = createOnlineDetector();
  detector.subscribe(() => {
    throw new Error('Not now');
  });
  const changed = vi.fn();
  detector.subscribe(changed);
  // `compatibleShapeFetch` tells it in the middle of an answer, which must not be lost.
  expect(() => mocks.back()).not.toThrow();
  expect(changed).toHaveBeenCalledOnce();
  detector.dispose();
  mocks.back();
  expect(changed).toHaveBeenCalledOnce();
});

it.each([
  ['the session is back', () => updateSyncStatus({ signedOut: false })],
  ['the server is', () => mocks.back()],
])('has the outbox try again at once when %s', (_, comeBack) => {
  updateSyncStatus({ signedOut: true });
  const detector = createOnlineDetector();
  const changed = vi.fn();
  detector.subscribe(changed);
  updateSyncStatus({ offline: true });
  expect(changed).not.toHaveBeenCalled();
  comeBack();
  expect(changed).toHaveBeenCalledOnce();
  detector.dispose();
  updateSyncStatus({ signedOut: false, offline: false });
});

it('holds the outbox back while the server and the app disagree on a protocol', () => {
  const detector = createOnlineDetector();
  const changed = vi.fn();
  detector.subscribe(changed);
  expect(detector.isOnline()).toBe(true);
  updateSyncStatus({ incompatibility: 'client-too-old' });
  expect(detector.isOnline()).toBe(false);
  // The connection itself is fine, which is what the indicator shows.
  expect(detector.isConnected()).toBe(true);
  updateSyncStatus({ incompatibility: null });
  expect(detector.isOnline()).toBe(true);
  expect(changed).toHaveBeenCalledTimes(2);
  detector.dispose();
});
