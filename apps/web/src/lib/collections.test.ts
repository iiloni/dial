import { API_PROTOCOL_VERSION, DEFAULT_USER_SETTINGS, type TxidResponse } from '@dial/shared';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { RELOAD_MS } from './outboxLeader';

/**
 * Waits as the page that calls this does, and for good once another has loaded: a closed page does
 * nothing more. Nothing really closes one here, and its retries would reach into later tests.
 */
const untilClosed = vi.hoisted(() => () => {
  const { page } = mocks;
  return async (work?: Promise<void>) => {
    await work;
    if (page !== mocks.page) await new Promise(() => {});
  };
});
const mocks = vi.hoisted(() => ({
  user: { id: 'user-1', name: 'Ada', email: 'ada@example.com' } as { id: string } | null,
  durable: true,
  /** Counts the page loads. */
  page: 0,
  // Outlives a page load, as IndexedDB does.
  stored: new Map<string, string>(),
  taken: new Map<string, string>(),
  /** The device's saved rows by collection, or null where it has no database. */
  rows: null as Record<string, { id: string }[]> | null,
  /** How far along the log they are, or null before the first sync. */
  at: '10_0' as string | null,
  asked: vi.fn(),
  storing: Promise.resolve(),
  reading: Promise.resolve(),
  /** The reading of what the server has taken. */
  readingTaken: Promise.resolve(),
  /** The keeping of what the server has just taken. */
  keeping: Promise.resolve(),
  /** The removal of what is done or discarded. */
  removing: Promise.resolve(),
  /** The device giving a collection its rows. */
  opening: async (_collection: string) => {},
  /** Settles once the device has answered nothing for too long. */
  silence: new Promise<void>(() => {}),
  read: vi.fn(),
  /** Whether another tab keeps the outbox, and how it hands it over. */
  follows: false,
  handOver: () => {},
  /** The open page's own: the mocked module outlives a page load, and so would what it imports. */
  createOnlineDetector: null as typeof import('./localStore').createOnlineDetector | null,
  /** Ends what the open page hears of its connection. */
  leave: () => {},
  /** Has the open page hear that another tab deleted the outbox, as it signed the account out. */
  onDeleted: () => {},
  /** Has the open page delete what it has of the account, as it signs that out. */
  clear: async (_goesOn: () => Promise<boolean>) => {},
  /** Whether the open page says that it may still save changes. */
  saving: false,
  /** The locks by which the open page tells of the finished writes that are still stored. */
  finished: new Set<string>(),
  toast: vi.fn(),
  send: vi.fn(),
  /** What the open page's jars are to the engine besides. */
  jarRules: {} as Partial<import('./syncedCollection').WriteRules>,
  /** Answers the stream of a collection that is waiting for one. */
  streams: new Map<string, { live: boolean; answer: (answer: Response) => void }>(),
}));

vi.mock('sonner', () => ({ toast: { error: mocks.toast } }));
vi.mock('./serverUrl', () => ({ getServerUrl: () => 'https://dial.example' }));
vi.mock('./auth', () => ({
  getAuthToken: () => 'token',
  getSignedInUser: () => mocks.user,
  resolveSignedInUser: async () => mocks.user,
  removedKey: (userId: string) => `dial-account-removed:${userId}`,
  isSigningOut: () => localStorage.getItem('dial-account-removed:user-1') === 'true',
}));
vi.mock('./shapeFetch', () => ({
  shapeFetch: (input: RequestInfo | URL) =>
    new Promise<Response>((resolve) => {
      const { pathname, searchParams } = new URL(String(input));
      const live = searchParams.has('live');
      mocks.streams.set(pathname.split('/').at(-1) ?? '', { live, answer: resolve });
    }),
}));
vi.mock('./localData', () => ({
  registerLocalData: (_: string, clear: typeof mocks.clear) => {
    mocks.clear = clear;
  },
}));
vi.mock('./localStore', async (importOriginal) => {
  const original = await importOriginal<typeof import('./localStore')>();
  return {
    ...original,
    createOnlineDetector: (...given: Parameters<typeof original.createOnlineDetector>) => {
      const detector = (mocks.createOnlineDetector ?? original.createOnlineDetector)(...given);
      mocks.leave = detector.dispose;
      return detector;
    },
    openLocalDatabase: async () => {
      const { rows } = mocks;
      if (!rows) return null;
      const position = mocks.at === null ? null : { handle: 'log', offset: mocks.at };
      return {
        persistence: {
          adapter: {
            loadSubset: async (collection: string) => {
              await mocks.opening(collection);
              return (rows[collection] ?? []).map((value) => ({ key: value.id, value }));
            },
            // All that Electric's collection wants to know to go on from the saved rows.
            loadCollectionMetadata: async (collection: string) =>
              position
                ? [
                    {
                      key: 'electric:resume',
                      value: {
                        kind: 'resume',
                        ...position,
                        shapeId: JSON.stringify({
                          params: null,
                          url: `https://dial.example/api/shapes/${collection}`,
                        }),
                        updatedAt: 0,
                        requiresTagState: false,
                      },
                    },
                  ]
                : [],
            applyCommittedTx: async () => {},
            ensureIndex: async () => {},
          },
        },
        rows: { savedPosition: async () => position, isBehind: () => false },
        whileAnswering: (work: Promise<void>) => Promise.race([work, mocks.silence]),
        destroy: async () => {},
      };
    },
    openOutbox: async () => {
      const whileOpen = untilClosed();
      return {
        durable: mocks.durable,
        taken: {
          take: async (id: string, value: string, queued?: ReadonlyMap<string, string>) => {
            await whileOpen(mocks.keeping);
            mocks.taken.set(id, value);
            for (const [other, write] of queued ?? []) mocks.stored.set(`tx:${other}`, write);
            mocks.stored.delete(`tx:${id}`);
          },
          all: async () => {
            await whileOpen(mocks.readingTaken);
            return [...mocks.taken].map(([id, value]) => ({ id, value }));
          },
          revise: async (id: string, revise: (value: string) => string | null) => {
            await whileOpen();
            const value = mocks.taken.get(id);
            const next = value === undefined ? null : revise(value);
            if (next === null) mocks.taken.delete(id);
            else mocks.taken.set(id, next);
          },
          forget: async (id: string, value?: string) => {
            await whileOpen();
            if (value === undefined || mocks.taken.get(id) === value) mocks.taken.delete(id);
          },
        },
        storage: {
          get: async (key: string) => mocks.stored.get(key) ?? null,
          set: async (key: string, value: string) => {
            mocks.asked(key);
            await whileOpen(mocks.storing);
            mocks.stored.set(key, value);
          },
          delete: async (key: string) => {
            await whileOpen(mocks.removing);
            mocks.stored.delete(key);
          },
          keys: async () => {
            mocks.read();
            await mocks.reading;
            return [...mocks.stored.keys()];
          },
          clear: async () => mocks.stored.clear(),
        },
        onDeleted: (listener: () => void) => {
          mocks.onDeleted = listener;
        },
        destroy: async () => {},
      };
    },
  };
});
vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  api: {
    updateBar: (body: object) => mocks.send('update bar', body),
    updateUserSettings: (body: object) => mocks.send('update settings', body),
  },
}));

const SIGN_OUT_MARK = 'dial-account-removed:user-1';
const FINISHED_LOCK = 'dial-outbox-user-1:finished:';
/**
 * The lock of the tab that keeps the outbox: granted at once, unless another tab has it. And the one
 * by which a page says that it may save changes.
 */
Object.defineProperty(navigator, 'locks', {
  configurable: true,
  value: {
    request: async (
      name: string,
      options: LockOptions | (() => Promise<void>),
      callback: (lock: object | null) => unknown,
    ) => {
      if (typeof options === 'function') {
        const { finished } = mocks;
        finished.add(name);
        return options().finally(() => finished.delete(name));
      }
      if (name === `${SIGN_OUT_MARK}:saving`) {
        const held = callback({});
        mocks.saving = true;
        return Promise.resolve(held).finally(() => {
          mocks.saving = false;
        });
      }
      if (!mocks.follows) return callback({});
      if (options.ifAvailable) return callback(null);
      await new Promise<void>((resolve) => {
        mocks.handOver = () => {
          mocks.follows = false;
          resolve();
        };
      });
      return callback({});
    },
    query: async () => ({
      held: [...mocks.finished, ...(mocks.follows ? ['dial-outbox-user-1'] : [])].map((name) => ({
        name,
      })),
    }),
  },
});

let collections: typeof import('./collections');
let made: Awaited<ReturnType<typeof makeCollections>>;
let status: typeof import('./syncStatus');
let errors: typeof import('./api');
let compatibility: typeof import('./compatibility');
let marks: typeof import('./signOutMark');

/** Collections with every kind of write, which the real ones do not all have yet. */
async function makeCollections() {
  const { syncedCollection } = await import('./syncedCollection');
  const { changedFields } = await import('./writeRequests');
  const whileOpen = untilClosed();
  const send = async (what: string, body?: object) => {
    await whileOpen();
    return mocks.send(...(body ? [what, body] : [what]));
  };
  const row = z.object({ id: z.string(), createdAt: z.string(), updatedAt: z.string() });
  const shelf = z.object({
    name: z.string().min(1),
    label: z.string().nullable(),
    position: z.string(),
  });
  const jar = z.object({
    name: z.string(),
    grams: z.number(),
    unit: z.enum(['g', 'oz']),
    size: z.number(),
    /** The shelf it stands on, and one it only mentions. */
    on: z.string().optional(),
    near: z.string().nullable().optional(),
  });
  const make = <T extends z.ZodRawShape>(
    id: string,
    fields: z.ZodObject<T>,
    rules: Partial<import('./syncedCollection').WriteRules> = {},
  ) =>
    syncedCollection({
      id,
      version: 1,
      schema: row.extend(fields.shape),
      key: (each) => (each as { id: string }).id,
      title: (each) => `the ${(each as unknown as { name: string }).name}`,
      ...rules,
      requests: {
        insert: (each) => {
          const { name } = z.object({ name: z.string().min(1) }).parse(each);
          return send(`create ${name}`, fields.parse(each));
        },
        update: (key, changes) => {
          const body = changedFields(fields.partial(), changes);
          return body && send(`update ${key}`, body);
        },
        delete: (key) => send(`delete ${key}`),
      },
    });
  return {
    shelves: make('shelves', shelf),
    jars: make('jars', jar, { together: [['unit', 'size']], ...mocks.jarRules }),
  };
}

/** What the open page hears other tabs with, and what may ask before it closes. */
const pageListeners: [type: string, listener: EventListenerOrEventListenerObject][] = [];
const listen = window.addEventListener.bind(window);
window.addEventListener = (
  type: string,
  listener: EventListenerOrEventListenerObject,
  options?: boolean | AddEventListenerOptions,
) => {
  if (type === 'storage' || type === 'beforeunload') pageListeners.push([type, listener]);
  listen(type, listener, options);
};

/** Loads the page: what the outbox stored is all that is left of the last one. */
async function load() {
  // The last page's retries end with it.
  vi.clearAllTimers();
  mocks.leave();
  for (const [type, listener] of pageListeners.splice(0))
    window.removeEventListener(type, listener);
  mocks.page += 1;
  mocks.streams.clear();
  // The browser lets go of its locks.
  mocks.finished = new Set();
  vi.resetModules();
  status = await import('./syncStatus');
  errors = await import('./api');
  compatibility = await import('./compatibility');
  marks = await import('./signOutMark');
  const store = await vi.importActual<typeof import('./localStore')>('./localStore');
  mocks.createOnlineDetector = store.createOnlineDetector;
  made = await makeCollections();
  collections = await import('./collections');
}

const done: TxidResponse = { txid: null };
const sampleShelf = (id: string, name: string) => ({
  id: `019bd4c0-0000-7000-8000-00000000000${id}`,
  name,
  label: null as string | null,
  position: `a${id}`,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});
const create = (id: string, name: string) =>
  collections.write(() => made.shelves.insert(sampleShelf(id, name)));
/** Writes settle only once stored, and their failures are the outbox's to handle. */
const ignore = (transaction: { isPersisted: { promise: Promise<unknown> } }) =>
  transaction.isPersisted.promise.catch(() => {});
const sent = () => mocks.send.mock.calls.map(([what]) => what);
const names = () => [...made.shelves.values()].map(({ name }) => name);
/** Another tab marks the account, or takes its mark off. */
function mark(value: string | null) {
  if (value === null) localStorage.removeItem(SIGN_OUT_MARK);
  else localStorage.setItem(SIGN_OUT_MARK, value);
  window.dispatchEvent(
    new StorageEvent('storage', {
      key: SIGN_OUT_MARK,
      newValue: value,
      storageArea: localStorage,
    }),
  );
}
const signOut = () => mark('true');
/** Another tab counts the changes again before it signs the account out. */
const countAgain = () => mark('counting 1');
/** The sign-out is called off, or the account signs in again. */
const goOnSignedIn = () => mark(null);
/** Rows as Electric streams them to one collection, in the transaction `txid`. */
async function stream(
  shape: 'shelves' | 'jars',
  rows: readonly ({ id: string } & Record<string, unknown>)[],
  { txid, operation = 'update' }: { txid: number; operation?: 'insert' | 'update' | 'delete' },
) {
  const inColumn = (field: string) =>
    field.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
  const messages = rows.map((row) => ({
    key: `"public"."${shape}"/"${row.id}"`,
    value: Object.fromEntries(
      Object.entries(row).map(([field, value]) => [
        inColumn(field),
        value === null ? null : String(value),
      ]),
    ),
    headers: { operation, txids: [txid] },
  }));
  const number = { type: 'int4' };
  const offset = `${10 + txid}_0`;
  const { live, answer } = await vi.waitFor(() => {
    const waiting = mocks.streams.get(shape);
    if (!waiting) throw new Error(`${shape} asks for nothing`);
    return waiting;
  });
  mocks.streams.delete(shape);
  answer(
    new Response(JSON.stringify([...messages, { headers: { control: 'up-to-date' } }]), {
      headers: {
        'content-type': 'application/json',
        'electric-handle': 'log',
        'electric-offset': offset,
        'electric-schema': JSON.stringify({ id: { type: 'text' }, grams: number, size: number }),
        // As Electric does. One it had before a reload would pass for a cached answer.
        ...(live && { 'electric-cursor': offset }),
        'electric-up-to-date': '',
      },
    }),
  );
  // Read by the time it asks for more.
  await vi.waitFor(() => expect(mocks.streams.has(shape)).toBe(true));
}
/** What is kept of the writes that the server has taken: the changes and transaction of each. */
const takenChanges = () =>
  [...mocks.taken.values()].map((value) => {
    const { write, sent } = JSON.parse(value);
    return JSON.parse(write).mutations.map(({ changes }: { changes: object }, index: number) => ({
      changes,
      txid: sent[index].txid,
    }));
  });
/** Every reading of what the outbox holds fails from now on. */
function unreadable() {
  mocks.reading = Promise.reject(new DOMException('Unreadable', 'UnknownError'));
  mocks.reading.catch(() => {});
}

beforeEach(async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  localStorage.clear();
  mocks.stored.clear();
  mocks.taken.clear();
  mocks.rows = null;
  mocks.at = '10_0';
  mocks.asked.mockReset();
  mocks.storing = Promise.resolve();
  mocks.reading = Promise.resolve();
  mocks.readingTaken = Promise.resolve();
  mocks.keeping = Promise.resolve();
  mocks.removing = Promise.resolve();
  mocks.opening = async () => {};
  mocks.silence = new Promise(() => {});
  mocks.read.mockReset();
  mocks.follows = false;
  mocks.onDeleted = () => {};
  mocks.streams.clear();
  mocks.durable = true;
  mocks.toast.mockReset();
  mocks.send.mockReset().mockResolvedValue(done);
  await load();
});
afterEach(() => {
  vi.restoreAllMocks();
});
// Not after each: what a page still does as its test ends would set a timer that no load clears.
afterAll(() => {
  vi.useRealTimers();
});

describe('what the outbox keeps', () => {
  // The check gets no answer either: nothing here says that the server is there.
  beforeEach(() => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
  });
  afterEach(() => vi.unstubAllGlobals());
  const gate = () => new compatibility.CompatibilityError('client-too-old');
  it.each([
    ['a lost connection', () => new TypeError('Failed to fetch'), { offline: true }],
    [
      'a request that timed out',
      () => new DOMException('Timed out', 'TimeoutError'),
      { offline: true },
    ],
    ['a server that is down', () => new errors.ApiError(503, 'Unavailable'), { offline: true }],
    [
      'an error in the server',
      () => new errors.ApiError(500, '{"error":"x"}', true),
      { offline: true },
    ],
    ['too many requests', () => new errors.ApiError(429, '{"error":"x"}', true), { offline: true }],
    ['a proxy’s 403', () => new errors.ApiError(403, 'Forbidden'), { offline: true }],
    ['a proxy’s 404', () => new errors.ApiError(404, 'Not Found'), { offline: true }],
    ['a proxy’s 400', () => new errors.ApiError(400, 'Bad Request 400 422'), { offline: true }],
    ['an answer that is not Dial’s', () => new errors.UnexpectedAnswer(), { offline: true }],
    // `sendChange` says so.
    ['an ended session', () => new errors.ApiError(401, '{"error":"x"}', true), {}],
    ['another protocol', gate, {}],
  ] as const)(
    'retries after %s, in order and without reporting anything',
    async (_, error, shown) => {
      mocks.send.mockRejectedValueOnce(error());
      ignore(create('1', 'Kitchen'));
      ignore(create('2', 'Garden'));
      await vi.waitFor(() => expect(sent()).toEqual(['create Kitchen']));
      await vi.waitFor(() => expect(mocks.stored.size).toBe(2));
      expect(status.getSyncStatus()).toMatchObject({
        pending: 2,
        offline: false,
        signedOut: false,
        ...shown,
      });
      expect(names()).toEqual(['Kitchen', 'Garden']);

      await vi.advanceTimersByTimeAsync(10_000);
      await vi.waitFor(() =>
        expect(sent()).toEqual(['create Kitchen', 'create Kitchen', 'create Garden']),
      );
      await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
      expect(status.getSyncStatus()).toMatchObject({
        pending: 0,
        offline: false,
        signedOut: false,
      });
      expect(mocks.toast).not.toHaveBeenCalled();
    },
  );

  it('keeps retrying for as long as it takes', async () => {
    mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
    ignore(create('1', 'Kitchen'));
    await vi.waitFor(() => expect(sent()).toHaveLength(1));
    for (let hour = 0; hour < 5; hour++) await vi.advanceTimersByTimeAsync(3_600_000);
    expect(sent().length).toBeGreaterThan(20);
    expect(mocks.stored.size).toBe(1);
    expect(mocks.toast).not.toHaveBeenCalled();
  });
});

