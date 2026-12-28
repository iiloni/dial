import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { countQueuedWrites, deleteOutbox, openOutbox } from './localStore';

const openStorage = async (user: string, isSigningOut?: () => boolean) =>
  (await openOutbox(user, isSigningOut)).storage;

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('IDBKeyRange', IDBKeyRange);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('counts the writes an account left in its outbox', async () => {
  const outbox = await openStorage('ada');
  await outbox.set('tx:1', '{}');
  await outbox.set('tx:2', '{}');
  expect(await countQueuedWrites('ada')).toBe(2);
});

it('counts what waits in an outbox, and not what its page is done with', async () => {
  const outbox = await openStorage('ada');
  for (const id of ['1', '2', '3']) await outbox.set(`tx:${id}`, '{}');
  const held = [
    { name: 'dial-outbox-ada:finished:1' },
    // One that has left the outbox since, and one of another account.
    { name: 'dial-outbox-ada:finished:4' },
    { name: 'dial-outbox-bob:finished:2' },
  ];
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: { query: async () => ({ held }) },
  });
  try {
    expect(await countQueuedWrites('ada')).toBe(2);
  } finally {
    Reflect.deleteProperty(navigator, 'locks');
  }
});

it('stores a write again that it could not remove, and not one that is on its way out', async () => {
  const outbox = await openStorage('ada');
  await outbox.set('tx:1', 'first');
  const { IDBObjectStore } = await import('fake-indexeddb');
  const removing = vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(function (
    this: IDBObjectStore,
  ) {
    this.transaction.abort();
    return {} as IDBRequest<undefined>;
  });
  await expect(outbox.delete('tx:1')).rejects.toThrow();
  removing.mockRestore();
  await outbox.set('tx:1', 'changed');
  expect(await outbox.get('tx:1')).toBe('changed');
  const removed = outbox.delete('tx:1');
  await outbox.set('tx:1', 'late');
  await removed;
  expect(await outbox.get('tx:1')).toBeNull();
});

it('counts none for an account without an outbox, and leaves none behind', async () => {
  expect(await countQueuedWrites('new')).toBe(0);
  expect(await indexedDB.databases()).toEqual([]);
});

it('rejects rather than reporting an outbox it could not open as empty', async () => {
  await (await openStorage('ada')).set('tx:1', '{}');
  const failure = new DOMException('Internal error opening backing store', 'UnknownError');
  vi.spyOn(indexedDB, 'open').mockImplementation(() => {
    const request = { error: failure } as unknown as IDBOpenDBRequest;
    queueMicrotask(() => request.onerror?.(new Event('error')));
    return request;
  });
  await expect(countQueuedWrites('ada')).rejects.toBe(failure);
});

it('rejects when the outbox opens but cannot be read', async () => {
  await (await openStorage('ada')).set('tx:1', '{}');
  const { IDBDatabase } = await import('fake-indexeddb');
  vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(() => {
    throw new DOMException('The database connection is closing', 'InvalidStateError');
  });
  await expect(countQueuedWrites('ada')).rejects.toThrow('closing');
});

it('commits all it asks at once, since a change waits behind it', async () => {
  const { storage: outbox, taken } = await openOutbox('ada');
  if (!taken) throw new Error('Nothing is kept');
  await taken.take('0', 'write');
  const { IDBDatabase, IDBTransaction } = await import('fake-indexeddb');
  const begin = IDBDatabase.prototype.transaction;
  const open = new Set<IDBTransaction>();
  let leftOpen = 0;
  vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (
    this: IDBDatabase,
    ...args
  ) {
    const transaction = begin.apply(this, args);
    open.add(transaction);
    // Before the page can hear an answer.
    queueMicrotask(() => {
      if (open.has(transaction)) leftOpen += 1;
    });
    return transaction;
  });
  const commit = IDBTransaction.prototype.commit;
  vi.spyOn(IDBTransaction.prototype, 'commit').mockImplementation(function (this: IDBTransaction) {
    open.delete(this);
    commit.call(this);
  });
  await outbox.set('tx:1', 'write');
  expect(await outbox.keys()).toEqual(['taken:0', 'tx:1']);
  expect(await outbox.get('tx:1')).toBe('write');
  expect(await taken.all()).toEqual([{ id: '0', value: 'write' }]);
  expect(await countQueuedWrites('ada')).toBe(1);
  await outbox.delete('tx:1');
  expect(IDBDatabase.prototype.transaction).toHaveBeenCalledTimes(7);
  // Another tab's change waits behind it too, so it writes in a transaction of its own.
  await taken.forget('0', 'another');
  await taken.revise('0', (value) => `${value}, later`);
  await taken.forget('0', 'write, later');
  expect(await outbox.keys()).toEqual([]);
  expect(IDBDatabase.prototype.transaction).toHaveBeenCalledTimes(13);
  expect(leftOpen).toBe(0);
});

