import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type SuccessContext = { response: Response; request: { url: string }; data: unknown };
const mocks = vi.hoisted(() => ({
  success: undefined as ((context: SuccessContext) => void) | undefined,
  serverSignOut: vi.fn(async () => ({})),
  assign: vi.fn((_url: string | URL) => {}),
  reload: vi.fn(() => {}),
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
vi.mock('./pageLoad', () => ({ loadPage: mocks.assign, reloadPage: mocks.reload }));

const first = { id: 'first-user', name: 'First', email: 'first@example.com' };
const second = { id: 'second-user', name: '', email: 'second@example.com' };

let auth: typeof import('./auth');
let accounts: typeof import('./accounts');
let reloads: typeof import('./useUpdateReloadBlocked');
const { assign, reload } = mocks;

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
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}')),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('signing out', () => {
  it('signs out another account, and stays on this page', async () => {
    await signInBoth();
    const fetchMock = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);

    const account = auth.getAccounts().find(({ user }) => user.id === first.id);
    if (!account) throw new Error('First account is not listed');
    // Another tab most recently selected the account being removed.
    auth.activateAccount(first.id);
    await accounts.signOutAccount(account);

    expect(fetchMock).toHaveBeenCalledWith(
      'http://server/api/auth/sign-out',
      expect.objectContaining({
        credentials: 'omit',
        headers: expect.objectContaining({ Authorization: 'Bearer first-token' }),
      }),
    );
    expect(auth.getAccounts()).toEqual([{ user: second, token: 'second-token' }]);
    expect(auth.getSignedInUser()).toEqual(second);
    expect(assign).not.toHaveBeenCalled();
    sessionStorage.clear();
    await load();
    expect(auth.getSignedInUser()).toEqual(second);
  });

  it('removes the brew timer of the account that leaves, and no other', async () => {
    await signInBoth();
    for (const { id } of [first, second]) localStorage.setItem(`dial-brew-timer:${id}`, '{}');
    const account = auth.getAccounts().find(({ user }) => user.id === first.id);
    if (!account) throw new Error('First account is not listed');
    await accounts.signOutAccount(account);
    expect(localStorage.getItem('dial-brew-timer:first-user')).toBeNull();
    expect(localStorage.getItem('dial-brew-timer:second-user')).toBe('{}');
    await accounts.signOutCurrentAccount();
    expect(localStorage.getItem('dial-brew-timer:second-user')).toBeNull();
  });

  it('keeps a new session when it replaces one still signing out', async () => {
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
    const leaving = accounts.signOutAccount(account);
    signIn('fresh-token', first);
    finish();
    await leaving;
    expect(auth.getAccounts()).toContainEqual({ user: first, token: 'fresh-token' });
  });

  it('carries on as the account left after signing out the one in use', async () => {
    await signInBoth();
    await accounts.signOutCurrentAccount();
    expect(mocks.serverSignOut).toHaveBeenCalledOnce();
    expect(auth.getAccounts()).toEqual([{ user: first, token: 'first-token' }]);
    expect(localStorage.getItem('dial-auth-token')).toBe('first-token');
    // One account left: its addresses carry no number.
    expect(assign).toHaveBeenCalledWith('/');
  });

  it('goes to sign in once no account is left', async () => {
    await load();
    signIn('first-token', first);
    await load();
    await accounts.signOutCurrentAccount();
    expect(auth.getAccounts()).toEqual([]);
    expect(assign).toHaveBeenCalledWith('/login');
  });

  describe('cut short', () => {
    /** Another tab is signing this page's account out, and holds the lock until `end`. */
    async function signingOutElsewhere() {
      let end = () => {};
      const held = new Promise<void>((resolve) => {
        end = resolve;
      });
      Object.defineProperty(navigator, 'locks', {
        configurable: true,
        value: {
          request: async (name: string, run: () => unknown) => {
            if (name.endsWith(':running')) await held;
            return run();
          },
        },
      });
      await signInBoth();
      const mark = auth.removedKey(second.id);
      localStorage.setItem(mark, 'true');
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
    vi.useFakeTimers();
    try {
      const stop = accounts.followAccountChanges();
      await vi.advanceTimersByTimeAsync(20_000);
      expect(localStorage.getItem(auth.removedKey(second.id))).toBe('true');
      await vi.advanceTimersByTimeAsync(15_000);
      expect(localStorage.getItem(auth.removedKey(second.id))).toBeNull();
      stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('that finished leaves no mark once the app next starts', async () => {
    await signInBoth();
    localStorage.setItem(auth.removedKey('gone'), 'true');
    // Cut short, or signed in again: for the page that shows it to look at.
    localStorage.setItem(auth.removedKey(first.id), 'true');
    await accounts.finishSignOuts();
    expect(localStorage.getItem(auth.removedKey('gone'))).toBeNull();
    expect(localStorage.getItem(auth.removedKey(first.id))).toBe('true');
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

    release();
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith('/'));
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