describe('a change that something in front of the server refuses', () => {
  const range = { min: API_PROTOCOL_VERSION, max: API_PROTOCOL_VERSION };
  const page403 = () => new errors.ApiError(403, '<h1>Forbidden</h1>');
  const lost = () => new TypeError('Failed to fetch');
  const never = () => new Promise<TxidResponse>(() => {});
  /** What answers the compatibility check. */
  let check = async () => new Response(JSON.stringify(range));
  let checks = 0;
  beforeEach(() => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    check = async () => new Response(JSON.stringify(range));
    checks = 0;
    vi.stubGlobal('fetch', () => {
      checks += 1;
      return check();
    });
  });
  afterEach(() => vi.unstubAllGlobals());
  const blocked = () => status.getSyncStatus().blocked;
  const waitBlocked = (title: string) =>
    vi.waitFor(() => expect(blocked()).toMatchObject({ title }));
  const discard = () => collections.discardBlockedWrite(blocked()?.id ?? '');

  it.each([
    ['a 403', page403],
    ['a 404', () => new errors.ApiError(404, 'Not Found')],
    ['a 400 that is worded as the server’s', () => new errors.ApiError(400, '{"error":"x"}')],
    ['a 413', () => new errors.ApiError(413, 'Too large')],
    ['a 401', () => new compatibility.ProxySignInError('A proxy asks for a sign-in')],
    ['a page in place of an answer', () => new errors.UnexpectedAnswer()],
  ])('is blocked over %s, and sent once it is let through', async (_, answer) => {
    mocks.send.mockRejectedValueOnce(answer());
    ignore(create('1', 'Kitchen'));
    ignore(create('2', 'Garden'));
    await waitBlocked('the Kitchen');
    expect(status.getSyncStatus()).toMatchObject({
      offline: false,
      pending: 2,
      blocked: { kind: 'made' },
    });
    expect(names()).toEqual(['Kitchen', 'Garden']);
    await vi.advanceTimersByTimeAsync(2000);
    await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
    expect(sent()).toEqual(['create Kitchen', 'create Kitchen', 'create Garden']);
    expect(status.getSyncStatus()).toMatchObject({ offline: false, pending: 0, blocked: null });
    expect(mocks.toast).not.toHaveBeenCalled();
  });

  it.each([
    [
      'the check gets no answer',
      page403,
      () => {
        check = () => Promise.reject(lost());
      },
    ],
    [
      'a proxy whose server restarts answers the check too',
      () => new errors.ApiError(404, 'Not Found'),
      () => {
        check = async () => new Response('404 page not found', { status: 404 });
      },
    ],
    [
      'a network’s sign-in page answers everything',
      () => new errors.UnexpectedAnswer(),
      () => {
        check = async () => new Response('<h1>Sign in to the hotel</h1>');
      },
    ],
    [
      'a proxy’s 401 answers everything',
      () => new compatibility.ProxySignInError('A proxy asks for a sign-in'),
      () => {
        check = async () => new Response('<h1>401</h1>', { status: 401 });
      },
    ],
    ['a proxy says the server is away', () => new errors.ApiError(502, 'Bad Gateway'), () => {}],
    ['a proxy is asked too often', () => new errors.ApiError(429, 'Slow down'), () => {}],
    ['the request is lost', lost, () => {}],
    [
      'the server does not know the route',
      () => new errors.ApiError(404, '404 Not Found', false, true),
      () => {},
    ],
    ['the server’s own answer is odd', () => new errors.UnexpectedAnswer(true), () => {}],
  ])('is not said to be blocked, but offline, when %s', async (_, answer, set) => {
    set();
    mocks.send.mockImplementation(() => Promise.reject(answer()));
    ignore(create('1', 'Kitchen'));
    await vi.waitFor(() => expect(status.getSyncStatus().offline).toBe(true));
    await vi.advanceTimersByTimeAsync(5000);
    expect(status.getSyncStatus()).toMatchObject({ offline: true, pending: 1, blocked: null });
    expect(names()).toEqual(['Kitchen']);
  });

  it('is not blocked over an ended session, or over what the server refuses itself', async () => {
    mocks.send.mockRejectedValueOnce(new errors.ApiError(401, '{"error":"x"}', true));
    ignore(create('1', 'Kitchen'));
    await vi.waitFor(() => expect(sent()).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(500);
    expect(blocked()).toBeNull();
    mocks.send.mockRejectedValueOnce(new errors.ApiError(403, '{"error":"x"}', true));
    await vi.advanceTimersByTimeAsync(2000);
    await vi.waitFor(() => expect(mocks.toast).toHaveBeenCalledOnce());
    expect(blocked()).toBeNull();
    expect(names()).toEqual([]);
  });

  it('is sent no more often than any that fails, with one check for each try', async () => {
    mocks.send.mockImplementation(() => Promise.reject(page403()));
    ignore(create('1', 'Kitchen'));
    await waitBlocked('the Kitchen');
    await vi.advanceTimersByTimeAsync(59_000);
    // After 0, 1, 3, 7, 15 and 31 seconds.
    expect(sent()).toHaveLength(6);
    expect(checks).toBe(6);
  });

  it('stays blocked, not offline, once a shape that failed gets through', async () => {
    mocks.send.mockImplementation(() => Promise.reject(page403()));
    ignore(create('1', 'Kitchen'));
    await waitBlocked('the Kitchen');
    status.updateSyncStatus({ offline: true });
    check = async () =>
      new Response(JSON.stringify(range), { headers: { 'electric-handle': 'l' } });
    await compatibility.compatibleShapeFetch('https://dial.example/api/shapes/shelves');
    expect(status.getSyncStatus()).toMatchObject({ offline: false, blocked: { kind: 'made' } });
  });

  it('is found again after a reload, and by the tab that takes the outbox over', async () => {
    mocks.send.mockImplementation(() => Promise.reject(page403()));
    ignore(create('1', 'Kitchen'));
    await waitBlocked('the Kitchen');
    await load();
    await waitBlocked('the Kitchen');
    mocks.follows = true;
    await load();
    await vi.advanceTimersByTimeAsync(1000);
    expect(blocked()).toBeNull();
    mocks.handOver();
    await vi.advanceTimersByTimeAsync(RELOAD_MS);
    await waitBlocked('the Kitchen');
  });

  it('is undone and reported in a tab without the outbox, which blocks nothing', async () => {
    mocks.follows = true;
    await load();
    mocks.send.mockRejectedValueOnce(page403());
    ignore(create('1', 'Kitchen'));
    await vi.waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith('A change could not be saved', {
        description: 'Something between this device and your server refused it.',
      }),
    );
    expect(names()).toEqual([]);
    expect(blocked()).toBeNull();
    expect(status.getSyncStatus().offline).toBe(false);
  });

  describe('once it is discarded', () => {
    const kitchen = sampleShelf('1', 'Kitchen');
    const garden = sampleShelf('2', 'Garden');
    const rename = (id: string, name: string) =>
      ignore(
        collections.write(() =>
          made.shelves.update(id, (draft) => {
            draft.name = name;
          }),
        ),
      );
    /** The proxy refuses what is about these, and nothing else gets an answer. */
    const refuse = (...whats: string[]) =>
      mocks.send.mockImplementation((what: string) =>
        whats.includes(what) ? Promise.reject(page403()) : Promise.resolve({ txid: null }),
      );

    it.each([false, true])(
      'is undone without a word, and the others are sent at once (reloaded: %s)',
      async (reloads) => {
        mocks.rows = { shelves: [kitchen, garden] };
        await load();
        refuse(`update ${kitchen.id}`);
        rename(kitchen.id, 'Pantry');
        rename(garden.id, 'Yard');
        await vi.waitFor(() => expect(mocks.stored.size).toBe(2));
        if (reloads) await load();
        await waitBlocked('the Pantry');
        expect(blocked()?.kind).toBe('changed');
        await vi.advanceTimersByTimeAsync(20_000);
        mocks.send.mockClear();
        await discard();
        expect(sent()).toEqual([`update ${garden.id}`]);
        expect(names()[0]).toBe('Kitchen');
        expect(status.getSyncStatus()).toMatchObject({ pending: 0, blocked: null });
        expect(mocks.stored.size).toBe(0);
        expect(mocks.toast).not.toHaveBeenCalled();
        await load();
        expect(names()[0]).toBe('Kitchen');
      },
    );

    it('brings back what it deleted', async () => {
      mocks.rows = { shelves: [kitchen] };
      await load();
      refuse(`delete ${kitchen.id}`);
      ignore(collections.write(() => made.shelves.delete(kitchen.id)));
      await waitBlocked('the Kitchen');
      expect(blocked()?.kind).toBe('deleted');
      await discard();
      expect(names()).toEqual(['Kitchen']);
    });

    it('makes way for the next one that is refused', async () => {
      refuse('create Kitchen', 'create Garden');
      ignore(create('1', 'Kitchen'));
      ignore(create('2', 'Garden'));
      await waitBlocked('the Kitchen');
      await discard();
      expect(blocked()).toMatchObject({ title: 'the Garden' });
      expect(names()).toEqual(['Garden']);
    });

    it('stays when it got through before that', async () => {
      mocks.send.mockRejectedValueOnce(page403()).mockResolvedValue({ txid: 8 });
      ignore(create('1', 'Kitchen'));
      await waitBlocked('the Kitchen');
      const { id = '' } = blocked() ?? {};
      await vi.advanceTimersByTimeAsync(2000);
      expect(sent()).toHaveLength(2);
      await stream('shelves', [{ ...kitchen }], { txid: 8, operation: 'insert' });
      await collections.discardBlockedWrite(id);
      expect(names()).toEqual(['Kitchen']);
      expect(sent()).toHaveLength(2);
    });

    it('stays while the device has no connection, and that is said', async () => {
      refuse('create Kitchen');
      ignore(create('1', 'Kitchen'));
      await waitBlocked('the Kitchen');
      const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      await expect(discard()).rejects.toThrow();
      expect(names()).toEqual(['Kitchen']);
      expect(mocks.stored.size).toBe(1);
      online.mockRestore();
    });

    it('goes also when the try it waited for failed in another way', async () => {
      refuse('create Kitchen');
      ignore(create('1', 'Kitchen'));
      await waitBlocked('the Kitchen');
      const { id = '' } = blocked() ?? {};
      let fail = (_: Error) => {};
      mocks.send.mockImplementation(
        () =>
          new Promise((_, reject) => {
            fail = reject;
          }),
      );
      await vi.advanceTimersByTimeAsync(2000);
      expect(sent()).toHaveLength(2);
      const gone = collections.discardBlockedWrite(id);
      fail(new errors.ApiError(502, 'Bad Gateway'));
      await gone;
      expect(names()).toEqual([]);
      expect(mocks.stored.size).toBe(0);
      expect(sent()).toHaveLength(2);
    });

    /** The device takes nothing out of the outbox until the returned function is called. */
    function keepStored(isKept = (_key: string) => true) {
      const remove = mocks.stored.delete.bind(mocks.stored);
      const removing = vi.spyOn(mocks.stored, 'delete').mockImplementation((key) => {
        if (isKept(key)) throw new DOMException('Lost', 'UnknownError');
        return remove(key);
      });
      return () => removing.mockRestore();
    }

    it('stays blocked, with what needs it, when the device cannot take it out of the outbox', async () => {
      mocks.jarRules = { needs: { on: 'shelves' } };
      mocks.rows = { shelves: [], jars: [] };
      await load();
      refuse('create Kitchen');
      ignore(create('1', 'Kitchen'));
      ignore(collections.write(() => made.jars.insert({ ...jar, on: kitchen.id })));
      ignore(create('2', 'Garden'));
      await waitBlocked('the Kitchen');
      const stored = new Map(mocks.stored);
      const { id = '' } = blocked() ?? {};
      const works = keepStored();
      await expect(discard()).rejects.toThrow('Lost');
      expect(blocked()).toMatchObject({ id });
      expect(names()).toEqual(['Kitchen', 'Garden']);
      expect(made.jars.has(beans)).toBe(true);
      expect(status.getSyncStatus().pending).toBe(3);
      works();
      // Nothing takes it out later either: its user was told that it stays.
      await vi.advanceTimersByTimeAsync(120_000);
      expect(new Set(sent())).toEqual(new Set(['create Kitchen']));
      expect([...mocks.stored.keys()]).toEqual([...stored.keys()]);
      expect(names()).toEqual(['Kitchen', 'Garden']);

      mocks.send.mockClear();
      await discard();
      expect(sent()).toEqual(['create Garden']);
      expect(names()).not.toContain('Kitchen');
      expect(made.jars.has(beans)).toBe(false);
      expect(mocks.stored.size).toBe(0);
      expect(mocks.toast).not.toHaveBeenCalled();
      mocks.jarRules = {};
    });

    it('goes, and is not sent by the next page, though the device can store nothing', async () => {
      mocks.jarRules = { mentions: { near: { in: 'shelves' } } };
      mocks.rows = { shelves: [], jars: [] };
      await load();
      refuse('create Kitchen');
      ignore(create('1', 'Kitchen'));
      ignore(collections.write(() => made.jars.insert({ ...jar, near: kitchen.id })));
      await waitBlocked('the Kitchen');
      mocks.storing = Promise.reject(new DOMException('Full', 'QuotaExceededError'));
      mocks.storing.catch(() => {});
      mocks.send.mockReset().mockImplementation(never);
      void discard();
      await vi.waitFor(() => expect(sent()).toEqual(['create Beans']));
      expect(mocks.send.mock.calls[0]?.[1]).toMatchObject({ near: null });
      expect(blocked()).toBeNull();
      expect(names()).toEqual([]);
      mocks.storing = Promise.resolve();
      mocks.send.mockReset().mockResolvedValue({ txid: null });
      await load();
      await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
      expect(sent()).toEqual(['create Beans']);
      expect(names()).toEqual([]);
      mocks.jarRules = {};
    });

    it('is not discarded ahead of an older change that is done and still stored', async () => {
      refuse('create Kitchen');
      const works = keepStored();
      const older = create('2', 'Garden');
      ignore(older);
      ignore(create('1', 'Kitchen'));
      await waitBlocked('the Kitchen');
      works();
      const olderLeaves = keepStored((key) => key === `tx:${older.id}`);
      await expect(discard()).rejects.toThrow('older');
      expect(blocked()).not.toBeNull();
      expect(mocks.stored.size).toBe(2);
      olderLeaves();
      await discard();
      expect(mocks.stored.size).toBe(0);
      expect(names()).not.toContain('Kitchen');
      expect(sent().filter((what) => what === 'create Garden')).toHaveLength(1);
    });

    it('stays when the try under way gets it through, also if the outbox cannot change', async () => {
      refuse('create Kitchen');
      ignore(create('1', 'Kitchen'));
      await waitBlocked('the Kitchen');
      const { id = '' } = blocked() ?? {};
      let accept = () => {};
      mocks.send.mockReset().mockReturnValueOnce(
        new Promise((resolve) => {
          accept = () => resolve(done);
        }),
      );
      window.dispatchEvent(new Event('online'));
      await vi.waitFor(() => expect(sent()).toHaveLength(1));
      const discarded = collections.discardBlockedWrite(id);
      const works = keepStored();
      accept();
      await discarded;
      expect(status.getSyncStatus()).toMatchObject({ pending: 0, blocked: null });
      works();
      await vi.advanceTimersByTimeAsync(2000);
      expect(mocks.stored.size).toBe(0);
      expect(sent()).toEqual(['create Kitchen']);
    });

    it.each([true, false])(
      'has a try that begins meanwhile wait until it is known whether it goes (%s)',
      async (goes) => {
        refuse('create Kitchen');
        ignore(create('1', 'Kitchen'));
        await waitBlocked('the Kitchen');
        let settle = () => {};
        const removing = new Promise<void>((resolve) => {
          settle = resolve;
        });
        mocks.removing = removing;
        mocks.send.mockReset().mockResolvedValue(done);
        const discarded = discard().catch(() => {});
        await vi.advanceTimersByTimeAsync(100);
        window.dispatchEvent(new Event('online'));
        await vi.advanceTimersByTimeAsync(100);
        // The one it waits for before that is the only one it may send.
        expect(sent()).toEqual([]);
        const works = goes ? () => {} : keepStored();
        settle();
        mocks.removing = Promise.resolve();
        await discarded;
        works();
        await vi.advanceTimersByTimeAsync(5000);
        expect(sent()).toEqual(goes ? [] : ['create Kitchen']);
        expect(mocks.stored.size).toBe(0);
      },
    );

    describe('with what was built on it', () => {
      const box = { ...jar, id: '019bd4c0-0000-7000-8000-0000000000b1', name: 'Box' };
      const lid = { ...jar, id: '019bd4c0-0000-7000-8000-0000000000b2', name: 'Lid' };
      beforeEach(async () => {
        mocks.jarRules = { needs: { on: 'shelves' }, mentions: { near: { in: 'shelves' } } };
        mocks.rows = { shelves: [garden], jars: [jar] };
        await load();
      });
      afterEach(() => {
        mocks.jarRules = {};
      });

      it.each([false, true])(
        'takes along what the server would refuse, and only that (reloaded: %s)',
        async (reloads) => {
          refuse('create Kitchen');
          ignore(create('1', 'Kitchen'));
          rename(kitchen.id, 'Pantry');
          // On the shelf that goes, with what it does to another row, and what is done to it then.
          ignore(
            collections.write((predict) => {
              made.jars.insert({ ...box, on: kitchen.id });
              predict(() =>
                made.jars.update(beans, (draft) => {
                  draft.name = 'Moved';
                }),
              );
            }),
          );
          ignore(collections.write(() => made.jars.delete(box.id)));
          // One that only mentions the shelf, and one that has nothing to do with it.
          ignore(collections.write(() => made.jars.insert({ ...lid, near: kitchen.id })));
          rename(garden.id, 'Yard');
          await vi.waitFor(() => expect(mocks.stored.size).toBe(6));
          if (reloads) await load();
          await waitBlocked('the Kitchen');
          expect(status.getSyncStatus().pending).toBe(6);
          mocks.send.mockClear();
          await discard();
          expect(sent()).toEqual(['create Lid', `update ${garden.id}`]);
          expect(mocks.send.mock.calls[0]?.[1]).toMatchObject({ near: null });
          expect(made.shelves.has(kitchen.id)).toBe(false);
          expect(made.jars.has(box.id)).toBe(false);
          expect(made.jars.get(beans)?.name).toBe('Beans');
          expect(status.getSyncStatus()).toMatchObject({ pending: 0, blocked: null });
          expect(mocks.stored.size).toBe(0);
          expect(mocks.toast).not.toHaveBeenCalled();
        },
      );

      it.each([false, true])(
        'takes along the deletion of what its row needs, once that row is back (reloaded: %s)',
        async (reloads) => {
          mocks.jarRules = { needs: { on: 'shelves' }, holds: { on: 'shelves' } };
          const held = { ...jar, on: kitchen.id };
          mocks.rows = { shelves: [kitchen, garden], jars: [held] };
          await load();
          refuse(`delete ${beans}`);
          ignore(collections.write(() => made.jars.delete(beans)));
          ignore(collections.write(() => made.shelves.delete(kitchen.id)));
          ignore(collections.write(() => made.shelves.delete(garden.id)));
          await vi.waitFor(() => expect(mocks.stored.size).toBe(3));
          if (reloads) await load();
          await waitBlocked('the Beans');
          mocks.send.mockClear();
          await discard();
          expect(sent()).toEqual([`delete ${garden.id}`]);
          expect(names()).toContain('Kitchen');
          expect(made.jars.has(beans)).toBe(true);
          expect(mocks.stored.size).toBe(0);
        },
      );

      it('keeps that when the server has the row after all', async () => {
        refuse('create Kitchen');
        ignore(create('1', 'Kitchen'));
        rename(kitchen.id, 'Pantry');
        await waitBlocked('the Kitchen');
        // An earlier try had got through, and nobody heard.
        await stream('shelves', [{ ...kitchen }], { txid: 7, operation: 'insert' });
        mocks.send.mockReset().mockImplementation(async (what: string) => {
          if (what === 'create Kitchen') throw page403();
          return { txid: 8 };
        });
        void discard();
        await vi.waitFor(() => expect(sent()).toEqual([`update ${kitchen.id}`]));
        expect(made.shelves.get(kitchen.id)?.name).toBe('Pantry');
      });
    });

    it.each([false, true])(
      'gives its grams back under the changes after it (reloaded: %s)',
      async (reloads) => {
        mocks.jarRules = { weights: ['grams'] };
        mocks.rows = { shelves: [kitchen, garden], jars: [jar] };
        await load();
        const take = (id: string, name: string, taken: number) =>
          ignore(
            collections.write((predict) => {
              made.shelves.update(id, (draft) => {
                draft.name = name;
              });
              predict(() =>
                made.jars.update(beans, (draft) => {
                  draft.grams -= taken;
                }),
              );
            }),
          );
        refuse(`update ${kitchen.id}`);
        take(kitchen.id, 'Pantry', 18);
        take(garden.id, 'Yard', 20.5);
        take(garden.id, 'Lawn', 10);
        await vi.waitFor(() => expect(mocks.stored.size).toBe(3));
        if (reloads) await load();
        await waitBlocked('the Pantry');
        expect(made.jars.get(beans)?.grams).toBe(201.5);
        mocks.send.mockImplementation(never);
        void discard();
        await vi.waitFor(() => expect(made.jars.get(beans)?.grams).toBe(219.5));
        await vi.waitFor(() => expect(mocks.stored.size).toBe(2));
        await load();
        expect(made.jars.get(beans)?.grams).toBe(219.5);
        mocks.jarRules = {};
      },
    );
  });
});

