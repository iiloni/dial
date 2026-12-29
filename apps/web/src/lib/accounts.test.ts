import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type SuccessContext = { response: Response; request: { url: string }; data: unknown };
const mocks = vi.hoisted(() => ({
  success: undefined as ((context: SuccessContext) => void) | undefined,
  serverSignOut: vi.fn(async () => ({})),
  assign: vi.fn((_url: string | URL) => {}),
  reload: vi.fn(() => {}),
  clearLocalData: vi.fn(async (_userId: string, _goesOn: () => Promise<boolean>) => {}),
  countQueuedWrites: vi.fn(async (_userId: string) => 0),
  storing: vi.fn(async () => {}),
}));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));
vi.mock('./serverUrl', () => ({ getServerUrl: () => 'http://server' }));
vi.mock('better-auth/react', () => ({
  createAuthClient: (options: {
    fetchOptions: { onSuccess: (context: SuccessContext) => void };
  }) => {
    mocks.success = options.fetchOptions.onSuccess;
    return { signOut: mocks.serverSignOut };
  },
}));
vi.mock('./collections', () => ({ waitForPendingWritesStored: () => mocks.storing() }));
vi.mock('./localData', () => ({ clearLocalData: mocks.clearLocalData }));
vi.mock('./localStore', () => ({
  countQueuedWrites: mocks.countQueuedWrites,
  deleteLocalDatabase: async () => {},
  deleteOutbox: async () => {},
  isInUse: (error: unknown) => error instanceof DOMException,
}));
vi.mock('./pageLoad', () => ({ loadPage: mocks.assign, reloadPage: mocks.reload }));

const first = { id: 'first-user', name: 'First', email: 'first@example.com' };
const second = { id: 'second-user', name: '', email: 'second@example.com' };

let auth: typeof import('./auth');
let accounts: typeof import('./accounts');
let reloads: typeof import('./useUpdateReloadBlocked');
const { assign, reload } = mocks;

/** Whose data was deleted, in order. */
const cleared = () => mocks.clearLocalData.mock.calls.map(([userId]) => userId);

/** Loads the page again, at `path`: a page keeps the account it was loaded for until then. */
async function load(path = '/') {
  window.history.replaceState(null, '', path);
  vi.resetModules();
  auth = await import('./auth');
  accounts = await import('./accounts');
  reloads = await import('./useUpdateReloadBlocked');
}

function signIn(token: string, user: typeof first) {
  mocks.success?.({
    response: new Response(null, { headers: { 'set-auth-token': token } }),
    request: { url: 'http://server/api/auth/sign-in/email' },
    data: { user },
  });
}