describe('an outbox whose connection the browser has closed', () => {
  const connections: IDBDatabase[] = [];
  const closeConnections = () => {
    for (const connection of connections) connection.close();
  };

  beforeEach(() => {
    connections.length = 0;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const open = indexedDB.open.bind(indexedDB);
    vi.spyOn(indexedDB, 'open').mockImplementation((...args) => {
      const request = open(...args);
      request.addEventListener('success', () => connections.push(request.result));
      return request;
    });
  });

  it('is opened again to read what it holds', async () => {
    const outbox = await openStorage('ada');
    await outbox.set('tx:1', 'write');
    closeConnections();
    expect(await outbox.keys()).toEqual(['tx:1']);
    closeConnections();
    expect(await outbox.get('tx:1')).toBe('write');
  });

  it('is opened again once for calls that overlap', async () => {
    const outbox = await openStorage('ada');
    await outbox.set('tx:1', 'write');
    closeConnections();
    await Promise.all([outbox.keys(), outbox.get('tx:1'), outbox.set('tx:2', 'write')]);
    // The one the browser closed, and the one that replaced it.
    expect(connections).toHaveLength(2);
  });

  it('is opened again to store and to remove a write', async () => {
    const outbox = await openStorage('ada');
    await outbox.set('tx:1', 'write');
    closeConnections();
    await outbox.set('tx:2', 'write');
    expect(await countQueuedWrites('ada')).toBe(2);
    closeConnections();
    await outbox.delete('tx:1');
    expect(await countQueuedWrites('ada')).toBe(1);
  });

  it('is never reported as empty when it cannot be opened again', async () => {
    const outbox = await openStorage('ada');
    await outbox.set('tx:1', 'write');
    closeConnections();
    const failure = new DOMException('Internal error opening backing store', 'UnknownError');
    vi.mocked(indexedDB.open).mockImplementation(() => {
      const request = { error: failure } as unknown as IDBOpenDBRequest;
      queueMicrotask(() => request.onerror?.(new Event('error')));
      return request;
    });
    await expect(outbox.keys()).rejects.toBe(failure);
    await expect(outbox.get('tx:1')).rejects.toBe(failure);
  });
});

it('tells when another tab has deleted it, and takes new writes from then on', async () => {
  const { storage, onDeleted } = await openOutbox('ada');
  const deleted = vi.fn();
  onDeleted(deleted);
  await storage.set('tx:1', 'agreed to lose');
  await deleteOutbox('ada');
  expect(deleted).toHaveBeenCalledOnce();
  // The account is back, and an open form is saved before the page loads again.
  await storage.set('tx:2', 'new');
  expect(await storage.keys()).toEqual(['tx:2']);
  expect(deleted).toHaveBeenCalledOnce();
});