describe('what it drops', () => {
  it.each([
    [400, 'The server turned it down.'],
    [403, 'The server turned it down.'],
    [404, 'It was deleted on another device.'],
    [409, 'The server turned it down.'],
  ])('reports a %s, undoes that change and sends the rest', async (code, reason) => {
    mocks.send.mockImplementation(async (what: string) => {
      if (what === 'create Kitchen') throw new errors.ApiError(code, '{"error":"x"}', true);
      return done;
    });
    const refused = create('1', 'Kitchen');
    ignore(create('2', 'Garden'));
    await expect(refused.isPersisted.promise).rejects.toThrow(reason);
    await vi.waitFor(() => expect(sent()).toEqual(['create Kitchen', 'create Garden']));
    await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
    expect(status.getSyncStatus().pending).toBe(0);
    expect(mocks.toast).toHaveBeenCalledExactlyOnceWith('A change could not be saved', {
      description: reason,
    });
    expect(names()).not.toContain('Kitchen');
  });

  it('reports a queued change this version cannot send, and sends the rest', async () => {
    mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
    ignore(create('1', 'Kitchen'));
    ignore(create('2', 'Garden'));
    await vi.waitFor(() => expect(mocks.stored.size).toBe(2));
    // As an earlier version might have left it.
    const [key, value] = [...mocks.stored][0] ?? [];
    if (!key || !value) throw new Error('Nothing is queued');
    mocks.stored.set(key, value.replaceAll('"Kitchen"', '""'));

    mocks.send.mockReset().mockResolvedValue(done);
    await load();
    await vi.waitFor(() => expect(sent()).toEqual(['create Garden']));
    await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
    expect(mocks.toast).toHaveBeenCalledExactlyOnceWith('A change could not be saved', {
      description: 'Invalid change',
    });
    // Nor does it still count as waiting.
    expect(status.getSyncStatus().pending).toBe(0);
  });
});

describe('the order of the queue', () => {
  it('sends what was made offline in the order it was made, also after a reload', async () => {
    mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
    const id = sampleShelf('1', '').id;
    ignore(create('1', 'Kitchen'));
    ignore(
      collections.write(() =>
        made.shelves.update(id, (draft) => {
          draft.name = 'Bathroom';
        }),
      ),
    );
    ignore(collections.write(() => made.shelves.delete(id)));
    ignore(create('2', 'Garden'));
    await vi.waitFor(() => expect(mocks.stored.size).toBe(4));

    let reconnect = () => {};
    const connected = new Promise<void>((resolve) => {
      reconnect = resolve;
    });
    mocks.send.mockReset().mockImplementation(() => connected.then(() => done));
    await load();
    expect(status.getSyncStatus().pending).toBe(4);
    reconnect();
    await vi.waitFor(() =>
      expect(sent()).toEqual(['create Kitchen', `update ${id}`, `delete ${id}`, 'create Garden']),
    );
    await vi.waitFor(() => expect(status.getSyncStatus().pending).toBe(0));
  });

  it('holds when the clock is set back between two changes', async () => {
    mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
    ignore(create('1', 'Kitchen'));
    await vi.waitFor(() => expect(mocks.stored.size).toBe(1));
    vi.setSystemTime(Date.now() - 24 * 3_600_000);
    ignore(create('2', 'Garden'));
    await vi.waitFor(() => expect(mocks.stored.size).toBe(2));

    // And when it was set back before this page opened.
    let reconnect = () => {};
    const connected = new Promise<void>((resolve) => {
      reconnect = resolve;
    });
    mocks.send.mockReset().mockImplementation(() => connected.then(() => done));
    await load();
    ignore(create('3', 'Attic'));
    await vi.waitFor(() => expect(mocks.stored.size).toBe(3));
    reconnect();
    await vi.waitFor(() =>
      expect(sent()).toEqual(['create Kitchen', 'create Garden', 'create Attic']),
    );
  });
});

describe('taking the outbox over from a tab that closed', () => {
  /** Opens a second tab while the first has a write it could not send. */
  async function follow() {
    mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
    ignore(create('1', 'Kitchen'));
    await vi.waitFor(() => expect(mocks.stored.size).toBe(1));
    mocks.follows = true;
    await load();
    mocks.send.mockReset().mockResolvedValue(done);
    expect(status.getSyncStatus().sharedTab).toBe(true);
  }

  /** The first tab closes, and is not back in the time a reload takes. */
  async function takeOver() {
    mocks.handOver();
    await vi.advanceTimersByTimeAsync(RELOAD_MS);
    await vi.waitFor(() => expect(status.getSyncStatus().sharedTab).toBe(false));
  }

  it('sends what that tab left before anything new', async () => {
    await follow();
    let finish = () => {};
    mocks.reading = new Promise<void>((resolve) => {
      finish = resolve;
    });
    // As if made before the clock of the other tab was put right.
    vi.setSystemTime(Date.now() - 24 * 3_600_000);
    await takeOver();
    ignore(create('2', 'Garden'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent()).toEqual([]);
    expect(names()).toEqual(['Garden']);
    mocks.send.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    finish();
    await vi.waitFor(() => expect(mocks.stored.size).toBe(2));
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.waitFor(() =>
      expect(sent()).toEqual(['create Kitchen', 'create Kitchen', 'create Garden']),
    );
    await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
    await vi.waitFor(() => expect(status.getSyncStatus().pending).toBe(0));
  });

  it('sends nothing that tab left while the account is signing out', async () => {
    await follow();
    signOut();
    await takeOver();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent()).toEqual([]);
    expect(names()).toEqual(['Kitchen']);
    goOnSignedIn();
    await vi.advanceTimersByTimeAsync(100);
    expect(sent()).toEqual(['create Kitchen']);
    await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
  });

  /** The first tab closes. A page that only reloads would still have time to come back. */
  async function close() {
    mocks.handOver();
    await vi.advanceTimersByTimeAsync(RELOAD_MS / 10);
    expect(status.getSyncStatus().sharedTab).toBe(true);
  }

  it('does so at once for a new write, which goes after what that tab left', async () => {
    await follow();
    await close();
    ignore(create('2', 'Garden'));
    ignore(create('3', 'Attic'));
    await vi.waitFor(() =>
      expect(sent()).toEqual(['create Kitchen', 'create Garden', 'create Attic']),
    );
    expect(status.getSyncStatus().sharedTab).toBe(false);
    await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
    await vi.waitFor(() => expect(status.getSyncStatus().pending).toBe(0));
  });

  it('does so at once for a write made offline, which is kept', async () => {
    await follow();
    mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
    await close();
    ignore(create('2', 'Garden'));
    await vi.waitFor(() => expect(mocks.stored.size).toBe(2));
    expect(names()).toEqual(['Kitchen', 'Garden']);
    expect(mocks.toast).not.toHaveBeenCalled();
  });

  it('shows a new write over an older one of the same row', async () => {
    await follow();
    mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
    await close();
    ignore(create('1', 'Larder'));
    await vi.waitFor(() => expect(mocks.stored.size).toBe(2));
    expect(names()).toEqual(['Larder']);
  });

  it('sends a new write straight away when that tab was back first', async () => {
    await follow();
    await close();
    mocks.follows = true;
    await create('2', 'Garden').isPersisted.promise;
    expect(sent()).toEqual(['create Garden']);
    expect(mocks.stored.size).toBe(1);
    expect(status.getSyncStatus()).toMatchObject({ sharedTab: true, pending: 0 });
  });

  it('undoes and reports a new write it cannot send when that tab was back first', async () => {
    await follow();
    mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
    await close();
    mocks.follows = true;
    await expect(create('2', 'Garden').isPersisted.promise).rejects.toThrow('Server unreachable');
    expect(names()).toEqual([]);
    expect(mocks.stored.size).toBe(1);
    expect(mocks.toast).toHaveBeenCalledExactlyOnceWith('A change could not be saved', {
      description: 'Dial is open in another tab, and only that tab can save changes offline.',
    });
  });

  describe('while a write is sent without it', () => {
    const otherTab = 'Dial is open in another tab, and only that tab can save changes offline.';

    /** Makes a write whose answer never comes, until the returned function loses the connection. */
    async function sendDirectly() {
      let lose = () => {};
      mocks.send.mockReturnValueOnce(
        new Promise((_, reject) => {
          lose = () => reject(new TypeError('Failed to fetch'));
        }),
      );
      const { promise } = create('2', 'Garden').isPersisted;
      promise.catch(() => {});
      await vi.waitFor(() => expect(sent()).toEqual(['create Garden']));
      return async () => {
        lose();
        await expect(promise).rejects.toThrow('Server unreachable');
      };
    }

    it('says why that one could not be saved', async () => {
      await follow();
      const lose = await sendDirectly();
      await takeOver();
      await lose();
      expect(names()).not.toContain('Garden');
      expect(mocks.toast).toHaveBeenCalledExactlyOnceWith('A change could not be saved', {
        description: otherTab,
      });
    });

    it('says so too of one made before that tab was back', async () => {
      await follow();
      await close();
      mocks.follows = true;
      const lose = await sendDirectly();
      await takeOver();
      await lose();
      expect(names()).not.toContain('Garden');
      expect(mocks.toast).toHaveBeenCalledExactlyOnceWith('A change could not be saved', {
        description: otherTab,
      });
    });
  });

  it('sends nothing ahead of what it could not read', async () => {
    await follow();
    unreadable();
    await takeOver();
    await expect(create('2', 'Garden').isPersisted.promise).rejects.toThrow('Unreadable');
    expect(names()).toEqual([]);
    expect(sent()).toEqual([]);
    expect(mocks.stored.size).toBe(1);
    expect(mocks.toast).toHaveBeenCalledExactlyOnceWith('A change could not be saved', {
      description: 'It could not be stored on this device.',
    });
  });

  it('reads it again for the next writes, once for them all, and sends them after it', async () => {
    await follow();
    unreadable();
    await takeOver();
    mocks.reading = Promise.resolve();
    mocks.read.mockClear();
    ignore(create('2', 'Garden'));
    ignore(create('3', 'Attic'));
    await vi.waitFor(() =>
      expect(sent()).toEqual(['create Kitchen', 'create Garden', 'create Attic']),
    );
    expect(mocks.read).toHaveBeenCalledOnce();
    expect(mocks.toast).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
    await vi.waitFor(() => expect(status.getSyncStatus().pending).toBe(0));
  });
});

it('opens although it cannot read the outbox, and reads it again for the next write', async () => {
  mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
  ignore(create('1', 'Kitchen'));
  await vi.waitFor(() => expect(mocks.stored.size).toBe(1));
  unreadable();
  await load();
  mocks.send.mockReset().mockResolvedValue(done);
  await expect(create('2', 'Garden').isPersisted.promise).rejects.toThrow('Unreadable');
  expect(sent()).toEqual([]);

  mocks.reading = Promise.resolve();
  ignore(create('3', 'Attic'));
  await vi.waitFor(() => expect(sent()).toEqual(['create Kitchen', 'create Attic']));
  await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
});

describe('a server that comes back while the device keeps its connection', () => {
  const lost = () => Promise.reject(new TypeError('Failed to fetch'));
  const range = { min: API_PROTOCOL_VERSION, max: API_PROTOCOL_VERSION };
  const check = () => compatibility.checkCompatibility(true).catch(() => {});
  /** Has a shape ask once, without the tries that follow. */
  const ask = (shape: string) =>
    compatibility.compatibleShapeFetch(`https://dial.example/api/shapes/${shape}`).catch(() => {});
  /** The shapes that get no answer, and whether the check does not either. */
  const failing = new Set<string>();

  beforeEach(() => {
    failing.clear();
    vi.stubGlobal('fetch', async (url: string) => {
      const name = url.split('/').at(-1) ?? '';
      if (failing.has(name)) return lost();
      return name === 'compatibility'
        ? new Response(JSON.stringify(range))
        : new Response('[]', { headers: { 'electric-handle': 'log' } });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  /** Sends as `api` does, past the check. `answers` are the server's to each write in turn. */
  function sendForReal(...answers: (() => Promise<Response>)[]) {
    const { fetch } = window;
    vi.stubGlobal('fetch', async (url: string) =>
      url.endsWith('/write')
        ? (answers.shift()?.() ?? new Response(JSON.stringify(done)))
        : fetch(url),
    );
    mocks.send.mockReset().mockImplementation(async () => {
      const url = 'https://dial.example/api/write';
      const response = await compatibility.compatibleFetch(url, { method: 'POST' });
      if (!response.ok) throw new errors.ApiError(response.status, '{"error":"x"}', true);
      return response.json();
    });
  }
  /** Starts a try that hangs, over which the server goes away. Returns what makes it fail. */
  async function tryAndLose(name: string, askAgain: () => Promise<unknown>) {
    let lose = () => {};
    sendForReal(
      () =>
        new Promise((_, reject) => {
          lose = () => reject(new DOMException('Timed out', 'TimeoutError'));
        }),
    );
    await vi.advanceTimersByTimeAsync(80_000);
    expect(sent()).toEqual(['create Kitchen']);
    failing.add(name);
    await askAgain();
    return lose;
  }

  /** Two changes that wait for about a minute, since the first has failed so often. */
  async function waitLong() {
    mocks.send.mockImplementation(lost);
    ignore(create('1', 'Kitchen'));
    ignore(create('2', 'Garden'));
    await vi.waitFor(() => expect(mocks.stored.size).toBe(2));
    await vi.advanceTimersByTimeAsync(90_000);
    // Right after a try, so that the next is far off.
    const tries = sent().length;
    while (sent().length === tries) await vi.advanceTimersByTimeAsync(1000);
    mocks.send.mockClear();
  }

  it('gets the waiting changes at once, in order, and none before', async () => {
    failing.add('compatibility');
    await waitLong();
    for (let second = 0; second < 30; second += 1) {
      await check();
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(sent()).toEqual([]);

    mocks.send.mockReset().mockResolvedValue(done);
    failing.clear();
    await check();
    await vi.advanceTimersByTimeAsync(100);
    expect(sent()).toEqual(['create Kitchen', 'create Garden']);
    await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
    expect(status.getSyncStatus()).toMatchObject({ pending: 0, offline: false });
  });

  it('is not taken for a connection: the device is offline until a change gets through', async () => {
    failing.add('shelves');
    await waitLong();
    await ask('shelves');
    const { retryingShape } = await import('./shapeRetry');
    vi.spyOn(Math, 'random').mockReturnValue(1);
    const waiting = vi.fn<typeof fetch>().mockImplementation(lost);
    const controller = new AbortController();
    const stopped = retryingShape(waiting)('https://dial.example/api/shapes/jars', {
      signal: controller.signal,
    }).catch(() => {});
    await vi.advanceTimersByTimeAsync(8000);
    waiting.mockClear();

    let answer = (_: TxidResponse) => {};
    mocks.send.mockReset().mockResolvedValue(done);
    mocks.send.mockReturnValueOnce(
      new Promise<TxidResponse>((resolve) => {
        answer = resolve;
      }),
    );
    failing.clear();
    await ask('shelves');
    await vi.advanceTimersByTimeAsync(100);
    expect(sent()).toEqual(['create Kitchen']);
    expect(status.getSyncStatus()).toMatchObject({ pending: 2, offline: true });
    // A shape that gets through must not hurry one that keeps failing.
    expect(waiting).not.toHaveBeenCalled();
    answer(done);
    await vi.waitFor(() =>
      expect(status.getSyncStatus()).toMatchObject({ pending: 0, offline: false }),
    );
    controller.abort();
    await stopped;
  });

  it.each([
    ['answers the check', 'compatibility', check],
    ['answers a shape', 'shelves', () => ask('shelves')],
  ])('tries once more when it %s during a try that then fails', async (_, name, askAgain) => {
    await waitLong();
    const lose = await tryAndLose(name, askAgain);
    failing.clear();
    await askAgain();
    lose();
    await vi.advanceTimersByTimeAsync(100);
    expect(sent()).toEqual(['create Kitchen', 'create Kitchen', 'create Garden']);
  });

  it('tries once more also when the try that fails cannot be stored', async () => {
    await waitLong();
    const lose = await tryAndLose('compatibility', check);
    failing.clear();
    await check();
    mocks.storing = Promise.reject(new DOMException('Full', 'QuotaExceededError'));
    mocks.storing.catch(() => {});
    lose();
    await vi.advanceTimersByTimeAsync(100);
    expect(sent()).toEqual(['create Kitchen', 'create Kitchen', 'create Garden']);
  });

  it('sends the next change once when the try under way got through, also if that fails', async () => {
    await waitLong();
    let answer = () => {};
    const unavailable = async () => new Response('{"error":"x"}', { status: 503 });
    sendForReal(
      () =>
        new Promise((resolve) => {
          answer = () => resolve(new Response(JSON.stringify(done)));
        }),
      unavailable,
      unavailable,
    );
    await vi.advanceTimersByTimeAsync(80_000);
    expect(sent()).toEqual(['create Kitchen']);
    failing.add('compatibility');
    await check();
    failing.clear();
    await check();
    answer();
    // By itself the outbox tries it again after a second or more.
    await vi.advanceTimersByTimeAsync(500);
    expect(sent()).toEqual(['create Kitchen', 'create Garden']);
  });

  /** The server goes away and comes back, as the check or a shape tells. */
  async function comeBack(name = 'compatibility') {
    const answered = () => (name === 'compatibility' ? check() : ask(name));
    failing.add(name);
    await answered();
    failing.delete(name);
    await answered();
    await vi.advanceTimersByTimeAsync(100);
  }

  it.each(['shelves', 'compatibility'])(
    'gets a change at once, though a return by %s was held back when those before it got through',
    async (name) => {
      vi.spyOn(Math, 'random').mockReturnValue(0);
      await waitLong();
      await comeBack(name);
      // Too soon after the last, so it is to be told of 30 seconds after that.
      await comeBack(name);
      expect(sent()).toEqual(['create Kitchen']);
      mocks.send.mockReset().mockResolvedValue(done);
      window.dispatchEvent(new Event('online'));
      await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
      expect(sent()).toEqual(['create Kitchen', 'create Garden']);

      // The server answers, but fails on the next change for longer than that.
      mocks.send.mockReset().mockImplementation(lost);
      ignore(create('3', 'Attic'));
      await vi.advanceTimersByTimeAsync(32_000);
      await ask('shelves');
      await vi.advanceTimersByTimeAsync(100);
      mocks.send.mockReset().mockResolvedValue(done);
      await comeBack(name);
      expect(sent()).toEqual(['create Attic']);
    },
  );

  it('gets a change at once although it returned while the one before it was to stream', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    mocks.send.mockImplementation(lost).mockResolvedValueOnce({ txid: 7 });
    ignore(create('1', 'Kitchen'));
    ignore(create('2', 'Garden'));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(sent()).toEqual(['create Kitchen']);
    await comeBack();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(new Set(sent())).toEqual(new Set(['create Kitchen', 'create Garden']));
    mocks.send.mockReset().mockResolvedValue(done);
    await comeBack();
    expect(sent()).toEqual(['create Garden']);
  });

  it('gets the next change at once with a return held back, also if the one before stays stored', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    await waitLong();
    await comeBack();
    await comeBack();
    mocks.send.mockReset().mockResolvedValue(done);
    mocks.storing = Promise.reject(new DOMException('Lost', 'UnknownError'));
    mocks.storing.catch(() => {});
    const remove = vi.spyOn(mocks.stored, 'delete').mockImplementation(() => {
      throw new DOMException('Lost', 'UnknownError');
    });
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent()).toEqual(['create Kitchen', 'create Garden']);
    remove.mockRestore();
    mocks.storing = Promise.resolve();
    // Nor does that return have anything sent again.
    await vi.advanceTimersByTimeAsync(30_000);
    expect(sent()).toEqual(['create Kitchen', 'create Garden']);
  });

  it('gets what waits after a held back return, also if a newer change could not be stored', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    await waitLong();
    await comeBack();
    await comeBack();
    mocks.storing = Promise.reject(new DOMException('Full', 'QuotaExceededError'));
    mocks.storing.catch(() => {});
    await expect(create('3', 'Attic').isPersisted.promise).rejects.toThrow();
    mocks.storing = Promise.resolve();
    expect(status.getSyncStatus().pending).toBe(2);
    expect(sent()).toEqual(['create Kitchen']);
    mocks.send.mockReset().mockResolvedValue(done);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(sent()).toEqual(['create Kitchen', 'create Garden']);
  });

  it('does not try twice when the try itself finds it back, and fails', async () => {
    failing.add('compatibility');
    await waitLong();
    await check();
    failing.clear();
    const unavailable = async () => new Response('{"error":"x"}', { status: 503 });
    sendForReal(unavailable, unavailable, unavailable);
    while (sent().length === 0) await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent()).toEqual(['create Kitchen']);
  });

  describe('while the account is signing out', () => {
    const cutShort = { 'in this page': async () => {}, 'in the next page': load };

    it.each(Object.entries(cutShort))(
      'sends nothing, but does so at once if that is cut short, %s',
      async (_, goOn) => {
        failing.add('compatibility');
        await waitLong();
        await check();
        mocks.send.mockReset().mockResolvedValue(done);
        signOut();
        failing.clear();
        await check();
        await vi.advanceTimersByTimeAsync(5000);
        expect(sent()).toEqual([]);
        expect(mocks.stored.size).toBe(2);

        goOnSignedIn();
        await goOn();
        await vi.advanceTimersByTimeAsync(100);
        expect(sent()).toEqual(['create Kitchen', 'create Garden']);
        await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
      },
    );

    it.each([
      ['before the server is back', true],
      ['after it', false],
    ])('does not repeat a try that fails, when that began %s', async (_, before) => {
      await waitLong();
      const lose = await tryAndLose('compatibility', check);
      if (before) signOut();
      failing.clear();
      await check();
      if (!before) signOut();
      lose();
      await vi.advanceTimersByTimeAsync(5000);
      expect(sent()).toEqual(['create Kitchen']);

      goOnSignedIn();
      await vi.advanceTimersByTimeAsync(100);
      expect(sent()).toEqual(['create Kitchen', 'create Kitchen', 'create Garden']);
    });
  });

  it('tries once when it comes back while the outbox waits, also if that fails', async () => {
    failing.add('compatibility');
    await waitLong();
    await check();
    failing.clear();
    await check();
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent()).toEqual(['create Kitchen']);
  });

  it.each([
    ['a shape', 'shelves', () => ask('shelves')],
    ['the check', 'compatibility', check],
  ])(
    'gets the waiting changes at once although %s had failed and worked again before them',
    async (_, name, askAgain) => {
      vi.spyOn(Math, 'random').mockReturnValue(0);
      failing.add(name);
      await askAgain();
      failing.clear();
      await askAgain();
      mocks.send.mockImplementation(lost);
      failing.add(name);
      ignore(create('1', 'Kitchen'));
      // After tries at 0, 1, 3 and 7 seconds, the next is at 15.
      await vi.advanceTimersByTimeAsync(10_000);
      expect(sent()).toHaveLength(4);
      await askAgain();
      mocks.send.mockReset().mockResolvedValue(done);
      failing.clear();
      await askAgain();
      await vi.advanceTimersByTimeAsync(100);
      expect(sent()).toEqual(['create Kitchen']);
    },
  );

  it.each([
    ['a proxy refuses', () => new errors.ApiError(403, 'Forbidden')],
    ['the server fails on', () => new errors.ApiError(500, '{"error":"x"}', true)],
  ])('hardly hurries a change that %s while it comes and goes', async (_, answer) => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    mocks.send.mockImplementation(() => Promise.reject(answer()));
    ignore(create('1', 'Kitchen'));
    await vi.waitFor(() => expect(sent()).toHaveLength(1));
    for (let second = 0; second < 60; second += 1) {
      if (second % 2 === 0) failing.add('compatibility');
      else failing.delete('compatibility');
      await check();
      await vi.advanceTimersByTimeAsync(1000);
    }
    // Six by itself, and one for each half minute in which the server came back.
    expect(sent().length).toBeLessThanOrEqual(8);
  });

  it.each([
    ['refuses while a shape fails always', () => new errors.ApiError(403, 'Forbidden'), 1],
    ['refuses while a shape fails now and then', () => new errors.ApiError(403, 'Forbidden'), 2],
    ['answers while a shape fails now and then', () => new errors.UnexpectedAnswer(), 2],
  ])('does not hurry a change that a proxy %s', async (_, answer, every) => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    mocks.send.mockImplementation(() => Promise.reject(answer()));
    ignore(create('1', 'Kitchen'));
    await vi.waitFor(() => expect(sent()).toHaveLength(1));
    for (let second = 0; second < 60; second += 1) {
      if (second % every === 0) failing.add('jars');
      else failing.delete('jars');
      await Promise.all([ask('shelves'), ask('jars')]);
      await vi.advanceTimersByTimeAsync(1000);
    }
    // After 0, 1, 3, 7, 15 and 31 seconds, as the outbox does by itself.
    expect(sent()).toHaveLength(6);
  });

  it.each([500, 408, 429])(
    'hardly hurries a change that the server itself answers with a %d',
    async (code) => {
      vi.spyOn(Math, 'random').mockReturnValue(0);
      mocks.send.mockImplementation(() =>
        Promise.reject(new errors.ApiError(code, '{"error":"x"}', true)),
      );
      ignore(create('1', 'Kitchen'));
      await vi.waitFor(() => expect(sent()).toHaveLength(1));
      for (let second = 0; second < 60; second += 1) {
        if (second % 2 === 0) failing.add('jars');
        else failing.delete('jars');
        await ask('jars');
        await vi.advanceTimersByTimeAsync(1000);
      }
      // Six by itself, and one for each half minute in which the shape came back.
      expect(sent().length).toBeLessThanOrEqual(8);
    },
  );

  it('gets nothing from a tab without the outbox', async () => {
    await waitLong();
    mocks.follows = true;
    await load();
    mocks.send.mockReset().mockResolvedValue(done);
    failing.add('compatibility');
    await check();
    failing.clear();
    await check();
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent()).toEqual([]);
    expect(mocks.stored.size).toBe(2);
  });
});