/** Both accounts signed in, on a page loaded for the second. */
async function signInBoth() {
  await load();
  signIn('first-token', first);
  await load();
  signIn('second-token', second);
  await load();
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.clearAllMocks();
  mocks.storing.mockReset().mockResolvedValue();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}')),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('signing out', () => {
  it('signs out another account, deleting only its data, and stays on this page', async () => {
    await signInBoth();
    const fetchMock = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);

    const account = auth.getAccounts().find(({ user }) => user.id === first.id);
    if (!account) throw new Error('First account is not listed');
    // Another tab most recently selected the account being removed.
    auth.activateAccount(first.id);
    await accounts.signOutAccount(account, null);

    expect(fetchMock).toHaveBeenCalledWith(
      'http://server/api/auth/sign-out',
      expect.objectContaining({
        credentials: 'omit',
        headers: expect.objectContaining({ Authorization: 'Bearer first-token' }),
      }),
    );
    expect(cleared()).toEqual([first.id]);
    expect(auth.getAccounts()).toEqual([{ user: second, token: 'second-token' }]);
    expect(auth.getSignedInUser()).toEqual(second);
    expect(assign).not.toHaveBeenCalled();
    sessionStorage.clear();
    await load();
    expect(auth.getSignedInUser()).toEqual(second);
  });

  it('removes the brew timer of the account that leaves, and no other', async () => {
    const real = await vi.importActual<typeof import('./localData')>('./localData');
    mocks.clearLocalData.mockImplementation(real.clearLocalData);
    await signInBoth();
    for (const { id } of [first, second]) localStorage.setItem(`dial-brew-timer:${id}`, '{}');
    const account = auth.getAccounts().find(({ user }) => user.id === first.id);
    if (!account) throw new Error('First account is not listed');
    await accounts.signOutAccount(account, null);
    expect(localStorage.getItem('dial-brew-timer:first-user')).toBeNull();
    expect(localStorage.getItem('dial-brew-timer:second-user')).toBe('{}');
    await accounts.signOutCurrentAccount(null);
    expect(localStorage.getItem('dial-brew-timer:second-user')).toBeNull();
    mocks.clearLocalData.mockReset().mockResolvedValue();
  });

  it('keeps a new session and its data when it replaces one still signing out', async () => {
    await signInBoth();
    const account = auth.getAccounts()[0];
    if (!account) throw new Error('Missing account');
    let finish = () => {};
    const response = new Promise<void>((resolve) => {
      finish = resolve;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => response),
    );
    const leaving = accounts.signOutAccount(account, null);
    signIn('fresh-token', first);
    finish();
    await leaving;
    // Stored a moment later, for a tab that is slow to hear of it.
    await vi.waitFor(
      () => expect(auth.getAccounts()).toContainEqual({ user: first, token: 'fresh-token' }),
      { timeout: 3000 },
    );
    expect(mocks.clearLocalData).not.toHaveBeenCalled();
  });

  it('carries on as the account left after signing out the one in use', async () => {
    await signInBoth();
    await accounts.signOutCurrentAccount(null);
    expect(mocks.serverSignOut).toHaveBeenCalledOnce();
    expect(auth.getAccounts()).toEqual([{ user: first, token: 'first-token' }]);
    expect(localStorage.getItem('dial-auth-token')).toBe('first-token');
    // One account left: its addresses carry no number.
    expect(assign).toHaveBeenCalledWith('/');
  });

  it('forgets the session before the data, so that one cut short has lost nothing', async () => {
    await signInBoth();
    const listed: string[][] = [];
    mocks.clearLocalData.mockImplementation(async () => {
      listed.push(auth.getAccounts().map(({ user }) => user.id));
    });
    const other = auth.getAccounts().find(({ user }) => user.id === first.id);
    if (!other) throw new Error('First account is not listed');
    await accounts.signOutAccount(other, null);
    await accounts.signOutCurrentAccount(null);
    expect(cleared()).toEqual([first.id, second.id]);
    expect(listed).toEqual([[second.id], []]);
    mocks.clearLocalData.mockReset().mockResolvedValue();
  });

  it('finishes although another tab still has the database open', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await signInBoth();
    mocks.clearLocalData.mockRejectedValueOnce(new Error('In use'));
    await accounts.signOutCurrentAccount(null);
    expect(auth.getAccounts()).toEqual([{ user: first, token: 'first-token' }]);
    expect(assign).toHaveBeenCalledWith('/');
    // Still to be deleted: by that tab as it leaves, or the next page to load.
    expect(localStorage.getItem(auth.removedKey(second.id))).toBe('true');
    warn.mockRestore();
  });

  it('goes to sign in once no account is left', async () => {
    await load();
    signIn('first-token', first);
    await load();
    await accounts.signOutCurrentAccount(null);
    expect(auth.getAccounts()).toEqual([]);
    expect(assign).toHaveBeenCalledWith('/login');
  });

  describe('cut short', () => {
    /** Another tab is signing this page's account out, and holds the lock until `end`. */
    async function signingOutElsewhere(as = 'true') {
      let end = () => {};
      const held = new Promise<void>((resolve) => {
        end = resolve;
      });
      Object.defineProperty(navigator, 'locks', {
        configurable: true,
        value: {
          request: async (
            name: string,
            options: unknown,
            run = options as (lock: object) => unknown,
          ) => {
            if (name.endsWith(':running')) await held;
            return run({});
          },
        },
      });
      await signInBoth();
      const mark = auth.removedKey(second.id);
      localStorage.setItem(mark, as);
      const stop = accounts.followAccountChanges();
      return { end, stop, marked: () => localStorage.getItem(mark) === 'true' };
    }
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => {
      vi.useRealTimers();
      Reflect.deleteProperty(navigator, 'locks');
    });

    it('lets the account carry on, but not while a tab is still at it', async () => {
      const { end, stop, marked } = await signingOutElsewhere();
      await vi.advanceTimersByTimeAsync(20_000);
      expect(marked()).toBe(true);
      end();
      await vi.advanceTimersByTimeAsync(2000);
      expect(marked()).toBe(false);
      expect(auth.getAccounts()).toHaveLength(2);
      stop();
    });

    it('is dropped before the next page opens the account’s data', async () => {
      const { end, stop, marked } = await signingOutElsewhere();
      stop();
      await load();
      let started = false;
      const start = accounts.finishSignOuts().then(() => {
        started = true;
      });
      end();
      await vi.advanceTimersByTimeAsync(500);
      expect(started).toBe(false);
      await vi.advanceTimersByTimeAsync(1000);
      await start;
      expect(marked()).toBe(false);
      expect(mocks.clearLocalData).not.toHaveBeenCalled();
      expect(reload).not.toHaveBeenCalled();
    });

    it('while it counted the changes lets the account go on too', async () => {
      const { end, stop } = await signingOutElsewhere('counting 1');
      await vi.advanceTimersByTimeAsync(20_000);
      expect(localStorage.getItem(auth.removedKey(second.id))).toBe('counting 1');
      end();
      await vi.advanceTimersByTimeAsync(2000);
      expect(localStorage.getItem(auth.removedKey(second.id))).toBeNull();
      expect(auth.getAccounts()).toHaveLength(2);
      stop();
    });

    it('is not what a finished sign-out was, though its last change arrives late', async () => {
      const { end, stop, marked } = await signingOutElsewhere();
      end();
      await vi.advanceTimersByTimeAsync(100);
      auth.forgetAccount(second.id);
      await vi.advanceTimersByTimeAsync(2000);
      expect(marked()).toBe(true);
      stop();
    });
  });

  it('that may still be running is given time before it is dropped where there are no locks', async () => {
    await signInBoth();
    localStorage.setItem(auth.removedKey(second.id), 'true');
    await load();
    // Not waited for, so the page opens without what is queued, and loads again to show it.
    await accounts.finishSignOuts();
    vi.useFakeTimers();
    try {
      const stop = accounts.followAccountChanges();
      await vi.advanceTimersByTimeAsync(20_000);
      expect(localStorage.getItem(auth.removedKey(second.id))).toBe('true');
      expect(reload).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(15_000);
      expect(localStorage.getItem(auth.removedKey(second.id))).toBeNull();
      expect(reload).toHaveBeenCalledOnce();
      stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('that was cut short does not cost a change that only this page has, without locks', async () => {
    await signInBoth();
    localStorage.setItem(auth.removedKey(second.id), 'true');
    await load();
    await accounts.finishSignOuts();
    mocks.storing.mockRejectedValue(new Error('Not stored'));
    vi.useFakeTimers();
    try {
      const stop = accounts.followAccountChanges();
      await vi.advanceTimersByTimeAsync(35_000);
      expect(localStorage.getItem(auth.removedKey(second.id))).toBeNull();
      expect(mocks.storing).toHaveBeenCalledOnce();
      expect(reload).not.toHaveBeenCalled();
      stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('that begins to count is not dropped in place of one that was cut short, without locks', async () => {
    await signInBoth();
    const mark = auth.removedKey(second.id);
    localStorage.setItem(mark, 'counting 1');
    vi.useFakeTimers();
    try {
      const stop = accounts.followAccountChanges();
      await vi.advanceTimersByTimeAsync(20_000);
      localStorage.setItem(mark, 'counting 2');
      await vi.advanceTimersByTimeAsync(15_000);
      expect(localStorage.getItem(mark)).toBe('counting 2');
      await vi.advanceTimersByTimeAsync(30_000);
      expect(localStorage.getItem(mark)).toBeNull();
      stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('that left data behind is finished when the app next starts, or the time after', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await signInBoth();
    localStorage.setItem(auth.removedKey('gone'), 'true');
    mocks.clearLocalData.mockRejectedValueOnce(new Error('In use'));
    await accounts.finishSignOuts();
    expect(localStorage.getItem(auth.removedKey('gone'))).toBe('true');
    await accounts.finishSignOuts();
    expect(localStorage.getItem(auth.removedKey('gone'))).toBeNull();
    expect(cleared()).toEqual(['gone', 'gone']);
    warn.mockRestore();
  });

  describe('that left data still in use by a tab that is closing', () => {
    const inUse = () => new DOMException('In use', 'NoModificationAllowedError');
    const marked = (userId: string) => localStorage.getItem(auth.removedKey(userId)) === 'true';
    let warn: ReturnType<typeof vi.spyOn>;
    beforeEach(async () => {
      warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      await signInBoth();
      localStorage.setItem(auth.removedKey('gone'), 'true');
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
      warn.mockRestore();
      mocks.clearLocalData.mockReset().mockResolvedValue();
    });

    it('deletes it a moment later, and the app starts meanwhile', async () => {
      mocks.clearLocalData.mockRejectedValueOnce(inUse());
      // No time passes here, so this would never end if a start waited.
      await accounts.finishSignOuts();
      expect(marked('gone')).toBe(true);
      await vi.advanceTimersByTimeAsync(200);
      expect(marked('gone')).toBe(false);
      expect(mocks.clearLocalData).toHaveBeenCalledTimes(2);
      expect(warn).not.toHaveBeenCalled();
    });

    it('deletes it a moment after another account signs out, which loads no page', async () => {
      mocks.clearLocalData.mockRejectedValueOnce(inUse()).mockRejectedValueOnce(inUse());
      await accounts.signOutAccount({ user: first, token: 'first-token' }, null);
      expect(auth.getAccounts()).toEqual([{ user: second, token: 'second-token' }]);
      expect(marked(first.id)).toBe(true);
      await vi.advanceTimersByTimeAsync(3000);
      expect(marked(first.id)).toBe(false);
      expect(assign).not.toHaveBeenCalled();
    });

    it('leaves it to the next start if it is never let go, and holds up no other', async () => {
      localStorage.setItem(auth.removedKey('other'), 'true');
      mocks.clearLocalData.mockImplementation(async (userId) => {
        if (userId === 'gone') throw inUse();
      });
      await accounts.finishSignOuts();
      expect(marked('other')).toBe(false);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(marked('gone')).toBe(true);
      expect(warn).toHaveBeenCalledOnce();
      expect(cleared().filter((userId) => userId === 'gone')).toHaveLength(4);
    });

    it('tries only once when it fails for another reason', async () => {
      mocks.clearLocalData.mockRejectedValue(new Error('Broken'));
      await accounts.finishSignOuts();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(mocks.clearLocalData).toHaveBeenCalledOnce();
      expect(warn).toHaveBeenCalledOnce();
    });

    it('keeps the data of an account that has signed in again', async () => {
      mocks.clearLocalData.mockRejectedValue(inUse());
      await accounts.finishSignOuts();
      expect(mocks.clearLocalData).toHaveBeenCalledOnce();
      signIn('new-token', { id: 'gone', name: '', email: 'gone@example.com' });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(mocks.clearLocalData).toHaveBeenCalledOnce();
    });

    it('takes the lock of the account for each try, and not between them', async () => {
      let held = 0;
      const tries: number[] = [];
      Object.defineProperty(navigator, 'locks', {
        configurable: true,
        value: {
          request: async (name: string, _: object, run: (lock: object) => Promise<unknown>) => {
            if (name !== auth.removedKey('gone')) return run({});
            held += 1;
            try {
              return await run({});
            } finally {
              held -= 1;
            }
          },
        },
      });
      try {
        mocks.clearLocalData.mockImplementation(async () => {
          tries.push(held);
          throw inUse();
        });
        await accounts.finishSignOuts();
        expect(held).toBe(0);
        await vi.advanceTimersByTimeAsync(50);
        expect(held).toBe(0);
        await vi.advanceTimersByTimeAsync(3000);
        expect(tries).toEqual([1, 1, 1, 1]);
      } finally {
        Reflect.deleteProperty(navigator, 'locks');
      }
    });
  });

  it('that finished leaves no mark once the app next starts', async () => {
    await signInBoth();
    localStorage.setItem(auth.removedKey('gone'), 'true');
    // Cut short, or signed in again: for the page that shows it to look at.
    localStorage.setItem(auth.removedKey(first.id), 'true');
    await accounts.finishSignOuts();
    expect(localStorage.getItem(auth.removedKey('gone'))).toBeNull();
    expect(localStorage.getItem(auth.removedKey(first.id))).toBe('true');
    expect(cleared()).toEqual(['gone']);
  });
});

describe.each([
  ['in use', 1],
  ['not in use', 0],
])('the changes of an account %s, counted again as its sign-out is confirmed', (_, index) => {
  async function open() {
    await signInBoth();
    const account = auth.getAccounts()[index];
    if (!account) throw new Error('Missing account');
    const mark = `dial-account-removed:${account.user.id}`;
    return { account, marked: () => localStorage.getItem(mark) };
  }
  function expectNothingDone() {
    expect(mocks.serverSignOut).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(mocks.clearLocalData).not.toHaveBeenCalled();
    expect(auth.getAccounts()).toHaveLength(2);
    expect(assign).not.toHaveBeenCalled();
  }

  it('stop it when there are more, and the account stays as it was', async () => {
    const { account, marked } = await open();
    const seen: (string | null)[] = [];
    mocks.countQueuedWrites.mockImplementationOnce(async () => {
      seen.push(marked());
      return 3;
    });
    expect(await accounts.signOutAccount(account, 2)).toEqual({ pending: 3 });
    // No tab saves any while they are counted, and none takes that for a sign-out.
    expect(seen).toEqual([expect.stringMatching(/^counting /)]);
    expect(marked()).toBeNull();
    expectNothingDone();
  });

  it('stop it when they cannot be counted', async () => {
    const { account, marked } = await open();
    mocks.countQueuedWrites.mockRejectedValueOnce(new Error('Locked'));
    expect(await accounts.signOutAccount(account, 2)).toEqual({ pending: null });
    expect(marked()).toBeNull();
    expectNothingDone();
  });

  it.each([
    ['as many', 2],
    ['fewer', 1],
  ])('do not stop it when there are %s', async (_, count) => {
    const { account } = await open();
    mocks.countQueuedWrites.mockResolvedValueOnce(count);
    expect(await accounts.signOutAccount(account, 2)).toBeNull();
    expect(auth.getAccounts()).toHaveLength(1);
  });

  it('are not counted when any number may be lost', async () => {
    const { account } = await open();
    expect(await accounts.signOutAccount(account, null)).toBeNull();
    expect(mocks.countQueuedWrites).not.toHaveBeenCalled();
    expect(auth.getAccounts()).toHaveLength(1);
  });

  it('are let go of when it fails, for them to be sent', async () => {
    const { account, marked } = await open();
    const seen: (string | null)[] = [];
    const { onSignOutMark } = await import('./signOutMark');
    const stop = onSignOutMark(() => seen.push(marked()));
    const broken = () => {
      throw new Error('Broken');
    };
    if (index === 1) mocks.serverSignOut.mockImplementationOnce(broken);
    else vi.stubGlobal('fetch', vi.fn(broken));
    await expect(accounts.signOutAccount(account, null)).rejects.toThrow('Broken');
    stop();
    // This tab hears of both, which the browser would not tell it.
    expect(seen).toEqual(['true', null]);
    expect(mocks.clearLocalData).not.toHaveBeenCalled();
    expect(auth.getAccounts()).toHaveLength(2);
  });
});

describe('changes a sign-out would delete', () => {
  it('are counted in the store of an account this page has not opened', async () => {
    await signInBoth();
    const { updateSyncStatus } = await import('./syncStatus');
    updateSyncStatus({ pending: 5 });
    mocks.countQueuedWrites.mockResolvedValueOnce(2);
    const [other, current] = auth.getAccounts();
    if (!other || !current) throw new Error('Missing accounts');
    expect(await accounts.unsyncedChanges(other)).toBe(2);
    // Those of the account showing may not be stored, as without IndexedDB.
    mocks.countQueuedWrites.mockResolvedValueOnce(2);
    expect(await accounts.unsyncedChanges(current)).toBe(5);
    mocks.countQueuedWrites.mockResolvedValueOnce(7);
    expect(await accounts.unsyncedChanges(current)).toBe(7);
    // Or another tab keeps its outbox, and this one's are besides those in it.
    updateSyncStatus({ sharedTab: true });
    mocks.countQueuedWrites.mockResolvedValueOnce(7);
    expect(await accounts.unsyncedChanges(current)).toBe(12);
    mocks.countQueuedWrites.mockRejectedValueOnce(new Error('Locked'));
    await expect(accounts.unsyncedChanges(current)).rejects.toThrow('Locked');
  });
});

/** A sign-in does not wait for good for a tab that is stuck (`storeSession`). */
describe('an account that signs in again while a tab is deleting its data', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    mocks.clearLocalData.mockReset().mockResolvedValue();
  });

  /** Has the deletion hang after its first step, and the account sign in again before it goes on. */
  async function signInDuring(user: typeof first, begin: () => unknown) {
    let goOn = () => {};
    let deleted: string[] = [];
    mocks.clearLocalData.mockImplementationOnce(async (_, goesOn) => {
      deleted = ['the outbox'];
      await new Promise<void>((resolve) => {
        goOn = resolve;
      });
      if (await goesOn()) deleted.push('the database');
    });
    void begin();
    await vi.advanceTimersByTimeAsync(100);
    expect(deleted).toEqual(['the outbox']);
    signIn('new-token', user);
    await vi.advanceTimersByTimeAsync(1100);
    goOn();
    await vi.advanceTimersByTimeAsync(5000);
    expect(deleted).toEqual(['the outbox']);
    expect(auth.getAccounts()).toContainEqual({ user, token: 'new-token' });
    expect(localStorage.getItem(auth.removedKey(user.id))).toBeNull();
  }

  it('keeps what is new when it was the account in use', async () => {
    await signInBoth();
    await signInDuring(second, () => accounts.signOutCurrentAccount(null));
    // What the page had is gone.
    expect(assign).toHaveBeenCalledOnce();
  });

  it('keeps what is new when it was another account', async () => {
    await signInBoth();
    await signInDuring(first, () =>
      accounts.signOutAccount({ user: first, token: 'first-token' }, null),
    );
    expect(assign).not.toHaveBeenCalled();
  });

  it('keeps what is new when a later start was finishing its sign-out', async () => {
    await signInBoth();
    auth.forgetAccount(first.id);
    localStorage.setItem(auth.removedKey(first.id), 'true');
    await signInDuring(first, () => accounts.finishSignOuts());
  });

  it('keeps what is new when a tab that showed it was leaving', async () => {
    await signInBoth();
    localStorage.setItem(auth.removedKey(second.id), 'true');
    auth.forgetAccount(second.id);
    const stop = accounts.followAccountChanges();
    await signInDuring(second, () =>
      window.dispatchEvent(new StorageEvent('storage', { storageArea: localStorage })),
    );
    expect(assign).toHaveBeenCalledWith('/');
    stop();
  });

  it('keeps the new mark of a count that began since', async () => {
    await signInBoth();
    const mark = auth.removedKey('gone');
    localStorage.setItem(mark, 'true');
    mocks.clearLocalData.mockImplementationOnce(async () =>
      localStorage.setItem(mark, 'counting 1'),
    );
    await accounts.finishSignOuts();
    expect(localStorage.getItem(mark)).toBe('counting 1');
  });
});

describe('a page that starts while another tab is stuck in a sign-out', () => {
  /** Another tab has every lock whose name ends so, for good. */
  function holdLocks(end: string) {
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: async (
          name: string,
          { ifAvailable, steal }: LockOptions,
          run: (lock: object | null) => unknown,
        ) => {
          if (!name.endsWith(end) || steal) return run({});
          if (ifAvailable) return run(null);
          return new Promise(() => {});
        },
      },
    });
  }
  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(navigator, 'locks');
  });

  it('does not wait for it to delete the account’s data, nor deletes that itself', async () => {
    await signInBoth();
    const mark = auth.removedKey('gone');
    localStorage.setItem(mark, 'true');
    holdLocks(mark);
    vi.useFakeTimers();
    await accounts.finishSignOuts();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mocks.clearLocalData).not.toHaveBeenCalled();
    expect(localStorage.getItem(mark)).toBe('true');
  });

  it('does not wait on the sign-in page for one that has deleted nothing yet', async () => {
    await signInBoth();
    localStorage.setItem(auth.removedKey(second.id), 'true');
    await load('/login');
    holdLocks(':running');
    await accounts.finishSignOuts();
    expect(auth.getAccounts()).toHaveLength(2);
    expect(reload).not.toHaveBeenCalled();
  });

  it.each([
    ['the sign-in page', '/login', 0],
    ['a page that was gone back to, and opened without what is queued,', '/', 1],
  ])('has %s load again once that is over: %s', async (_, path, times) => {
    await signInBoth();
    const mark = auth.removedKey(second.id);
    localStorage.setItem(mark, 'true');
    await load('/login');
    let close = () => {};
    const open = new Promise<void>((resolve) => {
      close = resolve;
    });
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: async (
          name: string,
          options: unknown,
          run = options as (lock: object) => unknown,
        ) => {
          if (name.endsWith(':running')) await open;
          return run({});
        },
      },
    });
    vi.useFakeTimers();
    await accounts.finishSignOuts();
    // Within the page, as the browser does after a reload.
    window.history.replaceState(null, '', path);
    close();
    await vi.advanceTimersByTimeAsync(2000);
    expect(localStorage.getItem(mark)).toBeNull();
    expect(reload).toHaveBeenCalledTimes(times);
  });
});

