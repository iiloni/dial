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
  isSigningOut,
  pageAccountGone,
  removedKey,
  SWITCHED_KEY,
  withAccountStorage,
} from './auth';
import { clearLocalData } from './localData';
import { countQueuedWrites, isInUse } from './localStore';
import { loadPage, reloadPage } from './pageLoad';
import { getServerUrl } from './serverUrl';
import { getSyncStatus } from './syncStatus';
import { isUpdateReloadBlocked, watchUpdateReloadBlocked } from './useUpdateReloadBlocked';

/**
 * Several accounts can be signed in on one device (Throw's ADR 0016). A tab shows one of them:
 * its outbox is the one sending, and tabs can show different accounts side by side. An account
 * open in no tab keeps its session, its copy of its data and its unsent writes until it is
 * switched to.
 *
 * What the device keeps of an account besides its session is deleted (`clearLocalData`) where a
 * session is forgotten below: in both sign-outs, in `followAccountChanges` by the tab that had it
 * open, and in `finishSignOuts` for what those left behind. The session always goes first. A
 * sign-out cut short before that has deleted nothing, and one cut short after it is finished by
 * the next page.
 */

/** Changes the account this tab shows and loads `path` as it. A full load, so the collections
 * open that account's data. */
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
/** Whether this page opened its account's data while that was signing out, so without its queue. */
let openedMarked = false;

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
    if (!isListed(userId)) return;
    localStorage.removeItem(removedKey(userId));
    // A draft is worth more than showing the queue, which the next load does.
    if (openedMarked && !isUpdateReloadBlocked()) reloadPage();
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
 * Leaves an account that was signed out in another tab. This page holds its data and outbox, so
 * it loads again as another account, or at sign-in, once it holds no open draft the load would
 * drop. A switch in another tab changes nothing here; a reorder there changes only the number in
 * this page's address.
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
    void clearSignedOut().then(() => loadPage('/'));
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

/**
 * Deletes the data of this page's account if it was signed out: the tab that did that could not
 * delete a database this one had open. A session that only ended keeps its data.
 */
async function clearSignedOut() {
  const userId = pageUser?.id;
  if (!userId) return;
  await Promise.resolve(
    withAccountStorage(userId, async () => {
      if (isSigningOut() && pageAccountGone()) await clearLocalData(userId);
    }),
    // The next page to load finds what is left (`finishSignOuts`).
  ).catch(() => {});
}

/** Whether this page load is the one a switch asked for. True once. */
export function arrivedBySwitching() {
  const switched = sessionStorage.getItem(SWITCHED_KEY) === 'true';
  sessionStorage.removeItem(SWITCHED_KEY);
  return switched;
}

/**
 * Deletes what finished sign-outs left behind, before this page opens anyone's data, and then
 * clears the marks they left for other tabs. Run as the app starts, signed in or not, since a
 * signed-out account is no longer listed for anyone to try again.
 */
export async function finishSignOuts() {
  const own = pageUser?.id;
  // This page's own account first: marked, its outbox does not open (`openOutbox`), and what is
  // queued would be missing from the screen. Without Web Locks that would take too long to wait
  // for, so the page loads again afterwards.
  if (navigator.locks) await resolveInterruptedSignOut();
  openedMarked = own !== undefined && isLeaving(own) && isListed(own);
  const prefix = removedKey('');
  const userIds = Object.keys(localStorage)
    .filter((key) => key.startsWith(prefix))
    .map((key) => key.slice(prefix.length))
    // Another server's, in a development app that has been built for both.
    .filter((userId) => !userId.includes('/'));
  const inUse = await deleteLeft(userIds);
  // Not waited for: nothing that this page opens is among them.
  if (inUse.length > 0) tryAgain(inUse).catch(() => {});
}

/** Deletes what is left of accounts that are signed out, and answers whose is still in use. */
async function deleteLeft(userIds: string[], isLastTry = false) {
  const inUse: string[] = [];
  for (const userId of userIds) {
    await withAccountStorage(userId, async () => {
      // One still listed was cut short (`resolveInterruptedSignOut`), or signed in again.
      if (!isLeaving(userId) || isListed(userId)) return;
      // A tab that has it open deletes it as it leaves. The mark stays until all is gone.
      const left = await deleteData(userId, isLastTry);
      if (left === 'nothing') localStorage.removeItem(removedKey(userId));
      if (left === 'in use') inUse.push(userId);
    });
  }
  return inUse;
}

/**
 * How long to wait before each further try to delete a database that is in use. The browser lets go
 * of a closed tab's files a moment after the tab is gone.
 */
const TRY_AGAIN_MS = [100, 400, 1500];

/**
 * The next page to load finds what is still in use after that, or when this one leaves before
 * (`finishSignOuts`).
 */
async function tryAgain(userIds: string[]) {
  let inUse = userIds;
  for (const [index, wait] of TRY_AGAIN_MS.entries()) {
    // The account's lock is not held meanwhile, or signing in to it would wait too.
    await new Promise((resolve) => setTimeout(resolve, wait));
    inUse = await deleteLeft(inUse, index === TRY_AGAIN_MS.length - 1);
    if (inUse.length === 0) return;
  }
}

/** Deletes an account's data, and answers what is left of it. */
async function deleteData(userId: string, isLastTry = false) {
  try {
    await clearLocalData(userId);
    return 'nothing';
  } catch (error) {
    if (isInUse(error) && !isLastTry) return 'in use';
    console.warn("Some of a signed-out account's data is still on this device.", error);
    return 'something';
  }
}

/** How many of an account's changes on this device have not reached the server. */
export async function unsyncedChanges({ user }: Account) {
  const queued = await countQueuedWrites(user.id);
  if (user.id !== getSignedInUser()?.id) return queued;
  const { pending, sharedTab } = getSyncStatus();
  // Another tab keeps the outbox, or this one does and its writes are in it. Those it could not
  // store are in neither.
  return sharedTab ? queued + pending : Math.max(queued, pending);
}

/** Signs an account out of this device and deletes its data here. */
export async function signOutAccount(account: Account) {
  if (account.user.id === getSignedInUser()?.id) return signOutCurrentAccount();
  const { id } = account.user;
  let inUse = false;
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
    await withAccountStorage(id, async () => {
      // A fresh sign-in can finish while the old session is being revoked remotely.
      if (!isLeaving(id)) return;
      forgetAccount(id);
      inUse = (await deleteData(id)) === 'in use';
    });
  });
  // This page stays, so no start follows to do it.
  if (inUse) tryAgain([id]).catch(() => {});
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
    await withAccountStorage(user.id, async () => {
      if (!isLeaving(user.id)) return;
      clearAuthToken();
      await deleteData(user.id);
    });
  };
  await (user ? whileSigningOut(user.id, leave) : leave());
  const next = getAccounts()[0];
  if (next) activateAccount(next.user.id);
  // A full load drops this user's synced data from memory.
  loadPage(next ? accountPath(next.user.id) : '/login');
}