describe('a device that cannot store how a try went', () => {
  const lost = () => Promise.reject(new TypeError('Failed to fetch'));
  const refusal = () => new errors.ApiError(400, '{"error":"x"}', true);
  const failure = () => new DOMException('Full', 'QuotaExceededError');
  /** Whether the server answers the check that follows a proxy's refusal. */
  let isThere = false;
  beforeEach(() => {
    isThere = false;
    const range = { min: API_PROTOCOL_VERSION, max: API_PROTOCOL_VERSION };
    vi.stubGlobal('fetch', async () => (isThere ? new Response(JSON.stringify(range)) : lost()));
  });
  afterEach(() => vi.unstubAllGlobals());
  /** The device takes out nothing from now on, and stores nothing either unless `alone`. */
  function fill(alone = false) {
    const removing = [mocks.stored, mocks.taken].map((map) =>
      vi.spyOn(map, 'delete').mockImplementation(() => {
        throw failure();
      }),
    );
    const taking = vi.spyOn(mocks.taken, 'set').mockImplementation(() => {
      throw failure();
    });
    if (!alone) {
      mocks.storing = Promise.reject(failure());
      mocks.storing.catch(() => {});
    }
    return () => {
      for (const spy of [...removing, taking]) spy.mockRestore();
      mocks.storing = Promise.resolve();
    };
  }
  /** Seconds until `count` have been sent, or null if that takes over five minutes. */
  async function secondsUntil(count: number) {
    for (let second = 0; second <= 300; second += 1) {
      if (sent().length >= count) return second;
      await vi.advanceTimersByTimeAsync(1000);
    }
    return null;
  }
  async function queueTwo() {
    ignore(create('1', 'Kitchen'));
    ignore(create('2', 'Garden'));
    await vi.waitFor(() => expect(mocks.stored.size).toBe(2));
  }

  it.each([
    ['unreachable', () => new TypeError('Failed to fetch')],
    ['failing', () => new errors.ApiError(500, 'No')],
    ['behind a proxy that refuses all', () => new errors.ApiError(403, 'No')],
    ['behind a proxy that blocks this change', () => new errors.ApiError(403, 'No'), true],
  ])(
    'sends a change again after the usual wait, with the server %s',
    async (_, error, there = false) => {
      vi.spyOn(Math, 'random').mockReturnValue(0);
      isThere = there;
      let refuse = () => {};
      mocks.send.mockReturnValueOnce(
        new Promise((_, reject) => {
          refuse = () => reject(error());
        }),
      );
      await queueTwo();
      const empty = fill();
      refuse();
      await vi.advanceTimersByTimeAsync(100);
      empty();
      expect(await secondsUntil(3)).toBe(1);
      expect(sent()).toEqual(['create Kitchen', 'create Kitchen', 'create Garden']);
    },
  );

  it.each([
    ['got through', false, false],
    ['got through', false, true],
    ['was refused', true, false],
    ['was refused', true, true],
  ])(
    'sends the next change at once when it cannot remove one that %s (refused: %s, full: %s)',
    async (_, isRefused, isFull) => {
      let answer = () => {};
      mocks.send.mockReturnValueOnce(
        new Promise((resolve, reject) => {
          answer = () => (isRefused ? reject(refusal()) : resolve(done));
        }),
      );
      await queueTwo();
      const empty = fill(!isFull);
      answer();
      await vi.advanceTimersByTimeAsync(100);
      empty();
      expect(await secondsUntil(2)).toBe(0);
      expect(sent()).toEqual(['create Kitchen', 'create Garden']);
      expect(status.getSyncStatus().pending).toBe(0);
    },
  );

  describe.each([
    ['leaving', signOut],
    ['counted', countAgain],
  ])('while its account is %s', (_, begin) => {
    it.each([
      ['failed', () => lost()],
      ['got through', async () => done],
      ['was refused', () => Promise.reject(refusal())],
    ])('sends nothing after a try that %s, and all at once if it stays', async (how, answered) => {
      let answer = () => {};
      mocks.send.mockReturnValueOnce(
        new Promise((resolve) => {
          answer = () => resolve(answered());
        }),
      );
      await queueTwo();
      begin();
      const empty = fill();
      answer();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(sent()).toEqual(['create Kitchen']);
      empty();
      goOnSignedIn();
      await vi.advanceTimersByTimeAsync(100);
      expect(sent().slice(1)).toEqual(
        how === 'failed' ? ['create Kitchen', 'create Garden'] : ['create Garden'],
      );
    });

    it('never sends or stores again what was deleted meanwhile', async () => {
      let answer = () => {};
      mocks.send.mockReturnValueOnce(
        new Promise((_, reject) => {
          answer = () => reject(new TypeError('Failed to fetch'));
        }),
      );
      await queueTwo();
      begin();
      mocks.stored.clear();
      mocks.onDeleted();
      answer();
      await vi.advanceTimersByTimeAsync(1000);
      goOnSignedIn();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(sent()).toEqual(['create Kitchen']);
      expect(mocks.stored.size).toBe(0);
    });
  });

  const failing = () => mocks.send.mockReset().mockImplementation(lost);
  const warnings = () =>
    vi.mocked(console.warn).mock.calls.filter(([text]) => String(text).startsWith('The device'));
  const finishedIds = async () => {
    const { finishedWrites } = await import('./finishedWrites');
    return finishedWrites('dial-outbox-user-1');
  };
  /** Two changes: the first gets through, and the server is away for the second. Returns the first. */
  async function keepFirst() {
    mocks.send.mockImplementation(lost).mockResolvedValueOnce(done);
    const first = create('1', 'Kitchen');
    ignore(first);
    ignore(create('2', 'Garden'));
    await vi.waitFor(() => expect(mocks.stored.size).toBe(2));
    return first.id;
  }

  it('waits longer after each try for as long as it is full, and warns once', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    failing();
    await queueTwo();
    fill();
    mocks.send.mockClear();
    vi.mocked(console.warn).mockClear();
    await vi.advanceTimersByTimeAsync(60_000);
    // At 1, 3, 7, 15 and 31 seconds.
    expect(sent().length).toBeGreaterThan(3);
    expect(sent().length).toBeLessThanOrEqual(5);
    await vi.advanceTimersByTimeAsync(540_000);
    expect(sent().length).toBeLessThanOrEqual(14);
    expect(warnings()).toHaveLength(1);
  });

  it('tries to remove what is done with longer waits, warns once, and stops after that', async () => {
    const empty = fill(true);
    const removing = vi.mocked(mocks.stored.delete);
    vi.mocked(console.warn).mockClear();
    ignore(create('1', 'Kitchen'));
    await vi.waitFor(() => expect(status.getSyncStatus().pending).toBe(0));
    await vi.advanceTimersByTimeAsync(100);
    removing.mockClear();
    await vi.advanceTimersByTimeAsync(600_000);
    // At 1, 3, 7, 15, 31 and 63 seconds, and each minute after that.
    expect(removing.mock.calls.length).toBeGreaterThan(8);
    expect(removing.mock.calls.length).toBeLessThanOrEqual(16);
    expect(warnings()).toHaveLength(1);
    expect(mocks.stored.size).toBe(1);
    empty();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mocks.stored.size).toBe(0);
    expect(await finishedIds()).toEqual(new Set());
    const later = vi.spyOn(mocks.stored, 'delete');
    await vi.advanceTimersByTimeAsync(600_000);
    expect(later).not.toHaveBeenCalled();
    expect(sent()).toEqual(['create Kitchen']);
  });

  it('does not bring back a change that another tab has sent, without Web Locks', async () => {
    const locks = Object.getOwnPropertyDescriptor(navigator, 'locks') ?? {};
    Reflect.deleteProperty(navigator, 'locks');
    let tell = (_message: object) => {};
    vi.stubGlobal(
      'BroadcastChannel',
      class {
        addEventListener(_type: string, listener: (event: { data: object }) => void) {
          tell = (data) => listener({ data });
        }
        postMessage() {}
        close() {}
      },
    );
    try {
      await load();
      await vi.advanceTimersByTimeAsync(15_000);
      expect(status.getSyncStatus().sharedTab).toBe(false);
      let fail = () => {};
      mocks.send.mockReset().mockReturnValue(
        new Promise((_, reject) => {
          fail = () => reject(new TypeError('Failed to fetch'));
        }),
      );
      ignore(create('1', 'Kitchen'));
      await vi.waitFor(() => expect(sent()).toEqual(['create Kitchen']));
      expect(mocks.stored.size).toBe(1);
      tell({ type: 'leadership-claim', tabId: '', timestamp: Date.now() });
      expect(status.getSyncStatus().sharedTab).toBe(true);
      // The other tab sends it, and takes it out.
      mocks.stored.clear();
      fail();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(mocks.stored.size).toBe(0);
      expect(sent()).toEqual(['create Kitchen']);
    } finally {
      Object.defineProperty(navigator, 'locks', locks);
    }
  });

  it('does not count what is done as unsent, here or for another tab', async () => {
    fill(true);
    const id = await keepFirst();
    await vi.waitFor(() => expect(status.getSyncStatus().pending).toBe(1));
    await vi.advanceTimersByTimeAsync(100);
    expect(mocks.stored.size).toBe(2);
    expect([...mocks.finished]).toEqual([`${FINISHED_LOCK}${id}`]);
    expect(await finishedIds()).toEqual(new Set([id]));
    // The next page sends it again, so there it waits.
    await load();
    expect(await finishedIds()).toEqual(new Set());
    expect(status.getSyncStatus().pending).toBe(2);
  });

  it.each([
    ['leaving', signOut],
    ['counted', countAgain],
  ])(
    'leaves its storage alone while its account is %s, and goes on if it stays',
    async (_, begin) => {
      const empty = fill(true);
      await keepFirst();
      await vi.advanceTimersByTimeAsync(100);
      begin();
      empty();
      const removing = vi.spyOn(mocks.stored, 'delete');
      mocks.asked.mockClear();
      mocks.send.mockClear();
      await vi.advanceTimersByTimeAsync(300_000);
      expect(removing).not.toHaveBeenCalled();
      expect(mocks.asked).not.toHaveBeenCalled();
      expect(sent()).toEqual([]);
      expect(mocks.stored.size).toBe(2);
      goOnSignedIn();
      await vi.advanceTimersByTimeAsync(100);
      expect(mocks.stored.size).toBe(1);
      expect(sent()).toEqual(['create Garden']);
    },
  );

  it('gives up on what is done once the sign-out has deleted the outbox', async () => {
    const empty = fill(true);
    await keepFirst();
    await vi.advanceTimersByTimeAsync(100);
    signOut();
    empty();
    mocks.stored.clear();
    mocks.onDeleted();
    expect(await finishedIds()).toEqual(new Set());
    goOnSignedIn();
    await vi.advanceTimersByTimeAsync(1000);
    // What is changed from then on is stored in the new outbox, sent, and leaves it.
    const removing = vi.spyOn(mocks.stored, 'delete');
    mocks.send.mockReset().mockResolvedValue(done);
    const attic = create('3', 'Attic');
    ignore(attic);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(sent()).toEqual(['create Attic']);
    expect(new Set(removing.mock.calls.map(([key]) => key))).toEqual(new Set([`tx:${attic.id}`]));
    expect(mocks.stored.size).toBe(0);
  });

  it('keeps a write whole that the server has a part of, behind one that is still stored', async () => {
    mocks.rows = { shelves: [] };
    await load();
    const empty = fill(true);
    mocks.send
      .mockImplementation(lost)
      .mockResolvedValueOnce({ txid: 7 })
      .mockResolvedValueOnce({ txid: 8 });
    ignore(create('1', 'Kitchen'));
    ignore(
      collections.write(() => {
        made.shelves.insert(sampleShelf('2', 'Garden'));
        made.shelves.insert(sampleShelf('3', 'Attic'));
      }),
    );
    // The first streams, or the next would wait for it.
    await vi.advanceTimersByTimeAsync(31_000);
    expect(sent().slice(0, 3)).toEqual(['create Kitchen', 'create Garden', 'create Attic']);
    expect(names().sort()).toEqual(['Attic', 'Garden', 'Kitchen']);
    empty();
    mocks.send.mockReset().mockResolvedValue(done);
    await load();
    await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
    expect(sent()).toEqual(['create Kitchen', 'create Garden', 'create Attic']);
  });

  it.each([
    ['behind one that is still stored', true],
    ['by itself', false],
  ])('stores what is left of a half sent write once it can, %s', async (_, isBehind) => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    let answer = () => {};
    mocks.send.mockImplementation(lost);
    if (isBehind) mocks.send.mockResolvedValueOnce(done);
    mocks.send.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = () => resolve({ txid: 7 });
        }),
    );
    const older = fill(true);
    if (!isBehind) older();
    if (isBehind) ignore(create('1', 'Kitchen'));
    ignore(
      collections.write(() => {
        made.shelves.insert(sampleShelf('2', 'Garden'));
        made.shelves.insert(sampleShelf('3', 'Attic'));
      }),
    );
    await vi.waitFor(() => expect(sent()).toContain('create Garden'));
    const empty = isBehind ? older : fill();
    answer();
    await vi.waitFor(() => expect(sent()).toContain('create Attic'));
    await vi.advanceTimersByTimeAsync(100);
    empty();
    // Without a connection there is no next try.
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await vi.advanceTimersByTimeAsync(5000);
    vi.restoreAllMocks();
    mocks.send.mockReset().mockResolvedValue(done);
    await load();
    await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
    expect(sent()).toEqual(['create Attic']);
  });

  it('shows no refused value in a later change once it can store that', async () => {
    const { id } = sampleShelf('1', '');
    mocks.rows = { shelves: [sampleShelf('1', 'Old')] };
    await load();
    const change = (changes: object) =>
      ignore(
        collections.write(() =>
          made.shelves.update(id, (shelf) => void Object.assign(shelf, changes)),
        ),
      );
    let refuse = () => {};
    mocks.send
      .mockImplementation(lost)
      .mockResolvedValueOnce(done)
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            refuse = () => reject(refusal());
          }),
      );
    const empty = fill(true);
    ignore(create('2', 'Garden'));
    change({ name: 'Refused' });
    change({ label: 'Top' });
    await vi.waitFor(() => expect(mocks.stored.size).toBe(3));
    await vi.waitFor(() => expect(sent()).toHaveLength(2));
    refuse();
    await vi.waitFor(() => expect(sent()).toHaveLength(3));
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    empty();
    await vi.advanceTimersByTimeAsync(5000);
    expect(mocks.stored.size).toBe(1);
    vi.restoreAllMocks();
    mocks.send.mockReset().mockReturnValue(new Promise(() => {}));
    await load();
    expect(made.shelves.get(id)).toMatchObject({ name: 'Old', label: 'Top' });
  });

  it('stores after a sign-out that is called off what it could not before', async () => {
    const { id } = sampleShelf('1', '');
    mocks.rows = { shelves: [sampleShelf('1', 'Old')] };
    await load();
    let refuse = () => {};
    mocks.send.mockImplementation(lost).mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          refuse = () => reject(refusal());
        }),
    );
    for (const changes of [{ name: 'Refused' }, { label: 'Top' }])
      ignore(
        collections.write(() =>
          made.shelves.update(id, (shelf) => void Object.assign(shelf, changes)),
        ),
      );
    await vi.waitFor(() => expect(mocks.stored.size).toBe(2));
    const empty = fill();
    refuse();
    await vi.waitFor(() => expect(sent()).toHaveLength(2));
    await vi.advanceTimersByTimeAsync(100);
    signOut();
    empty();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(mocks.stored.size).toBe(2);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    goOnSignedIn();
    await vi.advanceTimersByTimeAsync(5000);
    expect(mocks.stored.size).toBe(1);
    vi.restoreAllMocks();
    mocks.send.mockReset().mockReturnValue(new Promise(() => {}));
    await load();
    expect(made.shelves.get(id)).toMatchObject({ name: 'Old', label: 'Top' });
  });

  it('is not blamed for an outbox that a sign-out has deleted', async () => {
    let answer = () => {};
    mocks.send.mockReturnValueOnce(
      new Promise((_, reject) => {
        answer = () => reject(new TypeError('Failed to fetch'));
      }),
    );
    await queueTwo();
    signOut();
    mocks.onDeleted();
    fill();
    vi.mocked(console.warn).mockClear();
    answer();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(warnings()).toEqual([]);
  });

  describe('and what the server has after the next start', () => {
    const { id } = sampleShelf('1', '');
    /** The server's shelves, by last write wins. A create that finds its row leaves it as it is. */
    const rows = new Map<string, string>();
    const server = async (what: string, body?: { name?: string }) => {
      const [verb, target = ''] = what.split(' ');
      if (verb === 'create' && !rows.has(id)) rows.set(id, body?.name ?? '');
      if (verb === 'delete') rows.delete(target);
      if (verb === 'update') {
        if (!rows.has(target)) throw new errors.ApiError(404, '{"error":"x"}', true);
        rows.set(target, body?.name ?? '');
      }
      return done;
    };
    const rename = (name: string) => () =>
      ignore(
        collections.write(() =>
          made.shelves.update(id, (shelf) => {
            shelf.name = name;
          }),
        ),
      );
    const remove = () => ignore(collections.write(() => made.shelves.delete(id)));
    const make = (name: string) => () => ignore(create('1', name));

    /**
     * The device is full as the first change gets through, and has room again as the second is sent,
     * when something wakes the outbox, by itself later, or only once the page has closed.
     */
    async function run(
      when: string,
      { exists = true, first = () => {}, second = () => {}, theirs = () => {} },
    ) {
      rows.clear();
      if (exists) rows.set(id, 'Old');
      mocks.rows = { shelves: exists ? [sampleShelf('1', 'Old')] : [] };
      await load();
      let go = () => {};
      const going = new Promise<void>((resolve) => {
        go = resolve;
      });
      mocks.send.mockReset().mockImplementation(server);
      mocks.send.mockImplementationOnce(async (what: string, body: object) => {
        await going;
        return server(what, body);
      });
      first();
      second();
      await vi.waitFor(() => expect(mocks.stored.size).toBe(status.getSyncStatus().pending));
      const empty = fill();
      if (when === 'as the second is sent')
        mocks.send.mockImplementationOnce(async (what: string, body: object) => {
          empty();
          return server(what, body);
        });
      go();
      await vi.advanceTimersByTimeAsync(1000);
      theirs();
      if (when === 'before something wakes the outbox') {
        empty();
        window.dispatchEvent(new Event('online'));
      }
      if (when === 'later') empty();
      await vi.advanceTimersByTimeAsync(when === 'later' ? 60_000 : 5000);
      empty();
      mocks.send.mockClear();
      await load();
      await vi.advanceTimersByTimeAsync(1000);
      expect(mocks.stored.size).toBe(0);
      return Object.fromEntries(rows);
    }

    describe.each([
      'as the second is sent',
      'before something wakes the outbox',
      'later',
      'only for the next page',
    ])('with room again %s', (when) => {
      it('is the newer of two edits', async () => {
        const newer = rename('Second');
        const edits = { first: rename('First'), second: () => newer() };
        expect(await run(when, edits)).toEqual({ [id]: 'Second' });
      });

      it('is nothing of what was made and then deleted', async () => {
        const changes = { exists: false, first: make('New'), second: () => remove() };
        expect(await run(when, changes)).toEqual({});
      });

      it('is what was made anew after it was deleted', async () => {
        const again = make('Again');
        expect(await run(when, { first: remove, second: () => again() })).toEqual({
          [id]: 'Again',
        });
      });
    });

    describe.each(['before something wakes the outbox', 'later'])('with room again %s', (when) => {
      it('is a newer edit of another device', async () => {
        const theirs = () => rows.set(id, 'Theirs');
        expect(await run(when, { first: rename('First'), theirs })).toEqual({ [id]: 'Theirs' });
      });

      it('is nothing of what another device deleted', async () => {
        const theirs = () => rows.delete(id);
        expect(await run(when, { exists: false, first: make('New'), theirs })).toEqual({});
      });
    });

    it('is the older edit over another device’s if there was no room until then: a known limit', async () => {
      const theirs = () => rows.set(id, 'Theirs');
      const after = await run('only for the next page', { first: rename('First'), theirs });
      expect(after).toEqual({ [id]: 'First' });
    });

    it('is the newer edit when another tab takes the outbox over', async () => {
      rows.clear();
      rows.set(id, 'Old');
      mocks.rows = { shelves: [sampleShelf('1', 'Old')] };
      await load();
      mocks.send.mockReset().mockImplementation(server);
      const empty = fill(true);
      rename('First')();
      rename('Second')();
      await vi.waitFor(() => expect(rows.get(id)).toBe('Second'));
      await vi.advanceTimersByTimeAsync(100);
      expect(mocks.stored.size).toBe(2);
      mocks.follows = true;
      await load();
      expect(await finishedIds()).toEqual(new Set());
      empty();
      mocks.send.mockClear();
      mocks.handOver();
      await vi.advanceTimersByTimeAsync(RELOAD_MS + 1000);
      expect(mocks.send.mock.calls.map(([, body]) => body.name)).toEqual(['First', 'Second']);
      expect(Object.fromEntries(rows)).toEqual({ [id]: 'Second' });
      expect(mocks.stored.size).toBe(0);
    });
  });
});