describe('switching', () => {
  it('loads the other account’s address and says so once', async () => {
    await signInBoth();
    accounts.switchAccount(first.id, '/settings');
    expect(String(assign.mock.calls[0]?.[0])).toBe(`${window.location.origin}/u/1/settings`);
    expect(localStorage.getItem('dial-auth-token')).toBe('first-token');
    // The page keeps its own account until it loads again.
    expect(auth.getAuthToken()).toBe('second-token');
    await load('/u/1/settings');
    expect(auth.getSignedInUser()).toEqual(first);
    expect(accounts.arrivedBySwitching()).toBe(true);
    expect(accounts.arrivedBySwitching()).toBe(false);
  });

  it('does nothing for the account showing or one not signed in', async () => {
    await signInBoth();
    accounts.switchAccount(second.id);
    accounts.switchAccount('nobody');
    expect(assign).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('following other tabs', () => {
  it('leaves an account signed out elsewhere once no draft is open', async () => {
    await signInBoth();
    const stop = accounts.followAccountChanges();
    const release = reloads.holdUpdateReload();
    // Another tab signs the second account out.
    localStorage.setItem(`dial-account-removed:${second.id}`, 'true');
    localStorage.setItem('dial-accounts', JSON.stringify([{ user: first, token: 'first-token' }]));
    localStorage.setItem('dial-auth-token', 'first-token');
    localStorage.setItem('dial-user', JSON.stringify(first));
    localStorage.setItem('dial-active-account', first.id);
    window.dispatchEvent(new StorageEvent('storage', { storageArea: localStorage }));
    await vi.dynamicImportSettled();
    expect(assign).not.toHaveBeenCalled();

    expect(mocks.clearLocalData).not.toHaveBeenCalled();
    let deleted = () => {};
    mocks.clearLocalData.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        deleted = resolve;
      }),
    );
    release();
    // The tab that signed it out could not delete a database this one had open.
    await vi.waitFor(() => expect(cleared()).toEqual([second.id]));
    expect(assign).not.toHaveBeenCalled();
    deleted();
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith('/'));
    stop();
  });

  it('loads again once no draft is open when the account has left and is back', async () => {
    await signInBoth();
    const stop = accounts.followAccountChanges();
    const release = reloads.holdUpdateReload();
    const listed = localStorage.getItem('dial-accounts');
    const storageChanged = () =>
      window.dispatchEvent(new StorageEvent('storage', { storageArea: localStorage }));
    localStorage.setItem(`dial-account-removed:${second.id}`, 'true');
    auth.forgetAccount(second.id);
    storageChanged();
    // It signs in again there. What this page shows was deleted all the same.
    localStorage.removeItem(`dial-account-removed:${second.id}`);
    localStorage.setItem('dial-accounts', listed ?? '');
    storageChanged();
    await vi.dynamicImportSettled();
    expect(reload).not.toHaveBeenCalled();
    // What the draft became has to be stored first, and by then there can be another.
    let store = () => {};
    const storing = () =>
      new Promise<void>((resolve) => {
        store = resolve;
      });
    mocks.storing.mockImplementationOnce(storing).mockRejectedValueOnce(new Error('Not yet'));
    release();
    await vi.waitFor(() => expect(mocks.storing).toHaveBeenCalledOnce());
    const releaseNext = reloads.holdUpdateReload();
    store();
    await vi.dynamicImportSettled();
    expect(reload).not.toHaveBeenCalled();
    releaseNext();
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce(), { timeout: 4000 });
    expect(mocks.storing).toHaveBeenCalledTimes(3);
    expect(mocks.clearLocalData).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
    stop();
  });

  /** What a tab hears that the browser had frozen while the account left and came back. */
  function thaw() {
    const key = 'dial-accounts';
    const listed = localStorage.getItem(key);
    const without = JSON.stringify([{ user: first, token: 'first-token' }]);
    for (const newValue of [without, listed])
      window.dispatchEvent(
        new StorageEvent('storage', { storageArea: localStorage, key, newValue }),
      );
  }

  it('loads again though it hears that the account left only once it is back', async () => {
    await signInBoth();
    const stop = accounts.followAccountChanges();
    thaw();
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(assign).not.toHaveBeenCalled();
    stop();
  });

  it('asks its user once whether to let go of what only this page has', async () => {
    await signInBoth();
    const stop = accounts.followAccountChanges();
    const { StayError } = await import('./leavePage');
    mocks.storing.mockRejectedValue(new StayError('Kept'));
    thaw();
    await vi.waitFor(() => expect(mocks.storing).toHaveBeenCalledOnce());
    await vi.dynamicImportSettled();
    window.dispatchEvent(new StorageEvent('storage', { storageArea: localStorage }));
    await vi.dynamicImportSettled();
    expect(mocks.storing).toHaveBeenCalledOnce();
    // It leaves and comes back once more.
    thaw();
    await vi.waitFor(() => expect(mocks.storing).toHaveBeenCalledTimes(2));
    expect(reload).not.toHaveBeenCalled();
    stop();
  });

  it('keeps the data of an account whose session only ended', async () => {
    await signInBoth();
    const stop = accounts.followAccountChanges();
    localStorage.setItem('dial-accounts', JSON.stringify([{ user: first, token: 'first-token' }]));
    localStorage.setItem('dial-auth-token', 'first-token');
    localStorage.setItem('dial-user', JSON.stringify(first));
    localStorage.setItem('dial-active-account', first.id);
    window.dispatchEvent(new StorageEvent('storage', { storageArea: localStorage }));
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith('/'));
    expect(mocks.clearLocalData).not.toHaveBeenCalled();
    stop();
  });

  it('stays when another tab only switches account', async () => {
    await signInBoth();
    const stop = accounts.followAccountChanges();
    auth.activateAccount(first.id);
    window.dispatchEvent(new StorageEvent('storage', { storageArea: localStorage }));
    await vi.dynamicImportSettled();
    expect(assign).not.toHaveBeenCalled();
    expect(auth.getSignedInUser()).toEqual(second);
    stop();
  });
});