describe('a write the server has taken', () => {
  /** Web Locks as browsers grant them to every tab: one holder per name, the rest in line. */
  beforeEach(() => {
    const lines = new Map<string, Promise<unknown>>();
    const request = (name: string, run: () => Promise<unknown>) => {
      const turn = (lines.get(name) ?? Promise.resolve()).then(run, run);
      lines.set(name, turn);
      return turn;
    };
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
  });
  afterEach(() => void Reflect.deleteProperty(navigator, 'locks'));

  const open = async (user: string) => {
    const { storage: outbox, taken } = await openOutbox(user);
    if (!taken) throw new Error('Nothing is kept');
    return { outbox, taken };
  };

  it('leaves the queue as it is kept, and counts as sent', async () => {
    const { outbox, taken } = await open('ada');
    await outbox.set('tx:1', '{"queued":1}');
    await outbox.set('tx:2', '{}');
    await taken.take('1', '{"taken":1}');
    expect(await countQueuedWrites('ada')).toBe(1);
    expect(await outbox.get('tx:1')).toBeNull();
    const kept = [{ id: '1', value: '{"taken":1}' }];
    expect(await taken.all()).toEqual(kept);
    // As another tab found it before this one stored it again.
    await taken.forget('1', '{"taken":0}');
    expect(await taken.all()).toEqual(kept);
    await taken.forget('1', '{"taken":1}');
    expect(await taken.all()).toEqual([]);
  });

  it('is kept in one go with the queued writes that change along with it', async () => {
    const { outbox, taken } = await open('ada');
    await outbox.set('tx:1', 'whole');
    await outbox.set('tx:2', 'left');
    await outbox.delete('tx:2');
    const { IDBDatabase } = await import('fake-indexeddb');
    const begun = vi.spyOn(IDBDatabase.prototype, 'transaction');
    const queued = new Map([
      ['1', 'rest'],
      ['2', 'late'],
    ]);
    await taken.take('1:7', 'part', queued);
    expect(begun).toHaveBeenCalledOnce();
    expect(await taken.all()).toEqual([{ id: '1:7', value: 'part' }]);
    expect(await outbox.get('tx:1')).toBe('rest');
    // It has left, so it must not be sent again.
    expect(await outbox.get('tx:2')).toBeNull();
  });

  it('stays queued if it cannot be kept', async () => {
    const { outbox, taken } = await open('ada');
    await outbox.set('tx:1', '{}');
    const { IDBObjectStore } = await import('fake-indexeddb');
    vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(function (
      this: IDBObjectStore,
    ) {
      this.transaction.abort();
      return {} as IDBRequest<undefined>;
    });
    await expect(taken.take('1', '{}')).rejects.toThrow();
    expect(await countQueuedWrites('ada')).toBe(1);
    expect(await taken.all()).toEqual([]);
  });

  it('is read and stored by one tab at a time, so that neither undoes the other', async () => {
    const tabs = [await open('ada'), await open('ada')] as const;
    await tabs[0].taken.take('1', '0');
    await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        tabs[index % 2]?.taken.revise('1', (value) => String(Number(value) + 1)),
      ),
    );
    expect(await tabs[0].taken.all()).toEqual([{ id: '1', value: '20' }]);
  });

  it('has its place kept, and changes stored, while another tab is busy with another one', async () => {
    const { outbox, taken } = await open('ada');
    for (const id of ['1', '2']) await taken.take(id, 'kept');
    void navigator.locks.request('dial-outbox-ada:taken:1', () => new Promise(() => {}));
    void taken.revise('1', () => 'later');
    await taken.revise('2', () => 'later');
    await outbox.set('tx:3', 'write');
    await taken.take('3', 'taken');
    expect(await taken.all()).toEqual([
      { id: '1', value: 'kept' },
      { id: '2', value: 'later' },
      { id: '3', value: 'taken' },
    ]);
  });

  it('does not come back once another tab has forgotten it', async () => {
    const tabs = [await open('ada'), await open('ada')] as const;
    for (const [first, second] of [tabs, [tabs[1], tabs[0]] as const]) {
      await first.taken.take('1', 'kept');
      const later = () => second.taken.revise('1', (value) => `${value}, later`);
      await Promise.all([later(), first.taken.forget('1'), later()]);
      await later();
      expect(await first.outbox.keys()).toEqual([]);
    }
  });

  it('is compared and forgotten without Web Locks too, where there is one page', async () => {
    Reflect.deleteProperty(navigator, 'locks');
    const { taken } = await open('ada');
    await taken.take('1', 'kept');
    await taken.revise('1', (value) => `${value}, later`);
    expect(await taken.all()).toEqual([{ id: '1', value: 'kept, later' }]);
    await taken.forget('1');
    expect(await taken.all()).toEqual([]);
  });

  it('is not put into the new outbox of an account that left and came back meanwhile', async () => {
    const { taken } = await open('ada');
    await taken.take('1', 'kept');
    let deleting: Promise<void> | undefined;
    const { IDBObjectStore } = await import('fake-indexeddb');
    const { get } = IDBObjectStore.prototype;
    // Another tab signs the account out while this one reads, and is heard of before the answer.
    vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(function (
      this: IDBObjectStore,
      key,
    ) {
      const request = get.call(this, key);
      Object.defineProperty(request, 'onsuccess', {
        set: (hear: () => void) =>
          request.addEventListener('success', () => {
            deleting = deleteOutbox('ada');
            void deleting.then(hear);
          }),
      });
      return request;
    });
    await taken.revise('1', (value) => `${value}, later`);
    expect(deleting).toBeDefined();
    expect(await indexedDB.databases()).toEqual([]);
  });

  it('is not queued again by a correction that was on its way', async () => {
    const { outbox, taken } = await open('ada');
    await outbox.set('tx:1', '{}');
    await outbox.set('tx:2', '{}');
    await taken.take('1', '{}');
    await outbox.delete('tx:2');
    await outbox.set('tx:1', '{"corrected":true}');
    await outbox.set('tx:2', '{"corrected":true}');
    expect(await countQueuedWrites('ada')).toBe(0);
  });

  it('is deleted with its own account’s outbox only', async () => {
    const [ada, bob] = [await open('ada'), await open('bob')];
    await ada.taken.take('1', 'ada');
    // An account that is not in use, so no page has its outbox open.
    const seeded = indexedDB.open('dial-outbox-bob', 1);
    await new Promise((resolve) => {
      seeded.onsuccess = resolve;
      seeded.onupgradeneeded = () => seeded.result.createObjectStore('transactions');
    });
    await new Promise<unknown>((resolve) => {
      const transaction = seeded.result.transaction('transactions', 'readwrite');
      transaction.objectStore('transactions').put('bob', 'taken:2');
      transaction.oncomplete = resolve;
    });
    seeded.result.close();
    await deleteOutbox('bob');
    expect(await bob.taken.all()).toEqual([]);
    expect(await ada.taken.all()).toEqual([{ id: '1', value: 'ada' }]);
  });

  describe('while its account is signing out', () => {
    const connections: IDBDatabase[] = [];
    let isSigningOut = false;

    async function kept() {
      const open = indexedDB.open.bind(indexedDB);
      vi.spyOn(indexedDB, 'open').mockImplementation((...args) => {
        const request = open(...args);
        request.addEventListener('success', () => connections.push(request.result));
        return request;
      });
      const { storage: outbox, taken } = await openOutbox('ada', () => isSigningOut);
      if (!taken) throw new Error('Nothing is kept');
      await taken.take('1', 'before');
      isSigningOut = true;
      return { outbox, taken };
    }
    const closeConnections = () => {
      for (const connection of connections.splice(0)) connection.close();
    };
    const left = async () => (await indexedDB.databases()).map(({ name }) => name);

    beforeEach(() => {
      connections.length = 0;
      isSigningOut = false;
    });

    it('lets a queued write be tried again if the sign-out is cut short', async () => {
      const outbox = await openStorage('ada', () => isSigningOut);
      await outbox.set('tx:1', 'first');
      isSigningOut = true;
      // The outbox sets no time for the next try when this fails.
      await outbox.set('tx:1', 'tried once');
      await expect(outbox.set('tx:2', 'new')).rejects.toThrow('signing out');
      // Another page finds it there.
      isSigningOut = false;
      const next = await openStorage('ada', () => isSigningOut);
      expect(await next.get('tx:1')).toBe('first');
      isSigningOut = true;
      await next.set('tx:1', 'tried twice');
      expect(await outbox.keys()).toEqual(['tx:1']);
    });

    it('goes with the outbox if it is stored again before the page closes', async () => {
      const { taken } = await kept();
      deleteOutbox('ada');
      await taken.take('1', 'again').catch(() => {});
      closeConnections();
      await vi.waitFor(async () => expect(await left()).toEqual([]));
    });

    it('does not bring the outbox back over a connection the browser has closed', async () => {
      const { taken } = await kept();
      closeConnections();
      deleteOutbox('ada');
      await taken.take('1', 'again').catch(() => {});
      closeConnections();
      await vi.waitFor(async () => expect(await left()).toEqual([]));
    });

    it.each(['before it is compared', 'while it is'])(
      'does not come back with its place, if the sign-out starts %s',
      async (when) => {
        const { taken } = await kept();
        const signOut = () => {
          isSigningOut = true;
          void deleteOutbox('ada');
        };
        isSigningOut = false;
        if (when === 'before it is compared') signOut();
        const revised = taken.revise('1', (value) => {
          signOut();
          return `${value}, later`;
        });
        await expect(revised).rejects.toThrow('signing out');
        closeConnections();
        await vi.waitFor(async () => expect(await left()).toEqual([]));
      },
    );

    it('nor does a queued write that is stored again, or a write that is forgotten', async () => {
      const { outbox, taken } = await kept();
      closeConnections();
      deleteOutbox('ada');
      await outbox.set('tx:2', 'corrected').catch(() => {});
      await taken.forget('1').catch(() => {});
      closeConnections();
      await vi.waitFor(async () => expect(await left()).toEqual([]));
    });
  });
});