describe('while its account is signing out, the outbox', () => {
  const lost = () => Promise.reject(new TypeError('Failed to fetch'));
  const online = () => window.dispatchEvent(new Event('online'));
  const retries = () =>
    [...mocks.stored.values()].map((value) => Number(JSON.parse(value).retryCount));
  const closing = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  /** Has the next change wait for its answer, which the returned function gives. */
  function answerLater() {
    let answer = () => {};
    mocks.send.mockReturnValueOnce(
      new Promise<TxidResponse>((resolve) => {
        answer = () => resolve(done);
      }),
    );
    return () => answer();
  }
  /** One write of several shelves, each a request of its own. */
  const createAll = (...all: string[]) =>
    collections.write(() => {
      for (const [index, name] of all.entries())
        made.shelves.insert(sampleShelf(String(index + 1), name));
    });
  /** Two changes, the first of which has failed so often that the next try is far off. */
  async function waitLong() {
    mocks.send.mockImplementation(lost);
    ignore(create('1', 'Kitchen'));
    ignore(create('2', 'Garden'));
    await vi.waitFor(() => expect(mocks.stored.size).toBe(2));
    await vi.advanceTimersByTimeAsync(90_000);
    const tries = sent().length;
    while (sent().length === tries) await vi.advanceTimersByTimeAsync(1000);
    mocks.send.mockReset().mockResolvedValue(done);
  }
  /** What waited is as it was: on the screen, in the outbox, and neither failed nor reported. */
  function expectUnharmed(failures: number[]) {
    expect(names().sort()).toEqual(['Garden', 'Kitchen']);
    expect(retries()).toEqual(failures);
    expect(status.getSyncStatus()).toMatchObject({ pending: 2, blocked: null });
    expect(mocks.toast).not.toHaveBeenCalled();
  }
  async function expectSentAtOnce() {
    goOnSignedIn();
    await vi.advanceTimersByTimeAsync(100);
    expect(sent()).toEqual(['create Kitchen', 'create Garden']);
    await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
    expect(mocks.toast).not.toHaveBeenCalled();
  }

  it('does not send at its own next try, and does so at once if the account stays', async () => {
    await waitLong();
    const failures = retries();
    signOut();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sent()).toEqual([]);
    expectUnharmed(failures);
    await expectSentAtOnce();
  });

  it('does not wait for its next try if the account stays', async () => {
    await waitLong();
    signOut();
    await vi.advanceTimersByTimeAsync(100);
    await expectSentAtOnce();
  });

  it('does not send as the device has a connection again', async () => {
    await waitLong();
    const failures = retries();
    signOut();
    online();
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent()).toEqual([]);
    expectUnharmed(failures);
    await expectSentAtOnce();
  });

  it('does not send the next change once the one on its way is through', async () => {
    const answer = answerLater();
    ignore(create('1', 'Kitchen'));
    ignore(create('2', 'Garden'));
    await vi.waitFor(() => expect(sent()).toEqual(['create Kitchen']));
    await vi.waitFor(() => expect(mocks.stored.size).toBe(2));
    signOut();
    answer();
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent()).toEqual(['create Kitchen']);
    await expectSentAtOnce();
  });

  it('does not send the rest of a write once its first change is through', async () => {
    const answer = answerLater();
    ignore(createAll('Kitchen', 'Garden'));
    await vi.waitFor(() => expect(sent()).toEqual(['create Kitchen']));
    signOut();
    answer();
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent()).toEqual(['create Kitchen']);
    expect(retries()).toEqual([0]);
    // And not the first again, which could go over something newer by now.
    await expectSentAtOnce();
  });

  describe('with a server that is slow to say whether it is compatible', () => {
    let checked = () => {};
    const left = vi.fn();
    beforeEach(() => {
      left.mockReset();
      vi.stubGlobal('fetch', async (url: string) => {
        if (!url.endsWith('/compatibility')) {
          left();
          return new Response('{}');
        }
        await new Promise<void>((resolve) => {
          checked = resolve;
        });
        return new Response(
          JSON.stringify({ min: API_PROTOCOL_VERSION, max: API_PROTOCOL_VERSION }),
        );
      });
      mocks.send.mockImplementation(async () => {
        await compatibility.sendChange('https://dial.example/api/bar', { method: 'PATCH' });
        return done;
      });
    });
    afterEach(() => vi.unstubAllGlobals());

    it('does not send a change that was waiting for that', async () => {
      ignore(create('1', 'Kitchen'));
      await vi.waitFor(() => expect(sent()).toEqual(['create Kitchen']));
      signOut();
      checked();
      await vi.advanceTimersByTimeAsync(5000);
      expect(left).not.toHaveBeenCalled();
      expect(retries()).toEqual([0]);
      expect(names()).toEqual(['Kitchen']);
      goOnSignedIn();
      await vi.advanceTimersByTimeAsync(100);
      expect(left).toHaveBeenCalledOnce();
      await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
      expect(mocks.toast).not.toHaveBeenCalled();
    });
  });

  it('waits too while the changes are counted again, and goes on if that stops it', async () => {
    await waitLong();
    countAgain();
    online();
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent()).toEqual([]);
    await expectSentAtOnce();
  });

  it('says when this tab can save no more, once what it was saving is stored', async () => {
    expect(mocks.saving).toBe(true);
    let store = () => {};
    mocks.storing = new Promise<void>((resolve) => {
      store = resolve;
    });
    mocks.send.mockImplementation(lost);
    ignore(create('1', 'Kitchen'));
    countAgain();
    await vi.advanceTimersByTimeAsync(100);
    expect(mocks.saving).toBe(true);
    store();
    await vi.waitFor(() => expect(mocks.saving).toBe(false));
    expect(mocks.stored.size).toBe(1);
    goOnSignedIn();
    await vi.waitFor(() => expect(mocks.saving).toBe(true));
  });

  it('lets a tab without it send the change it is at, for the count, but not once it leaves', async () => {
    mocks.follows = true;
    await load();
    const answer = answerLater();
    ignore(createAll('Kitchen', 'Garden', 'Attic'));
    await vi.waitFor(() => expect(sent()).toEqual(['create Kitchen']));
    countAgain();
    const answerNext = answerLater();
    answer();
    await vi.waitFor(() => expect(sent()).toEqual(['create Kitchen', 'create Garden']));
    expect(mocks.saving).toBe(true);
    signOut();
    answerNext();
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent()).toEqual(['create Kitchen', 'create Garden']);
    // Nothing is left that its user has not agreed to lose, so the page may go without a question.
    expect(closing()).toBe(false);
    goOnSignedIn();
    await vi.waitFor(() =>
      expect(sent()).toEqual(['create Kitchen', 'create Garden', 'create Attic']),
    );
    await vi.waitFor(() => expect(status.getSyncStatus().pending).toBe(0));
    expect(mocks.toast).not.toHaveBeenCalled();
  });

  it('does not go round when this tab gets it while a change is held that it sent directly', async () => {
    mocks.follows = true;
    await load();
    mocks.send.mockImplementationOnce(async () => {
      mocks.handOver();
      await vi.advanceTimersByTimeAsync(RELOAD_MS);
      countAgain();
      throw new marks.ChangeHeldError();
    });
    ignore(create('1', 'Kitchen'));
    await vi.waitFor(() => expect(status.getSyncStatus().sharedTab).toBe(false));
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent()).toEqual(['create Kitchen']);
    goOnSignedIn();
    await vi.waitFor(() => expect(sent()).toEqual(['create Kitchen', 'create Kitchen']));
    await vi.waitFor(() => expect(status.getSyncStatus().pending).toBe(0));
  });

  it('never sends what the sign-out deleted, also if the account signs in again', async () => {
    await waitLong();
    signOut();
    mocks.stored.clear();
    mocks.onDeleted();
    goOnSignedIn();
    online();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sent()).toEqual([]);
    expect(mocks.toast).not.toHaveBeenCalled();
    expect(closing()).toBe(false);
    // What is changed from then on is stored and sent, before the page loads again.
    ignore(create('3', 'Attic'));
    await collections.waitForPendingWritesStored();
    await vi.waitFor(() => expect(sent()).toEqual(['create Attic']));
    await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
  });

  it.each([
    ['with', false],
    ['without', true],
  ])(
    'never sends what its own sign-out deleted, in a tab %s the outbox that is stuck since',
    async (_, follows) => {
      mocks.follows = follows;
      await load();
      const answer = answerLater();
      ignore(createAll('Kitchen', 'Garden'));
      await vi.waitFor(() => expect(sent()).toEqual(['create Kitchen']));
      signOut();
      answer();
      await vi.advanceTimersByTimeAsync(100);
      await mocks.clear(async () => true);
      // The account signs in again without waiting for this page to go.
      goOnSignedIn();
      online();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(sent()).toEqual(['create Kitchen']);
      expect(mocks.toast).not.toHaveBeenCalled();
      expect(closing()).toBe(false);
    },
  );

  it('never stores again what was deleted as it was on its way, whatever comes of that', async () => {
    let lose = () => {};
    mocks.send.mockReturnValueOnce(Promise.resolve(done)).mockReturnValueOnce(
      new Promise((_, reject) => {
        lose = () => reject(new TypeError('Failed to fetch'));
      }),
    );
    ignore(createAll('Kitchen', 'Garden'));
    await vi.waitFor(() => expect(sent()).toEqual(['create Kitchen', 'create Garden']));
    signOut();
    mocks.stored.clear();
    mocks.onDeleted();
    goOnSignedIn();
    lose();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sent()).toEqual(['create Kitchen', 'create Garden']);
    expect(mocks.stored.size).toBe(0);
    expect(status.getSyncStatus().pending).toBe(0);
    expect(mocks.toast).not.toHaveBeenCalled();
  });
});

describe('an outbox that could not be read', () => {
  const connect = () => window.dispatchEvent(new Event('online'));
  const comeBack = () => document.dispatchEvent(new Event('visibilitychange'));
  /** The server answers the check again, after it had not. */
  const serverBack = async () => {
    const range = { min: API_PROTOCOL_VERSION, max: API_PROTOCOL_VERSION };
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockResolvedValueOnce(new Response(JSON.stringify(range))),
    );
    await compatibility.checkCompatibility(true).catch(() => {});
    await compatibility.checkCompatibility(true);
    vi.unstubAllGlobals();
  };

  /** Opens the page over a write that an earlier one could not send, and cannot read it. */
  async function open() {
    mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
    ignore(create('1', 'Kitchen'));
    await vi.waitFor(() => expect(mocks.stored.size).toBe(1));
    unreadable();
    await load();
    mocks.send.mockReset().mockResolvedValue(done);
    mocks.read.mockClear();
    expect(names()).toEqual([]);
  }

  it.each([
    ['the connection returns', connect],
    ['the app comes back', comeBack],
    ['the server is back', serverBack],
  ])('is read again when %s, and what it holds is sent', async (_, happen) => {
    await open();
    mocks.reading = Promise.resolve();
    happen();
    await vi.waitFor(() => expect(sent()).toEqual(['create Kitchen']));
    await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
    await vi.waitFor(() => expect(status.getSyncStatus().pending).toBe(0));
    expect(mocks.read).toHaveBeenCalledOnce();
    // Only one that failed.
    comeBack();
    await vi.advanceTimersByTimeAsync(1000);
    expect(mocks.read).toHaveBeenCalledOnce();
    expect(mocks.toast).not.toHaveBeenCalled();
  });

  it('is read again each time until that works', async () => {
    await open();
    comeBack();
    await vi.advanceTimersByTimeAsync(10);
    expect(mocks.read).toHaveBeenCalledOnce();
    expect(sent()).toEqual([]);
    mocks.reading = Promise.resolve();
    comeBack();
    await vi.waitFor(() => expect(sent()).toEqual(['create Kitchen']));
  });

  it('is not read again for the taken changes alone, since it is being sent by then', async () => {
    mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
    ignore(create('1', 'Kitchen'));
    await vi.waitFor(() => expect(mocks.stored.size).toBe(1));
    // Nothing is kept as taken without a database for the rows.
    mocks.rows = {};
    mocks.readingTaken = Promise.reject(new DOMException('Unreadable', 'UnknownError'));
    mocks.readingTaken.catch(() => {});
    let answer = (_: TxidResponse) => {};
    mocks.send.mockReset().mockImplementation(
      () =>
        new Promise<TxidResponse>((resolve) => {
          answer = resolve;
        }),
    );
    await load();
    await vi.waitFor(() => expect(sent()).toEqual(['create Kitchen']));
    mocks.read.mockClear();
    mocks.readingTaken = Promise.resolve();
    comeBack();
    answer(done);
    // Goes after what was read, so the reading is done.
    mocks.send.mockResolvedValue(done);
    await create('2', 'Garden').isPersisted.promise;
    expect(sent()).toEqual(['create Kitchen', 'create Garden']);
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.toast).not.toHaveBeenCalled();
  });

  it('is read once for a return and a write at the same time, which goes after it', async () => {
    await open();
    let finish = () => {};
    mocks.reading = new Promise<void>((resolve) => {
      finish = resolve;
    });
    connect();
    comeBack();
    ignore(create('2', 'Garden'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent()).toEqual([]);
    finish();
    await vi.waitFor(() => expect(sent()).toEqual(['create Kitchen', 'create Garden']));
    expect(mocks.read).toHaveBeenCalledOnce();
    expect(mocks.toast).not.toHaveBeenCalled();
  });
});

