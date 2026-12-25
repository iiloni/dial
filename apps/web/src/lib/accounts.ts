import {
  type Account,
  accountPath,
  activateAccount,
  authClient,
  clearAuthToken,
  followAccountNumber,
  forgetAccount,
  getAccounts,
  getSignedInUser,
  pageAccountGone,
  removedKey,
  SWITCHED_KEY,
  withAccountStorage,
} from './auth';
import { clearBrewTimer } from './brewTimerKey';
import { loadPage, reloadPage } from './pageLoad';
import { getServerUrl } from './serverUrl';
import { isUpdateReloadBlocked, watchUpdateReloadBlocked } from './useUpdateReloadBlocked';

/**
 * Several accounts can be signed in on one device (Throw's ADR 0016). A tab shows one of them,
 * and tabs can show different accounts side by side. An account open in no tab keeps its
 * session until it is switched to.
 *
 * Of an account, the device keeps its session and its brew timer (`clearBrewTimer`). That, and what
 * sync adds, is deleted where a session is forgotten below: in both sign-outs, in `followAccountChanges` by the tab
 * that had it open, and in `finishSignOuts` for what those left behind.
 */

/** Changes the account this tab shows and loads `path` as it, with a full load. */
export function switchAccount(userId: string, path = '/') {
  if (userId === getSignedInUser()?.id || !activateAccount(userId)) return;
  sessionStorage.setItem(SWITCHED_KEY, 'true');
  const target = new URL(accountPath(userId, path), window.location.href);
  // A change of fragment alone loads nothing.
  if (target.pathname + target.search === window.location.pathname + window.location.search) {
    window.history.replaceState(window.history.state, '', target);
    reloadPage();
  } else loadPage(target);
}

// Who this page was loaded for, still known after the account has been signed out.
const pageUser = getSignedInUser();

const isLeaving = (userId: string) => localStorage.getItem(removedKey(userId)) === 'true';
const isListed = (userId: string) => getAccounts().some(({ user }) => user.id === userId);

/** Held by the tab that is signing the account out, so the browser lets go of it with the tab. */
const signOutLock = (userId: string) => `${removedKey(userId)}:running`;

/** Marks the account while `leave` signs it out. One that is still here afterwards is in use. */
function whileSigningOut(userId: string, leave: () => Promise<void>) {
  const run = async () => {
    localStorage.setItem(removedKey(userId), 'true');
    try {
      await leave();
    } finally {
      if (isListed(userId)) localStorage.removeItem(removedKey(userId));
    }
  };
  return navigator.locks ? navigator.locks.request(signOutLock(userId), run) : run();
}

/**
 * How long after a sign-out ended to look at what it left. Another tab's last changes to local
 * storage can arrive after its lock does, and a finished sign-out's mark has to stay.
 */
const SIGN_OUT_SETTLE_MS = 1000;

/** Without Web Locks nothing says that a sign-out has ended, so it gets the time one can take. */
const SIGN_OUT_LIMIT_MS = 30_000;

let resolving = false;

/**
 * Lets this page's account carry on after a sign-out that its tab did not live to finish. The
 * sign-out is dropped rather than finished: what is left can be signed out again.
 */
async function resolveInterruptedSignOut() {
  const userId = pageUser?.id;
  if (resolving || !userId || !isLeaving(userId)) return;
  resolving = true;
  const clear = async () => {
    await new Promise((resolve) => setTimeout(resolve, SIGN_OUT_SETTLE_MS));
    if (isListed(userId)) localStorage.removeItem(removedKey(userId));
  };
  try {
    // Waits for the tab that is signing it out to finish or close.
    if (navigator.locks) await navigator.locks.request(signOutLock(userId), clear);
    else {
      await new Promise((resolve) => setTimeout(resolve, SIGN_OUT_LIMIT_MS));
      await clear();
    }
  } catch {
    // The page is going away; the next one to load tries again.
  } finally {
    resolving = false;
  }
}

/**
 * Leaves an account that was signed out in another tab: this page loads again as another
 * account, or at sign-in, once it holds no open draft the load would drop. A switch in another
 * tab changes nothing here; a reorder there changes only the number in this page's address.
 */
export function followAccountChanges() {
  let stopWaiting: (() => void) | null = null;
  let leaving = false;
  const follow = () => {
    if (leaving || !pageAccountGone()) return;
    if (isUpdateReloadBlocked()) {
      stopWaiting ??= watchUpdateReloadBlocked(follow);
      return;
    }
    leaving = true;
    // Not a reload: the address names this account, and maybe a page the next cannot open.
    loadPage('/');
  };
  const onStorage = (event: StorageEvent) => {
    if (event.storageArea !== localStorage) return;
    followAccountNumber();
    follow();
    void resolveInterruptedSignOut();
  };
  window.addEventListener('storage', onStorage);
  void resolveInterruptedSignOut();
  return () => {
    window.removeEventListener('storage', onStorage);
    stopWaiting?.();
  };
}

/** Whether this page load is the one a switch asked for. True once. */
export function arrivedBySwitching() {
  const switched = sessionStorage.getItem(SWITCHED_KEY) === 'true';
  sessionStorage.removeItem(SWITCHED_KEY);
  return switched;
}

/**
 * Clears the marks finished sign-outs left for other tabs. Run as the app starts, signed in or
 * not, since a signed-out account is no longer listed for anyone to try again.
 */
export async function finishSignOuts() {
  const prefix = removedKey('');
  const userIds = Object.keys(localStorage)
    .filter((key) => key.startsWith(prefix))
    .map((key) => key.slice(prefix.length))
    // Another server's, in a development app that has been built for both.
    .filter((userId) => !userId.includes('/'));
  for (const userId of userIds) {
    await withAccountStorage(userId, () => {
      // One still listed was cut short (`resolveInterruptedSignOut`), or signed in again.
      if (!isLeaving(userId) || isListed(userId)) return;
      clearBrewTimer(userId);
      localStorage.removeItem(removedKey(userId));
    });
  }
}

/** Signs an account out of this device. */
export async function signOutAccount(account: Account) {
  if (account.user.id === getSignedInUser()?.id) return signOutCurrentAccount();
  const { id } = account.user;
  await whileSigningOut(id, async () => {
    // Offline the server keeps the session until it expires; the device forgets it either way.
    await fetch(`${getServerUrl()}/api/auth/sign-out`, {
      method: 'POST',
      // The browser's own cookie is another account's session.
      credentials: 'omit',
      headers: { Authorization: `Bearer ${account.token}`, 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(5000),
    }).catch(() => undefined);
    await withAccountStorage(id, () => {
      // A fresh sign-in can finish while the old session is being revoked remotely.
      if (!isLeaving(id)) return;
      forgetAccount(id);
      clearBrewTimer(id);
    });
  });
}

/** Signs out the account in use, then carries on as another if one is signed in. */
export async function signOutCurrentAccount() {
  const user = getSignedInUser();
  const leave = async () => {
    // Offline the server keeps the session until it expires; the device forgets it either way.
    await authClient
      .signOut({ fetchOptions: { signal: AbortSignal.timeout(5000) } })
      .catch(() => undefined);
    if (!user) return clearAuthToken();
    await withAccountStorage(user.id, () => {
      if (!isLeaving(user.id)) return;
      clearAuthToken();
      clearBrewTimer(user.id);
    });
  };
  await (user ? whileSigningOut(user.id, leave) : leave());
  const next = getAccounts()[0];
  if (next) activateAccount(next.user.id);
  // A full load drops this user's data from memory.
  loadPage(next ? accountPath(next.user.id) : '/login');
}