it('is not offline when the server itself turns a write down', async () => {
  mocks.send.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  const refused = create('1', 'Kitchen');
  ignore(refused);
  await vi.waitFor(() => expect(status.getSyncStatus().offline).toBe(true));
  mocks.send.mockRejectedValueOnce(new errors.ApiError(404, '{"error":"x"}', true));
  await vi.advanceTimersByTimeAsync(10_000);
  await expect(refused.isPersisted.promise).rejects.toThrow('deleted');
  expect(status.getSyncStatus().offline).toBe(false);
});

it('sends the changes of one write in the order they were made', async () => {
  ignore(
    collections.write(() => {
      made.shelves.insert(sampleShelf('2', 'Garden'));
      made.shelves.insert(sampleShelf('3', 'Attic'));
    }),
  );
  await vi.waitFor(() => expect(sent()).toEqual(['create Garden', 'create Attic']));
});

it('is done with a write once the server has it, not once it streams back', async () => {
  mocks.send.mockResolvedValue({ txid: 7 });
  ignore(create('1', 'Kitchen'));
  await vi.waitFor(() => expect(status.getSyncStatus().pending).toBe(0));
  await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
  // Still shown until the stream takes over.
  expect(names()).toEqual(['Kitchen']);
  // A page that closes meanwhile must not send it again, over somebody's newer edit.
  await load();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(sent()).toEqual(['create Kitchen']);
});

it('goes on showing what the server has for as long as nothing streams it back', async () => {
  mocks.send.mockResolvedValue({ txid: 7 });
  const written = create('1', 'Kitchen');
  await vi.advanceTimersByTimeAsync(40_000);
  await written.isPersisted.promise;
  expect(names()).toEqual(['Kitchen']);
  // Also once a later change to it is refused, which undoes only that one.
  mocks.send.mockRejectedValue(new errors.ApiError(400, '{"error":"x"}', true));
  ignore(
    collections.write(() =>
      made.shelves.update(sampleShelf('1', '').id, (shelf) => {
        shelf.name = 'Pantry';
      }),
    ),
  );
  expect(names()).toEqual(['Pantry']);
  await vi.waitFor(() => expect(mocks.toast).toHaveBeenCalled());
  await vi.waitFor(() => expect(names()).toEqual(['Kitchen']));
});

const beans = '019bd4c0-0000-7000-8000-0000000000a1';
const jar = {
  id: beans,
  name: 'Beans',
  grams: 250,
  unit: 'g' as const,
  size: 500,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('a newer change to another field of a row', () => {
  const id = sampleShelf('1', '').id;
  const change = (changes: { name?: string; label?: string }) =>
    ignore(
      collections.write(() =>
        made.shelves.update(id, (shelf) => void Object.assign(shelf, changes)),
      ),
    );
  const shown = () => {
    const shelf = made.shelves.get(id);
    return { name: shelf?.name, label: shelf?.label };
  };
  const loadWithRow = async () => {
    mocks.rows = { shelves: [sampleShelf('1', 'Kitchen')] };
    await load();
    await vi.waitFor(() => expect(shown().name).toBeDefined());
  };

  /** Another tab renamed it and could not send that; this one takes over as it changes the icon. */
  async function takeOverWith(changes: Parameters<typeof change>[0]) {
    mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
    await loadWithRow();
    change({ name: 'Pantry' });
    await vi.waitFor(() => expect(mocks.stored.size).toBe(1));
    mocks.follows = true;
    await loadWithRow();
    expect(shown().name).toBe('Kitchen');
    mocks.handOver();
    await vi.advanceTimersByTimeAsync(RELOAD_MS / 10);
    change(changes);
    await vi.waitFor(() => expect(mocks.stored.size).toBe(2));
  }

  it('does not hide an older one that waits, also after a reload', async () => {
    await takeOverWith({ label: 'oak' });
    expect(shown()).toEqual({ name: 'Pantry', label: 'oak' });
    await loadWithRow();
    expect(shown()).toEqual({ name: 'Pantry', label: 'oak' });
  });

  it('stands where both changed the same field', async () => {
    await takeOverWith({ name: 'Larder', label: 'oak' });
    expect(shown()).toEqual({ name: 'Larder', label: 'oak' });
  });

  it('does not send an older one again that the server refuses', async () => {
    await takeOverWith({ label: 'oak' });
    mocks.send.mockReset().mockImplementation(async (_what: string, body: object) => {
      if ('name' in body) throw new errors.ApiError(400, '{"error":"x"}', true);
      return done;
    });
    await vi.advanceTimersByTimeAsync(60_000);
    await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
    expect(mocks.send.mock.calls.map(([, body]) => body)).toEqual([
      { name: 'Pantry' },
      { label: 'oak' },
    ]);
  });

  it('is sent with its own values of the fields that travel with it', async () => {
    mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
    const loadJar = async () => {
      mocks.rows = { jars: [jar] };
      await load();
      await vi.waitFor(() => expect(made.jars.get(beans)).toBeDefined());
    };
    const edit = (changes: object) =>
      ignore(
        collections.write(() =>
          made.jars.update(beans, (draft) => void Object.assign(draft, changes)),
        ),
      );
    await loadJar();
    edit({ name: 'Decaf', unit: 'oz', size: 16 });
    await vi.waitFor(() => expect(mocks.stored.size).toBe(1));
    mocks.follows = true;
    await loadJar();
    mocks.handOver();
    await vi.advanceTimersByTimeAsync(RELOAD_MS / 10);
    edit({ size: 1000 });
    await vi.waitFor(() => expect(mocks.stored.size).toBe(2));
    const shownNow = { name: 'Decaf', unit: 'g', size: 1000 };
    expect(made.jars.get(beans)).toMatchObject(shownNow);

    mocks.send.mockReset().mockResolvedValue(done);
    await vi.advanceTimersByTimeAsync(60_000);
    await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
    expect(mocks.send.mock.calls.at(-1)?.at(-1)).toEqual({ unit: 'g', size: 1000 });
  });

  it('does not hide one that the server has taken', async () => {
    // Made in a tab that had not seen the other's.
    mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
    await loadWithRow();
    change({ label: 'oak' });
    await vi.waitFor(() => expect(mocks.stored.size).toBe(1));
    const waiting = [...mocks.stored];
    mocks.stored.clear();
    mocks.send.mockReset().mockResolvedValue({ txid: 7 });
    await loadWithRow();
    change({ name: 'Pantry' });
    await vi.waitFor(() => expect(mocks.taken.size).toBe(1));
    for (const [key, value] of waiting) mocks.stored.set(key, value);
    mocks.send.mockReset().mockRejectedValue(new TypeError('Failed to fetch'));
    await loadWithRow();
    expect(shown()).toEqual({ name: 'Pantry', label: 'oak' });
  });
});

describe('changes to one row', () => {
  const id = sampleShelf('1', '').id;
  const never = () => new Promise<TxidResponse>(() => {});
  const refusal = () => new errors.ApiError(400, '{"error":"x"}', true);
  type Changes = { name?: string; label?: string; position?: string };
  const change = (changes: Changes) => {
    const transaction = collections.write(() =>
      made.shelves.update(id, (shelf) => void Object.assign(shelf, changes)),
    );
    ignore(transaction);
    return transaction;
  };
  const shown = () => {
    const shelf = made.shelves.get(id);
    return shelf && { name: shelf.name, label: shelf.label };
  };
  const open = async (name = 'Kitchen') => {
    mocks.rows = { shelves: [sampleShelf('1', name)] };
    await load();
  };
  const queued = async (count: number) => vi.waitFor(() => expect(mocks.stored.size).toBe(count));

  /** Another tab leaves what it could not send, and closes as this one is open. */
  async function follow(leave: () => void) {
    mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
    await open();
    leave();
    await queued(1);
    mocks.follows = true;
    await open();
    expect(shown()).toEqual({ name: 'Kitchen', label: null });
  }
  const close = async () => {
    mocks.handOver();
    await vi.advanceTimersByTimeAsync(RELOAD_MS / 10);
  };
  const remove = () => ignore(collections.write(() => made.shelves.delete(id)));

  /** A change of one tab that the server has taken, and of one that had not seen it, queued. */
  async function takenAndQueued() {
    mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
    await open();
    change({ label: 'oak' });
    await queued(1);
    const waiting = [...mocks.stored];
    mocks.stored.clear();
    mocks.send.mockReset().mockResolvedValue({ txid: 7 });
    await open();
    change({ name: 'Pantry' });
    await vi.waitFor(() => expect(mocks.taken.size).toBe(1));
    for (const [key, value] of waiting) mocks.stored.set(key, value);
    mocks.send.mockReset();
  }

  it('stay with a newer one once an older one is off the device', async () => {
    await takenAndQueued();
    mocks.send.mockImplementation(never);
    await open();
    expect(shown()).toEqual({ name: 'Pantry', label: 'oak' });
    // It streams and is saved, and the page closes before the newer one is sent.
    mocks.taken.clear();
    await open('Pantry');
    expect(shown()).toEqual({ name: 'Pantry', label: 'oak' });
  });

  it('are not queued again once the server has them', async () => {
    await takenAndQueued();
    mocks.send.mockResolvedValue({ txid: 8 });
    await open();
    await vi.waitFor(() => expect(mocks.taken.size).toBe(2));
    await vi.advanceTimersByTimeAsync(1000);
    expect(shown()).toEqual({ name: 'Pantry', label: 'oak' });
    expect(mocks.stored.size).toBe(0);
  });

  it('show the newest value, though some writes change other collections too', async () => {
    mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
    const openBoth = async () => {
      mocks.rows = { shelves: [sampleShelf('1', 'Kitchen')], jars: [jar] };
      await load();
    };
    await openBoth();
    const both = (changes: Changes, name: string) =>
      ignore(
        collections.write(() => {
          made.shelves.update(id, (shelf) => void Object.assign(shelf, changes));
          made.jars.update(beans, (draft) => {
            draft.name = name;
          });
        }),
      );
    both({ name: 'Pantry' }, 'Decaf');
    change({ name: 'Larder' });
    both({ label: 'oak' }, 'Roast');
    await queued(3);
    await openBoth();
    // Which draws the shelves again.
    ignore(create('2', 'Garden'));
    expect(shown()).toEqual({ name: 'Larder', label: 'oak' });
  });

  it('show in the order the server gets them, after one sent straight away', async () => {
    await follow(() => change({ name: 'Pantry' }));
    // The server has it, and it has not streamed back.
    mocks.send.mockReset().mockResolvedValueOnce({ txid: 7 });
    mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
    change({ name: 'Larder' });
    await vi.waitFor(() => expect(mocks.taken.size).toBe(1));
    await close();
    change({ label: 'oak' });
    await queued(2);
    // What the other tab left is sent now, over it.
    expect(shown()).toEqual({ name: 'Pantry', label: 'oak' });
  });

  it('leave it deleted where the closed tab deleted it, also after a reload', async () => {
    await follow(remove);
    await close();
    change({ label: 'oak' });
    await queued(2);
    expect(shown()).toBeUndefined();
    await open();
    expect(shown()).toBeUndefined();
  });

  it('show again once the server refuses to delete it', async () => {
    await follow(remove);
    await close();
    change({ label: 'oak' });
    await queued(2);
    mocks.send.mockReset().mockRejectedValueOnce(refusal()).mockImplementation(never);
    await vi.advanceTimersByTimeAsync(60_000);
    await queued(1);
    await vi.waitFor(() => expect(shown()).toEqual({ name: 'Kitchen', label: 'oak' }));
  });

  describe('without one the server refused', () => {
    /** It is refused, and the page closes or stays offline before the next is sent. */
    const refuse = async (count = 1) => {
      mocks.send.mockReset();
      for (let refused = 0; refused < count; refused++) mocks.send.mockRejectedValueOnce(refusal());
      mocks.send.mockImplementation(never);
      await vi.advanceTimersByTimeAsync(60_000);
      await vi.waitFor(() => expect(mocks.toast).toHaveBeenCalledTimes(count));
    };

    it.each([false, true])('in a later one of the same tab (reloaded: %s)', async (reloads) => {
      mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
      await open();
      change({ name: 'Pantry' });
      change({ label: 'oak' });
      await queued(2);
      if (reloads) await open();
      expect(shown()).toEqual({ name: 'Pantry', label: 'oak' });
      await refuse();
      await queued(1);
      await vi.waitFor(() => expect(shown()).toEqual({ name: 'Kitchen', label: 'oak' }));
      await open();
      expect(shown()).toEqual({ name: 'Kitchen', label: 'oak' });
    });

    it('in one of another tab, which has the older fields', async () => {
      await follow(() => change({ name: 'Pantry' }));
      await close();
      change({ label: 'oak' });
      await queued(2);
      expect(shown()).toEqual({ name: 'Pantry', label: 'oak' });
      await refuse();
      await queued(1);
      await vi.waitFor(() => expect(shown()).toEqual({ name: 'Kitchen', label: 'oak' }));
      await open();
      expect(shown()).toEqual({ name: 'Kitchen', label: 'oak' });
    });

    it('nor a second one', async () => {
      mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
      await open();
      change({ name: 'Pantry' });
      change({ name: 'Larder', position: 'a5' });
      change({ label: 'oak' });
      await queued(3);
      await refuse(2);
      await queued(1);
      await vi.waitFor(() => expect(shown()).toEqual({ name: 'Kitchen', label: 'oak' }));
      expect(made.shelves.get(id)?.position).toBe('a1');
    });

    it('which leaves a later value of the same field', async () => {
      mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
      await open();
      change({ name: 'Pantry' });
      change({ name: 'Larder', label: 'oak' });
      await queued(2);
      await refuse();
      await queued(1);
      await vi.waitFor(() => expect(shown()).toEqual({ name: 'Larder', label: 'oak' }));
    });

    it('for good, if the page closes as it leaves the outbox', async () => {
      mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
      await open();
      change({ name: 'Pantry' });
      change({ label: 'oak' });
      await queued(2);
      const left: string[][] = [];
      const drop = mocks.stored.delete.bind(mocks.stored);
      vi.spyOn(mocks.stored, 'delete').mockImplementation((key) => {
        const removed = drop(key);
        left.push([...mocks.stored.values()]);
        return removed;
      });
      await refuse();
      await queued(1);
      const [first] = left;
      expect(first).toHaveLength(1);
      expect(JSON.parse(first?.[0] ?? '').mutations[0].modified).toMatchObject({
        name: 'Kitchen',
        label: 'oak',
      });
    });

    it('nor one sent straight away that did not arrive', async () => {
      await follow(() => change({ position: 'a5' }));
      let fail = (_: Error) => {};
      mocks.send.mockReset().mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            fail = reject;
          }),
      );
      mocks.send.mockImplementation(never);
      const direct = change({ name: 'Larder' });
      await close();
      change({ label: 'oak' });
      await queued(2);
      expect(shown()).toEqual({ name: 'Larder', label: 'oak' });
      fail(new TypeError('Failed to fetch'));
      await expect(direct.isPersisted.promise).rejects.toThrow('unreachable');
      expect(shown()).toEqual({ name: 'Kitchen', label: 'oak' });
      await open();
      expect(shown()).toEqual({ name: 'Kitchen', label: 'oak' });
      expect(made.shelves.get(id)?.position).toBe('a5');
    });

    it('while a later one is being stored', async () => {
      let refuseIt = (_: Error) => {};
      mocks.send.mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            refuseIt = reject;
          }),
      );
      await open();
      change({ name: 'Pantry' });
      await vi.waitFor(() => expect(mocks.send).toHaveBeenCalled());
      mocks.send.mockImplementation(never);
      let store = () => {};
      mocks.storing = new Promise<void>((resolve) => {
        store = resolve;
      });
      change({ label: 'oak' });
      refuseIt(refusal());
      await vi.waitFor(() => expect(mocks.toast).toHaveBeenCalled());
      await vi.advanceTimersByTimeAsync(100);
      store();
      await vi.advanceTimersByTimeAsync(100);
      await queued(1);
      await open();
      expect(shown()).toEqual({ name: 'Kitchen', label: 'oak' });
    });

    it.each([false, true])('which made the row (reloaded: %s)', async (reloads) => {
      mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
      ignore(create('1', 'Kitchen'));
      change({ label: 'oak' });
      await queued(2);
      if (reloads) await load();
      expect(names()).toEqual(['Kitchen']);
      await refuse();
      await queued(1);
      await vi.waitFor(() => expect(names()).toEqual([]));
    });

    it('nor one refused since the older ones could not be read', async () => {
      await follow(() => change({ position: 'a5' }));
      unreadable();
      mocks.handOver();
      await vi.advanceTimersByTimeAsync(RELOAD_MS);
      await vi.waitFor(() => expect(status.getSyncStatus().sharedTab).toBe(false));
      let fail = (_: Error) => {};
      mocks.reading = new Promise((_, reject) => {
        fail = reject;
      });
      const lost = change({ name: 'Pantry' });
      await vi.advanceTimersByTimeAsync(10);
      // Waits for the same reading, and starts another once that fails.
      change({ label: 'oak' });
      fail(new DOMException('Unreadable', 'UnknownError'));
      mocks.reading = Promise.resolve();
      await expect(lost.isPersisted.promise).rejects.toThrow('Unreadable');
      expect(shown()?.name).toBe('Kitchen');
    });

    it('but with what the server took of it', async () => {
      const other = sampleShelf('2', 'Garden');
      mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
      mocks.rows = { shelves: [sampleShelf('1', 'Kitchen'), other] };
      await load();
      ignore(
        collections.write(() => {
          for (const each of [id, other.id])
            made.shelves.update(each, (shelf) => {
              shelf.name = 'Pantry';
            });
        }),
      );
      change({ label: 'oak' });
      await queued(2);
      mocks.send.mockReset().mockResolvedValueOnce({ txid: 7 }).mockRejectedValueOnce(refusal());
      mocks.send.mockImplementation(never);
      await vi.advanceTimersByTimeAsync(60_000);
      await queued(1);
      await vi.waitFor(() => expect(made.shelves.get(other.id)?.name).toBe('Garden'));
      expect(shown()).toEqual({ name: 'Pantry', label: 'oak' });
    });
  });
});

describe('what the server has taken, on a page that opens', () => {
  const first = sampleShelf('1', 'Kitchen');
  const later = () => {
    let settle = () => {};
    const settled = new Promise<void>((resolve) => {
      settle = resolve;
    });
    return { settled, settle: () => settle() };
  };
  const rename = () =>
    ignore(
      collections.write(() =>
        made.shelves.update(first.id, (shelf) => {
          shelf.name = 'Pantry';
        }),
      ),
    );
  /** Has the server take a new name, and closes the page before it streams back. */
  async function take() {
    mocks.rows = { shelves: [first] };
    await load();
    mocks.send.mockReset().mockResolvedValue({ txid: 7 });
    rename();
    await vi.waitFor(() => expect(mocks.taken.size).toBe(1));
  }

  it.each([false, true])(
    'shows before anyone can edit it, however slow the device is (another tab: %s)',
    async (follows) => {
      await take();
      mocks.follows = follows;
      const device = later();
      mocks.opening = (collection) => (collection === 'shelves' ? device.settled : later().settled);
      const opened = vi.fn();
      const loading = load().then(opened);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(opened).not.toHaveBeenCalled();
      device.settle();
      await loading;
      expect(names()).toEqual(['Pantry']);
    },
  );

  it('lets the page open when the device goes silent, and shows if it answers after all', async () => {
    await take();
    const device = later();
    mocks.opening = () => device.settled;
    mocks.silence = Promise.resolve();
    await load();
    expect(names()).toEqual([]);
    expect(mocks.taken.size).toBe(1);
    device.settle();
    await vi.waitFor(() => expect(names()).toEqual(['Pantry']));
  });

  it('counts as sent only once it is out of the outbox', async () => {
    mocks.rows = { shelves: [first] };
    await load();
    mocks.send.mockReset().mockResolvedValue({ txid: 7 });
    const device = later();
    mocks.keeping = device.settled;
    rename();
    await vi.waitFor(() => expect(sent()).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(1000);
    expect(mocks.stored.size).toBe(1);
    expect(status.getSyncStatus().pending).toBe(1);
    device.settle();
    await vi.waitFor(() => expect(status.getSyncStatus().pending).toBe(0));
    expect(mocks.stored.size).toBe(0);
  });
});

describe('a write the server took only a part of', () => {
  const [first, second] = [sampleShelf('1', 'Kitchen'), sampleShelf('2', 'Garden')];
  const open = async () => {
    mocks.rows = { shelves: [first, second] };
    await load();
  };
  const renameThem = () =>
    ignore(
      collections.write(() => {
        for (const { id } of [first, second])
          made.shelves.update(id, (shelf) => {
            shelf.name = `${shelf.name} 2`;
          });
      }),
    );
  /** Renames both in one write, whose second change fails so, or already the first. */
  async function renameBoth(error: () => Error, before?: () => Error) {
    await open();
    mocks.send.mockReset();
    if (before) mocks.send.mockRejectedValueOnce(before());
    else mocks.send.mockResolvedValueOnce({ txid: 7 }).mockRejectedValueOnce(error());
    mocks.send.mockImplementation(() => new Promise(() => {}));
    renameThem();
    await vi.waitFor(() => expect((before ? mocks.stored : mocks.taken).size).toBe(1));
  }

  it.each([false, true])('sends only the rest again (reloaded: %s)', async (reloads) => {
    await renameBoth(() => new TypeError('Failed to fetch'));
    // Only what is left waits in the outbox.
    await vi.waitFor(() =>
      expect([...mocks.stored.values()].map((value) => JSON.parse(value).mutations.length)).toEqual(
        [1],
      ),
    );
    expect(names()).toEqual(['Kitchen 2', 'Garden 2']);
    mocks.send.mockReset().mockResolvedValue({ txid: 8 });
    if (reloads) await open();
    else await vi.advanceTimersByTimeAsync(10_000);
    await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
    expect(sent()).toEqual([`update ${second.id}`]);
    expect(names()).toEqual(['Kitchen 2', 'Garden 2']);
    expect(mocks.taken.size).toBe(2);
  });

  it('sends only the rest again though the page closed as that part was kept', async () => {
    await open();
    mocks.send.mockReset().mockResolvedValueOnce({ txid: 7 });
    mocks.send.mockImplementationOnce(async () => {
      // What the outbox stores by itself after a try that failed comes too late.
      mocks.storing = new Promise(() => {});
      throw new TypeError('Failed to fetch');
    });
    renameThem();
    await vi.waitFor(() => expect(mocks.taken.size).toBe(1));
    mocks.storing = Promise.resolve();
    mocks.send.mockReset().mockResolvedValue({ txid: 8 });
    await open();
    await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
    expect(sent()).toEqual([`update ${second.id}`]);
    expect(names()).toEqual(['Kitchen 2', 'Garden 2']);
  });

  it('goes on showing that part when the rest is refused, also after a reload', async () => {
    await renameBoth(() => new errors.ApiError(404, '{"error":"x"}', true));
    await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
    await vi.waitFor(() => expect(names()).toEqual(['Kitchen 2', 'Garden']));
    await open();
    expect(names()).toEqual(['Kitchen 2', 'Garden']);
    expect(sent()).toHaveLength(2);
  });

  it('shows what other devices do to that part next, though the rest still waits', async () => {
    const lost = () => new TypeError('Failed to fetch');
    await renameBoth(lost, lost);
    // The page that finds the write in the outbox is the one that gets halfway.
    mocks.send.mockReset().mockResolvedValueOnce({ txid: 7 }).mockRejectedValue(lost());
    await open();
    await vi.waitFor(() => expect(mocks.taken.size).toBe(1));
    expect(names()).toEqual(['Kitchen 2', 'Garden 2']);
    await stream('shelves', [{ id: first.id, name: 'Kitchen 2' }], { txid: 7 });
    await stream('shelves', [{ id: first.id, name: 'Scullery' }], { txid: 9 });
    await vi.waitFor(() => expect(names()).toEqual(['Scullery', 'Garden 2']));
  });

  it('shows what streamed to that part while the rest was being sent', async () => {
    mocks.rows = { shelves: [first], jars: [jar] };
    await load();
    let lose = () => {};
    mocks.send.mockReset().mockResolvedValueOnce({ txid: 7 });
    mocks.send.mockReturnValueOnce(
      new Promise((_, reject) => {
        lose = () => reject(new TypeError('Failed to fetch'));
      }),
    );
    mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
    ignore(
      collections.write(() => {
        made.shelves.update(first.id, (shelf) => {
          shelf.name = 'Pantry';
        });
        made.jars.update(beans, (draft) => {
          draft.name = 'Decaf';
        });
      }),
    );
    await vi.waitFor(() => expect(sent()).toHaveLength(2));
    await stream('shelves', [{ id: first.id, name: 'Pantry', label: 'ash' }], { txid: 7 });
    expect(made.shelves.get(first.id)).toMatchObject({ name: 'Pantry', label: null });
    lose();
    await vi.waitFor(() =>
      expect(made.shelves.get(first.id)).toMatchObject({ name: 'Pantry', label: 'ash' }),
    );
    await vi.waitFor(() => expect(mocks.taken.size).toBe(0));
    expect(made.shelves.get(first.id)).toMatchObject({ name: 'Pantry', label: 'ash' });
    expect(made.jars.get(beans)?.name).toBe('Decaf');
  });

  describe('in a try whose answer was lost', () => {
    const added = sampleShelf('3', 'Attic');
    const lost = () => new TypeError('Failed to fetch');
    /**
     * Makes one shelf, which empties the jar, and renames another. The server has the first change
     * when it is sent again, so it names no transaction then, and the second one fails so.
     */
    async function sendTwice(error: () => Error) {
      mocks.rows = { shelves: [first], jars: [jar] };
      await load();
      mocks.send.mockReset().mockRejectedValueOnce(lost()).mockResolvedValueOnce(done);
      mocks.send.mockRejectedValueOnce(error()).mockImplementation(() => new Promise(() => {}));
      ignore(
        collections.write((predict) => {
          made.shelves.insert(added);
          predict(() =>
            made.jars.update(beans, (draft) => {
              draft.grams = 0;
            }),
          );
          made.shelves.update(first.id, (shelf) => {
            shelf.name = 'Pantry';
          });
        }),
      );
      await vi.waitFor(() => expect(sent()).toHaveLength(1));
    }
    const retry = async () => {
      await vi.advanceTimersByTimeAsync(5000);
      await vi.waitFor(() => expect(sent().length).toBeGreaterThanOrEqual(3));
      await vi.advanceTimersByTimeAsync(100);
    };
    const shown = () => ({ shelves: names(), grams: made.jars.get(beans)?.grams });

    it('stays on the page, and is sent once more, when the rest fails again', async () => {
      await sendTwice(lost);
      await retry();
      const all = { shelves: ['Pantry', 'Attic'], grams: 0 };
      expect(shown()).toEqual(all);
      expect(mocks.taken.size).toBe(0);
      mocks.rows = { shelves: [first], jars: [jar] };
      mocks.send.mockReset().mockResolvedValueOnce(done).mockResolvedValue({ txid: 8 });
      await load();
      expect(shown()).toEqual(all);
      await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
      expect(sent()).toEqual(['create Attic', `update ${first.id}`]);
    });

    it('stays on the page when the rest is refused, if it has streamed', async () => {
      await sendTwice(() => new errors.ApiError(400, '{"error":"x"}', true));
      await stream('shelves', [added], { txid: 6, operation: 'insert' });
      await stream('jars', [{ id: beans, grams: 0 }], { txid: 6 });
      await retry();
      await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
      expect(shown()).toEqual({ shelves: ['Kitchen', 'Attic'], grams: 0 });
      expect(sent()).toHaveLength(3);
    });

    it('is there once it streams when the rest is refused before that', async () => {
      await sendTwice(() => new errors.ApiError(400, '{"error":"x"}', true));
      await retry();
      await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
      await stream('shelves', [added], { txid: 6, operation: 'insert' });
      await stream('jars', [{ id: beans, grams: 0 }], { txid: 6 });
      await vi.waitFor(() => expect(shown()).toEqual({ shelves: ['Kitchen', 'Attic'], grams: 0 }));
      // Nothing else is sent for it, such as the opposite.
      expect(sent()).toHaveLength(3);
      expect(mocks.toast).toHaveBeenCalledOnce();
    });
  });
});

describe('rows a write only predicts', () => {
  const shelf = sampleShelf('1', 'Kitchen');
  const other = sampleShelf('2', 'Garden');
  const offline = () => new TypeError('Failed to fetch');
  const open = async (rows = { shelves: [shelf, other], jars: [jar] }) => {
    mocks.rows = rows;
    await load();
  };
  /** Renames a shelf, which on the server empties the jar. */
  const rename = (id = shelf.id, name = 'Pantry', grams = 0) =>
    collections.write((predict) => {
      made.shelves.update(id, (draft) => {
        draft.name = name;
      });
      predict(() =>
        made.jars.update(beans, (draft) => {
          draft.grams = grams;
        }),
      );
    });
  const shown = () => ({
    name: made.shelves.get(shelf.id)?.name,
    grams: made.jars.get(beans)?.grams,
  });
  const after = { name: 'Pantry', grams: 0 };

  it.each([false, true])('show with it and are never sent (reloaded: %s)', async (reloads) => {
    mocks.send.mockRejectedValue(offline());
    await open();
    ignore(rename());
    expect(shown()).toEqual(after);
    await vi.waitFor(() => expect(mocks.stored.size).toBe(1));
    if (reloads) await open();
    expect(shown()).toEqual(after);
    mocks.send.mockReset().mockResolvedValue({ txid: 7 });
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
    expect(mocks.send.mock.calls).toEqual([[`update ${shelf.id}`, { name: 'Pantry' }]]);
  });

  it('are kept as taken under its transaction until they stream', async () => {
    mocks.send.mockResolvedValue({ txid: 7 });
    await open();
    ignore(rename());
    await vi.waitFor(() => expect(mocks.taken.size).toBe(1));
    expect(takenChanges()).toEqual([
      [
        { changes: { name: 'Pantry' }, txid: 7 },
        { changes: { grams: 0 }, txid: 7 },
      ],
    ]);
    // A page that opens offline, before either streamed.
    await open();
    expect(shown()).toEqual(after);
    expect(sent()).toHaveLength(1);
    // Each is left to the server's own row, which may say something else.
    await stream('shelves', [{ id: shelf.id, name: 'Pantry' }], { txid: 7 });
    expect(shown()).toEqual(after);
    await stream('jars', [{ id: beans, grams: 20 }], { txid: 7 });
    await vi.waitFor(() => expect(shown()).toEqual({ name: 'Pantry', grams: 20 }));
    await vi.waitFor(() => expect(mocks.taken.size).toBe(0));
  });

  it('hold the write until they have streamed in every collection', async () => {
    mocks.send.mockResolvedValue({ txid: 7 });
    await open();
    const settled = vi.fn();
    void rename().isPersisted.promise.then(settled);
    await vi.waitFor(() => expect(mocks.taken.size).toBe(1));
    await stream('shelves', [{ id: shelf.id, name: 'Pantry' }], { txid: 7 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(settled).not.toHaveBeenCalled();
    expect(shown()).toEqual(after);
    await stream('jars', [{ id: beans, grams: 0 }], { txid: 7 });
    await vi.waitFor(() => expect(settled).toHaveBeenCalled());
    expect(shown()).toEqual(after);
  });

  it.each([false, true])('are undone with it (reloaded: %s)', async (reloads) => {
    mocks.send.mockRejectedValue(offline());
    await open();
    ignore(rename());
    await vi.waitFor(() => expect(mocks.stored.size).toBe(1));
    if (reloads) await open();
    mocks.send.mockReset().mockRejectedValue(new errors.ApiError(400, '{"error":"x"}', true));
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
    await vi.waitFor(() => expect(shown()).toEqual({ name: 'Kitchen', grams: 250 }));
    expect(mocks.toast).toHaveBeenCalledOnce();
    expect(mocks.taken.size).toBe(0);
  });

  it('are given back under a newer one when only the older write is refused', async () => {
    mocks.send.mockRejectedValue(offline());
    await open();
    ignore(rename(shelf.id, 'Pantry', 100));
    ignore(rename(other.id, 'Attic', 50));
    await vi.waitFor(() => expect(mocks.stored.size).toBe(2));
    expect(shown().grams).toBe(50);
    mocks.send
      .mockReset()
      .mockRejectedValueOnce(new errors.ApiError(400, '{"error":"x"}', true))
      .mockResolvedValue({ txid: 7 });
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
    await vi.waitFor(() => expect(shown()).toEqual({ name: 'Kitchen', grams: 50 }));
    expect(made.shelves.get(other.id)?.name).toBe('Attic');
  });

  it.each([false, true])('go with the change they follow (reloaded: %s)', async (reloads) => {
    const second = { ...jar, id: '019bd4c0-0000-7000-8000-0000000000a2', name: 'Decaf' };
    const openBoth = () => open({ shelves: [shelf, other], jars: [jar, second] });
    await openBoth();
    mocks.send.mockReset().mockResolvedValueOnce({ txid: 7 }).mockRejectedValue(offline());
    ignore(
      collections.write((predict) => {
        for (const [{ id }, filled] of [
          [shelf, jar],
          [other, second],
        ] as const) {
          made.shelves.update(id, (draft) => {
            draft.name = 'Pantry';
          });
          predict(() =>
            made.jars.update(filled.id, (draft) => {
              draft.grams = 0;
            }),
          );
        }
      }),
    );
    await vi.waitFor(() => expect(mocks.taken.size).toBe(1));
    expect(takenChanges()).toEqual([
      [
        { changes: { name: 'Pantry' }, txid: 7 },
        { changes: { grams: 0 }, txid: 7 },
      ],
    ]);
    if (reloads) await openBoth();
    expect([...made.jars.values()].map(({ grams }) => grams)).toEqual([0, 0]);
    mocks.send.mockReset().mockResolvedValue({ txid: 8 });
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.waitFor(() => expect(mocks.taken.size).toBe(2));
    expect(mocks.send.mock.calls).toEqual([[`update ${other.id}`, { name: 'Pantry' }]]);
    expect(takenChanges().at(-1)).toEqual([
      { changes: { name: 'Pantry' }, txid: 8 },
      { changes: { grams: 0 }, txid: 8 },
    ]);
    expect([...made.jars.values()].map(({ grams }) => grams)).toEqual([0, 0]);
  });

  it('can be made or deleted by it, also before the change that is sent', async () => {
    mocks.send.mockResolvedValue({ txid: 7 });
    await open();
    const added = { ...jar, id: '019bd4c0-0000-7000-8000-0000000000a2', name: 'Decaf' };
    ignore(
      collections.write((predict) => {
        predict(() => {
          made.jars.delete(beans);
          made.jars.insert(added);
        });
        made.shelves.delete(shelf.id);
      }),
    );
    const contents = () => [names(), [...made.jars.values()].map(({ name }) => name)];
    expect(contents()).toEqual([['Garden'], ['Decaf']]);
    await vi.waitFor(() => expect(mocks.taken.size).toBe(1));
    expect(sent()).toEqual([`delete ${shelf.id}`]);
    await open();
    expect(contents()).toEqual([['Garden'], ['Decaf']]);
  });

  it.each([
    [
      'changed first',
      (predict: import('./collections').Predict) => {
        made.jars.update(beans, (draft) => {
          draft.name = 'Decaf';
        });
        predict(() =>
          made.jars.update(beans, (draft) => {
            draft.grams = 0;
          }),
        );
      },
      'both change a row and predict it',
    ],
    [
      'changed afterwards',
      (predict: import('./collections').Predict) => {
        predict(() =>
          made.jars.update(beans, (draft) => {
            draft.grams = 0;
          }),
        );
        made.jars.update(beans, (draft) => {
          draft.name = 'Decaf';
        });
      },
      'both change a row and predict it',
    ],
    [
      'all there is',
      (predict: import('./collections').Predict) =>
        predict(() =>
          made.jars.update(beans, (draft) => {
            draft.grams = 0;
          }),
        ),
      'needs a change that is sent',
    ],
  ])('are refused as a programming error where they are %s', async (_, mutate, message) => {
    await open();
    expect(() => collections.write(mutate)).toThrow(message);
    expect(made.jars.get(beans)).toMatchObject({ name: 'Beans', grams: 250 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(mocks.stored.size).toBe(0);
    expect(mocks.send).not.toHaveBeenCalled();
    expect(status.getSyncStatus().pending).toBe(0);
    // Nor does it hold up what streams.
    await stream('jars', [{ id: beans, name: 'Roast' }], { txid: 9 });
    await vi.waitFor(() => expect(made.jars.get(beans)?.name).toBe('Roast'));
  });
});

describe('a change whose answer was lost, once the server says that it has it', () => {
  const kitchen = sampleShelf('1', 'Kitchen');
  const attic = sampleShelf('3', 'Attic');
  const lost = () => new TypeError('Failed to fetch');
  const saved = () => ({ shelves: [kitchen], jars: [jar] });
  type Rows = Record<string, ({ id: string } & Record<string, unknown>)[]>;
  const open = async (rows: Rows = saved()) => {
    mocks.rows = rows;
    await load();
  };
  const setGrams = (grams: number) =>
    made.jars.update(beans, (draft) => {
      draft.grams = grams;
    });
  /** Makes a shelf, which on the server takes from the jar. */
  const addAttic = () =>
    collections.write((predict) => {
      made.shelves.insert(attic);
      predict(() => setGrams(100));
    });
  const shown = () => ({ shelves: names(), grams: made.jars.get(beans)?.grams });
  const all = { shelves: ['Kitchen', 'Attic'], grams: 100 };
  const had = (appliedTxid: number): TxidResponse => ({ txid: null, appliedTxid });
  const retry = async () => {
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
  };
  /** Makes the change, whose first answer is lost and whose second is this. */
  async function sendTwice(answer: TxidResponse, change: () => unknown = () => ignore(addAttic())) {
    mocks.send.mockReset().mockRejectedValueOnce(lost()).mockResolvedValue(answer);
    change();
    await vi.waitFor(() => expect(sent()).toHaveLength(1));
    await vi.waitFor(() => expect(mocks.stored.size).toBe(1));
  }

  it('stays, with what it predicts, until each has streamed', async () => {
    await open();
    await sendTwice(had(7));
    await retry();
    expect(shown()).toEqual(all);
    expect(mocks.taken.size).toBe(1);
    // A page that opens offline.
    await open();
    expect(shown()).toEqual(all);
    await stream('jars', [{ id: beans, grams: 90 }], { txid: 7 });
    await vi.waitFor(() => expect(shown()).toEqual({ ...all, grams: 90 }));
    await stream('shelves', [{ ...attic, name: 'Loft' }], { txid: 7, operation: 'insert' });
    await vi.waitFor(() => expect(shown()).toEqual({ shelves: ['Kitchen', 'Loft'], grams: 90 }));
    await vi.waitFor(() => expect(mocks.taken.size).toBe(0));
    expect(sent()).toEqual(['create Attic', 'create Attic']);
  });

  it('stays, with what it predicts, when it was made before the first sync', async () => {
    mocks.at = null;
    await open({});
    await sendTwice(had(7), () =>
      ignore(
        collections.write((predict) => {
          made.shelves.insert(attic);
          predict(() => made.jars.insert({ ...jar, grams: 100 }));
        }),
      ),
    );
    await retry();
    const early = { shelves: ['Attic'], grams: 100 };
    expect(shown()).toEqual(early);
    for (const _ of ['a page that opens offline', 'the one after it']) {
      await open({});
      expect(shown()).toEqual(early);
      expect(mocks.taken.size).toBe(1);
    }
  });

  it('is kept by a later page that sends it again', async () => {
    await open();
    await sendTwice(had(7));
    await open();
    await retry();
    expect(shown()).toEqual(all);
    await open();
    expect(shown()).toEqual(all);
  });

  it('does not hold up the next change', async () => {
    await open();
    await sendTwice(had(7));
    ignore(create('4', 'Cellar'));
    await retry();
    expect(sent()).toEqual(['create Attic', 'create Attic', 'create Cellar']);
  });

  it('never covers what streamed before it was sent again', async () => {
    await open();
    await sendTwice(had(7));
    await stream('shelves', [attic], { txid: 7, operation: 'insert' });
    await stream('jars', [{ id: beans, grams: 100 }], { txid: 7 });
    await stream('shelves', [{ id: attic.id, name: 'Loft' }], { txid: 8 });
    await stream('jars', [{ id: beans, grams: 20 }], { txid: 9 });
    await retry();
    const newer = { shelves: ['Kitchen', 'Loft'], grams: 20 };
    await vi.waitFor(() => expect(shown()).toEqual(newer));
    await vi.waitFor(() => expect(mocks.taken.size).toBe(0));
  });

  it('nor what the device had saved before a later page sent it again', async () => {
    await open();
    await sendTwice(had(7));
    // Its rows had streamed to another page, and a newer weight.
    const newer = { shelves: [kitchen, { ...attic, name: 'Loft' }], jars: [{ ...jar, grams: 20 }] };
    mocks.at = '19_0';
    await open(newer);
    await retry();
    await vi.waitFor(() => expect(shown()).toEqual({ shelves: ['Kitchen', 'Loft'], grams: 20 }));
    // Another device deletes the row. Nothing brings it back.
    await stream('shelves', [{ id: attic.id }], { txid: 12, operation: 'delete' });
    await vi.waitFor(() => expect(names()).toEqual(['Kitchen']));
    await vi.waitFor(() => expect(mocks.taken.size).toBe(0));
  });

  it('is there still when other changes streamed in between, though not what it predicts', async () => {
    await open();
    await sendTwice(had(7));
    await stream('shelves', [{ id: kitchen.id, name: 'Pantry' }], { txid: 5 });
    await stream('jars', [{ id: beans, grams: 200 }], { txid: 5 });
    await retry();
    await vi.waitFor(() => expect(shown()).toEqual({ shelves: ['Pantry', 'Attic'], grams: 200 }));
    await stream('jars', [{ id: beans, grams: 50 }], { txid: 7 });
    await stream('shelves', [attic], { txid: 7, operation: 'insert' });
    await vi.waitFor(() => expect(shown()).toEqual({ shelves: ['Pantry', 'Attic'], grams: 50 }));
    await vi.waitFor(() => expect(mocks.taken.size).toBe(0));
  });

  it('makes way for each row when another device changed the new one before that', async () => {
    await open();
    // The last to write the shelf left the jar alone, so nothing of it streams there.
    await sendTwice(had(9));
    await retry();
    expect(shown()).toEqual(all);
    await stream('jars', [{ id: beans, grams: 100 }], { txid: 7 });
    await stream('jars', [{ id: beans, grams: 20 }], { txid: 8 });
    await vi.waitFor(() => expect(shown()).toEqual({ ...all, grams: 20 }));
    await stream('shelves', [attic], { txid: 7, operation: 'insert' });
    await stream('shelves', [{ id: attic.id, name: 'Loft' }], { txid: 9 });
    await vi.waitFor(() => expect(shown()).toEqual({ shelves: ['Kitchen', 'Loft'], grams: 20 }));
    await vi.waitFor(() => expect(mocks.taken.size).toBe(0));
  });

  it('is under a change queued behind it', async () => {
    await open();
    await sendTwice(had(7));
    ignore(
      collections.write((predict) => {
        made.shelves.update(attic.id, (draft) => {
          draft.label = 'ash';
        });
        predict(() => setGrams(60));
      }),
    );
    await vi.waitFor(() => expect(mocks.stored.size).toBe(2));
    mocks.send.mockReset().mockResolvedValueOnce(had(7)).mockResolvedValue({ txid: 8 });
    await retry();
    await open();
    expect(shown()).toEqual({ ...all, grams: 60 });
    expect(made.shelves.get(attic.id)?.label).toBe('ash');
    // What streams of the first is not shown over the second.
    await stream('jars', [{ id: beans, grams: 100 }], { txid: 7 });
    expect(shown().grams).toBe(60);
    await stream('jars', [{ id: beans, grams: 55 }], { txid: 8 });
    await vi.waitFor(() => expect(shown().grams).toBe(55));
  });

  it('stays deleted, with what that predicts, until something newer streams', async () => {
    await open();
    await sendTwice(had(9), () =>
      ignore(
        collections.write((predict) => {
          made.shelves.delete(kitchen.id);
          predict(() => made.jars.delete(beans));
        }),
      ),
    );
    await retry();
    expect(shown()).toEqual({ shelves: [], grams: undefined });
    await open();
    expect(shown()).toEqual({ shelves: [], grams: undefined });
    await stream('shelves', [{ id: kitchen.id }], { txid: 7, operation: 'delete' });
    await stream('jars', [{ id: beans }], { txid: 7, operation: 'delete' });
    await vi.waitFor(() => expect(mocks.taken.size).toBe(0));
    expect(shown()).toEqual({ shelves: [], grams: undefined });
  });

  /** Deletes a shelf, which on the server empties the jar. */
  const deleteKitchen = () =>
    ignore(
      collections.write((predict) => {
        made.shelves.delete(kitchen.id);
        predict(() => setGrams(0));
      }),
    );

  it('stays deleted while other changes stream first', async () => {
    await open();
    await sendTwice(had(9), deleteKitchen);
    await retry();
    await stream('shelves', [{ ...attic, name: 'Loft' }], { txid: 5, operation: 'insert' });
    await vi.waitFor(() => expect(names()).toEqual(['Loft']));
    await stream('shelves', [{ id: kitchen.id }], { txid: 7, operation: 'delete' });
    await stream('jars', [{ id: beans, grams: 0 }], { txid: 7 });
    await vi.waitFor(() => expect(mocks.taken.size).toBe(0));
    expect(shown()).toEqual({ shelves: ['Loft'], grams: 0 });
  });

  it('covers nothing newer when another device had deleted it before the first try', async () => {
    await open();
    // It waits behind another change meanwhile.
    let answer = (_: TxidResponse) => {};
    mocks.send.mockReset().mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    mocks.send.mockResolvedValue(had(12));
    ignore(create('4', 'Cellar'));
    deleteKitchen();
    await vi.waitFor(() => expect(mocks.stored.size).toBe(2));
    await stream('jars', [{ id: beans, grams: 0 }], { txid: 5 });
    await stream('jars', [{ id: beans, grams: 20 }], { txid: 6 });
    answer(done);
    await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
    await vi.waitFor(() => expect(shown().grams).toBe(20));
  });

  describe('when it is an edit, which the server makes once more', () => {
    const rename = () =>
      ignore(
        collections.write((predict) => {
          made.shelves.update(kitchen.id, (draft) => {
            draft.name = 'Pantry';
          });
          predict(() => setGrams(100));
        }),
      );

    it('stays, with what it predicts, on a page that opens offline', async () => {
      await open();
      await sendTwice({ txid: 9 }, rename);
      await retry();
      await open();
      expect(shown()).toEqual({ shelves: ['Pantry'], grams: 100 });
    });

    it.each([
      ['never arrived', () => new errors.ApiError(429, '{"error":"x"}', true)],
      ['waited for an update', () => new compatibility.CompatibilityError('client-too-old')],
    ])('shows all of it when the first try %s, whatever streamed since', async (_, error) => {
      await open();
      mocks.send.mockReset().mockRejectedValueOnce(error()).mockResolvedValue({ txid: 9 });
      rename();
      await vi.waitFor(() => expect(sent()).toHaveLength(1));
      await stream('shelves', [{ id: kitchen.id, label: 'ash' }], { txid: 5 });
      await stream('jars', [{ id: beans, grams: 240 }], { txid: 5 });
      await retry();
      mocks.at = '15_0';
      await open({ shelves: [kitchen], jars: [{ ...jar, grams: 240 }] });
      expect(shown()).toEqual({ shelves: ['Pantry'], grams: 100 });
    });

    it('wins over a newer edit, but what it predicts does not', async () => {
      await open();
      await sendTwice({ txid: 9 }, rename);
      await stream('shelves', [{ id: kitchen.id, name: 'Loft' }], { txid: 8 });
      await stream('jars', [{ id: beans, grams: 100 }], { txid: 7 });
      await stream('jars', [{ id: beans, grams: 20 }], { txid: 8 });
      await retry();
      // The rows that streamed are saved, and those of the second try have not come.
      mocks.at = '18_0';
      await open({ shelves: [{ ...kitchen, name: 'Loft' }], jars: [{ ...jar, grams: 20 }] });
      expect(shown()).toEqual({ shelves: ['Pantry'], grams: 20 });
    });
  });

  it('is kept where an older build queued it, but for what it predicts', async () => {
    await open();
    await sendTwice(had(7));
    const [[key, value] = ['', '']] = mocks.stored;
    const { metadata, ...queued } = JSON.parse(value);
    expect(metadata.places).toEqual({
      shelves: { handle: 'log', offset: '10_0' },
      jars: { handle: 'log', offset: '10_0' },
    });
    const { predicted } = metadata;
    mocks.stored.set(key, JSON.stringify({ ...queued, metadata: { predicted } }));
    await open();
    await vi.advanceTimersByTimeAsync(0);
    await retry();
    // How far the device had read before the first try is not known.
    await vi.waitFor(() => expect(shown()).toEqual({ ...all, grams: 250 }));
  });

  it('is not kept without a word of the server, as from an older one', async () => {
    await open();
    await sendTwice(done);
    await retry();
    expect(mocks.taken.size).toBe(0);
    await vi.waitFor(() => expect(shown()).toEqual({ shelves: ['Kitchen'], grams: 250 }));
  });

  it('is kept part by part when one transaction answers for two', async () => {
    await open();
    mocks.send.mockReset().mockResolvedValueOnce(had(9)).mockRejectedValueOnce(lost());
    mocks.send.mockResolvedValueOnce(had(9)).mockRejectedValue(lost());
    const loft = sampleShelf('4', 'Loft');
    ignore(
      collections.write(() => {
        for (const each of [attic, loft, sampleShelf('5', 'Shed')]) made.shelves.insert(each);
      }),
    );
    await vi.waitFor(() => expect(mocks.taken.size).toBe(1));
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.waitFor(() => expect(mocks.taken.size).toBe(2));
    await open();
    expect(names()).toEqual(['Kitchen', 'Attic', 'Loft', 'Shed']);
  });
});

describe('what streams while a write is being sent', () => {
  const shelf = sampleShelf('1', 'Kitchen');
  const refusal = () => new errors.ApiError(400, '{"error":"x"}', true);
  const open = async (rows: Record<string, object[]> = { shelves: [shelf], jars: [jar] }) => {
    mocks.rows = rows as typeof mocks.rows;
    await load();
  };
  const change = (changes: { name?: string; label?: string }) =>
    ignore(
      collections.write(() =>
        made.shelves.update(shelf.id, (draft) => void Object.assign(draft, changes)),
      ),
    );
  const shown = () => {
    const { name, label } = made.shelves.get(shelf.id) ?? {};
    return { name, label };
  };

  it.each([false, true])(
    'shows once the write is refused, not the value from before (reloaded: %s)',
    async (reloads) => {
      await open();
      let refuse = () => {};
      mocks.send.mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            refuse = () => reject(refusal());
          }),
      );
      mocks.send.mockImplementation(() => new Promise(() => {}));
      change({ name: 'Pantry' });
      await vi.waitFor(() => expect(mocks.send).toHaveBeenCalled());
      change({ label: 'oak' });
      await vi.waitFor(() => expect(mocks.stored.size).toBe(2));
      // Another device's, which waits for the write.
      await stream('shelves', [{ id: shelf.id, name: 'Scullery' }], { txid: 6 });
      expect(shown()).toEqual({ name: 'Pantry', label: 'oak' });
      refuse();
      await vi.waitFor(() => expect(shown()).toEqual({ name: 'Scullery', label: 'oak' }));
      await vi.waitFor(() => expect(mocks.stored.size).toBe(1));
      if (reloads) {
        await open({ shelves: [{ ...shelf, name: 'Scullery' }] });
        expect(shown()).toEqual({ name: 'Scullery', label: 'oak' });
      }
    },
  );

  it.each([false, true])(
    'does not wait for the rest of a write that got halfway (reloaded: %s)',
    async (reloads) => {
      const both = () =>
        ignore(
          collections.write(() => {
            made.shelves.update(shelf.id, (draft) => {
              draft.name = 'Pantry';
            });
            made.jars.update(beans, (draft) => {
              draft.name = 'Decaf';
            });
          }),
        );
      if (reloads) {
        mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
        await open();
        both();
        await vi.waitFor(() => expect(mocks.stored.size).toBe(1));
      }
      mocks.send.mockReset().mockResolvedValueOnce({ txid: 7 });
      mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
      await open();
      if (!reloads) both();
      await vi.waitFor(() => expect(mocks.taken.size).toBe(1));
      // The jar still waits to be sent. The shelf is done, and another device's label comes along.
      await stream('shelves', [{ id: shelf.id, name: 'Pantry', label: 'ash' }], { txid: 7 });
      await vi.waitFor(() => expect(shown()).toEqual({ name: 'Pantry', label: 'ash' }));
      expect(made.jars.get(beans)?.name).toBe('Decaf');
      expect(mocks.stored.size).toBe(1);
    },
  );

  it('leaves an edit on screen though its transaction streams late', async () => {
    mocks.send.mockResolvedValue({ txid: 7 });
    await open();
    change({ name: 'Pantry' });
    await vi.waitFor(() => expect(mocks.taken.size).toBe(1));
    // Postgres can take about 20 seconds to tell Electric of a change on a quiet server. The
    // stream has nothing new until then.
    for (let second = 0; second < 25; second++) {
      await stream('shelves', [], { txid: 0 });
      await vi.advanceTimersByTimeAsync(1000);
      expect(shown().name).toBe('Pantry');
      expect(mocks.taken.size).toBe(1);
    }
    await stream('shelves', [{ id: shelf.id, name: 'Pantry' }], { txid: 7 });
    await vi.waitFor(() => expect(mocks.taken.size).toBe(0));
    expect(shown().name).toBe('Pantry');
    // The rows are followed again.
    await stream('shelves', [{ id: shelf.id, name: 'Scullery' }], { txid: 9 });
    await vi.waitFor(() => expect(shown().name).toBe('Scullery'));
  });

  it('is under an edit another page made, with the fields that travel with it', async () => {
    mocks.send.mockResolvedValue({ txid: 7 });
    await open();
    ignore(
      collections.write(() =>
        made.jars.update(beans, (draft) => {
          draft.size = 1000;
        }),
      ),
    );
    await vi.waitFor(() => expect(mocks.taken.size).toBe(1));
    expect(takenChanges()).toEqual([[{ changes: { unit: 'g', size: 1000 }, txid: 7 }]]);
    // As the device had them from another device, before it streamed this edit.
    await open({ jars: [{ ...jar, unit: 'oz' as const, size: 16 }] });
    expect(made.jars.get(beans)).toMatchObject({ unit: 'g', size: 1000 });
  });
});

describe('the user’s settings', () => {
  const times = { createdAt: '2026-12-02T08:00:00.000Z', updatedAt: '2026-12-02T08:00:00.000Z' };
  const settings = { userId: 'user-1', ...DEFAULT_USER_SETTINGS, ...times };

  it('are made with only what differs from the defaults, then changed field by field', async () => {
    mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
    const { write } = collections;
    const { userSettings } = await import('./synced/userSettings');
    const inOrder = [
      () => userSettings.insert({ ...settings, sound: false }),
      () =>
        userSettings.update('user-1', (draft) => {
          draft.bedtime = '23:00';
        }),
      () =>
        userSettings.update('user-1', (draft) => {
          draft.sound = true;
        }),
    ];
    for (const mutate of inOrder) ignore(write(mutate));
    await vi.waitFor(() => expect(mocks.stored.size).toBe(inOrder.length));
    mocks.send.mockReset().mockResolvedValue(done);
    await load();
    await vi.waitFor(() => expect(mocks.stored.size).toBe(0));
    expect(mocks.send.mock.calls).toEqual([
      ['update settings', { sound: false }],
      ['update settings', { bedtime: '23:00' }],
      ['update settings', { sound: true }],
    ]);
    expect(mocks.toast).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'keep a later change when the one that made them is refused (reloaded: %s)',
    async (reloads) => {
      const { userSettings } = await import('./synced/userSettings');
      mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
      ignore(collections.write(() => userSettings.insert({ ...settings, sound: false })));
      ignore(
        collections.write(() =>
          userSettings.update('user-1', (draft) => {
            draft.bedtime = '22:15';
          }),
        ),
      );
      await vi.waitFor(() => expect(mocks.stored.size).toBe(2));
      mocks.send.mockReset().mockImplementation(async (_, body: object) => {
        if ('sound' in body) throw new errors.ApiError(400, '{"error":"x"}', true);
        throw new TypeError('Failed to fetch');
      });
      await load();
      await vi.waitFor(() => expect(mocks.stored.size).toBe(1));
      if (reloads) await load();
      const { userSettings: shown } = await import('./synced/userSettings');
      await vi.waitFor(() =>
        expect(shown.get('user-1')).toMatchObject({
          bedtime: '22:15',
          sound: DEFAULT_USER_SETTINGS.sound,
        }),
      );
    },
  );
});

describe('a write', () => {
  it.each([
    ['signing out', signOut],
    ['having its changes counted for that', countAgain],
  ])('is refused while its account is %s', async (_, begin) => {
    begin();
    expect(() => create('1', 'Kitchen')).toThrow('signing out');
    expect(names()).toEqual([]);
    expect(mocks.stored.size).toBe(0);
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledOnce();
  });

  const closing = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it('holds the page open only until it is stored', async () => {
    mocks.send.mockReturnValue(new Promise(() => {}));
    let store = () => {};
    mocks.storing = new Promise<void>((resolve) => {
      store = resolve;
    });
    ignore(create('1', 'Kitchen'));
    expect(closing()).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(closing()).toBe(true);
    store();
    await collections.waitForPendingWritesStored();
    expect(mocks.stored.size).toBe(1);
    await vi.waitFor(() => expect(closing()).toBe(false));
  });

  it('is on its way to the store before anything can show it', () => {
    ignore(create('1', 'Kitchen'));
    expect(mocks.asked).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^tx:/));
  });

  it('is not kept for later when it could not be stored, which is reported', async () => {
    mocks.send.mockReturnValue(new Promise(() => {}));
    // The first try stores it, and the one its sending waits for fails.
    mocks.asked.mockReturnValueOnce(undefined).mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    await expect(create('1', 'Kitchen').isPersisted.promise).rejects.toThrow('Full');
    expect(mocks.stored.size).toBe(0);
    expect(names()).toEqual([]);
    expect(closing()).toBe(false);
    await vi.waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledExactlyOnceWith('A change could not be saved', {
        description: 'It could not be stored on this device.',
      }),
    );
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('is waited for while storing it takes long', async () => {
    let store = () => {};
    mocks.storing = new Promise<void>((resolve) => {
      store = resolve;
    });
    mocks.send.mockReturnValue(new Promise(() => {}));
    ignore(create('1', 'Kitchen'));
    const stored = vi.fn();
    void collections.waitForPendingWritesStored().then(stored);
    await vi.advanceTimersByTimeAsync(5000);
    expect(stored).not.toHaveBeenCalled();
    store();
    await vi.waitFor(() => expect(stored).toHaveBeenCalled());
    expect(mocks.stored.size).toBe(1);
  });

  it('holds the page open until it is sent where nothing can store it', async () => {
    mocks.durable = false;
    await load();
    let finish = (_: TxidResponse) => {};
    mocks.send.mockReturnValue(
      new Promise<TxidResponse>((resolve) => {
        finish = resolve;
      }),
    );
    ignore(create('1', 'Kitchen'));
    await vi.waitFor(() => expect(sent()).toHaveLength(1));
    expect(closing()).toBe(true);
    finish({ txid: 7 });
    await vi.waitFor(() => expect(status.getSyncStatus().pending).toBe(0));
    expect(closing()).toBe(false);
  });

  it.each([
    ['sign-in', { signedOut: true }],
    ['an update', { incompatibility: 'client-too-old' }],
  ] as const)('is lost for %s only with a yes, where nothing can store it', async (_, waitsFor) => {
    mocks.durable = false;
    await load();
    mocks.send.mockRejectedValue(new TypeError('Failed to fetch'));
    ignore(create('1', 'Kitchen'));
    await vi.waitFor(() => expect(sent()).toHaveLength(1));
    status.updateSyncStatus(waitsFor);
    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    vi.stubGlobal('confirm', confirm);
    await expect(collections.waitForPendingWritesStored()).rejects.toThrow('only on this page');
    expect(closing()).toBe(true);
    await collections.waitForPendingWritesStored();
    expect(closing()).toBe(false);
    expect(confirm).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });
});
