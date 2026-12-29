import {
  type Account,
  accountPath,
  activateAccount,
  authClient,
  clearAuthToken,
  currentPath,
  followAccountNumber,
  forgetAccount,
  getAccounts,
  getSignedInUser,
  pageAccountGone,
  pageAccountLeftBy,
  removedKey,
  SWITCHED_KEY,
  withAccountStorage,
} from './auth';
import { prepareToLeavePage, StayError } from './leavePage';
import { clearLocalData } from './localData';
import { countQueuedWrites, isInUse } from './localStore';
import { loadPage, reloadPage } from './pageLoad';
import { getServerUrl } from './serverUrl';
import {
  callOffSignOut,
  countHeld,
  dropLeftMark,
  type GoesOn,
  isHeld,
  isLeaving,
  markLeaving,
  markOf,
  SETTLE_MS,
  stillMarked,
  type Unsent,
  withFreeLock,
  withLock,
} from './signOutMark';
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

const isListed = (userId: string) => getAccounts().some(({ user }) => user.id === userId);

/** Held by the tab that is signing the account out, so the browser lets go of it with the tab. */
const signOutLock = (userId: string) => `${removedKey(userId)}:running`;

const after = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Has `leave` sign the account out. From here on no tab saves or sends a change for it. One that is
 * still here afterwards stays.
 *
 * Its user agreed to lose `agreed` changes, or any number if that is null. They are counted again
 * once no tab can save more. If there are more by then, nothing happens and it returns how many.
 */
function whileSigningOut(userId: string, agreed: number | null, leave: () => Promise<void>) {
  const run = async (): Promise<Unsent | null> => {
    // Another tab may be at it where there are no locks to wait for that, or has done it.
    const isGoing = !isListed(userId) || (!navigator.locks && isLeaving(userId));
    if (agreed === null || isGoing) markLeaving(userId);
    else {
      // A sign-in waits for it, or this could take the new session for the one it was asked about.
      const unsent = await withAccountStorage(userId, () =>
        countHeld(userId, agreed, () => unsyncedChanges({ user: { id: userId } })),
      );
      if (unsent) return unsent;
    }
    try {
      await leave();
    } catch (error) {
      if (isListed(userId)) callOffSignOut(userId);
      throw error;
    }
    return null;
  };
  return withLock(signOutLock(userId), run);
}

/** Without Web Locks nothing says that a sign-out has ended, so it gets the time one can take. */
const SIGN_OUT_LIMIT_MS = 30_000;

/** The sign-in page opens nobody's data (`_app.tsx` does). Going back from it opens the account's. */
const isSignInPage = () => currentPath() === '/login';

let resolving = false;
/** Whether this page opened its account's data while that was signing out, so without its queue. */
let openedMarked = false;

/**
 * Lets this page's account carry on after a sign-out that its tab did not live to finish, or not to
 * count the changes for. It is dropped rather than finished: what is left can be signed out again.
 */
async function resolveInterruptedSignOut() {
  const userId = pageUser?.id;
  if (resolving || !userId || !isHeld(userId)) return;
  resolving = true;
  try {
    // Waits for the tab that is signing it out to finish or close, however long: one that is only slow
    // must not have a sign-out undone that its user confirmed.
    if (navigator.locks)
      await navigator.locks.request(signOutLock(userId), async () => {
        // That tab let go of it.
        if (!isHeld(userId)) return;
        // Its last changes to local storage can arrive after its lock does, and the mark of a
        // sign-out that it finished has to stay.
        await after(SETTLE_MS);
        if (isListed(userId)) callOffSignOut(userId);
      });
    else
      for (let mark = markOf(userId); mark !== null && isListed(userId); mark = markOf(userId)) {
        await after(SIGN_OUT_LIMIT_MS);
        // Not that of a count which began since.
        if (isListed(userId)) dropLeftMark(userId, mark);
      }
    if (openedMarked && !isSignInPage() && isListed(userId) && !isHeld(userId)) {
      // A draft, or a change that only this page has, is worth more than showing the queue, which the
      // next load does.
      await prepareToLeavePage();
      if (!isUpdateReloadBlocked()) reloadPage();
    }
  } catch {
    // The page is going away, or has something to keep; the next one to load tries again.
  } finally {
    resolving = false;
  }
}

/**
 * Leaves an account that was signed out in another tab. This page holds its data and outbox, so
 * it loads again as another account, or at sign-in, once it holds no open draft the load would
 * drop. A switch in another tab changes nothing here; a reorder there changes only the number in
 * this page's address.
 *
 * If the account signs in again before this page could leave, the page loads again then: what it
 * shows, and had yet to send, was deleted with the old session.
 */
export function followAccountChanges() {
  let stopWaiting: (() => void) | null = null;
  let leaving = false;
  /** Whether the account has left since this page loaded, also if it is back. */
  let wasGone = false;
  /** What the last draft became may still be on its way to the device. */
  const reloadOnceStored = async () => {
    try {
      await prepareToLeavePage();
    } catch (error) {
      // Its user keeps the page for changes that are nowhere else.
      if (error instanceof StayError && !isUpdateReloadBlocked()) {
        leaving = false;
        // Not asked again unless the account leaves once more.
        wasGone = false;
        return;
      }
      // Another draft is open by now, or it is not stored in ten seconds. The page goes on trying.
      await after(1000);
      return again();
    }
    // The account can have left again, or a draft have been opened meanwhile.
    if (isUpdateReloadBlocked() || pageAccountGone()) again();
    else reloadPage();
  };
  const again = () => {
    leaving = false;
    follow();
  };
  const follow = () => {
    wasGone ||= pageAccountGone();
    if (leaving || !wasGone) return;
    if (isUpdateReloadBlocked()) {
      stopWaiting ??= watchUpdateReloadBlocked(follow);
      return;
    }
    leaving = true;
    if (!pageAccountGone()) {
      void reloadOnceStored();
      return;
    }
    // Not a reload: the address names this account, and maybe a page the next cannot open.
    void clearSignedOut().then(() => loadPage('/'));
  };
  const onStorage = (event: StorageEvent) => {
    if (event.storageArea !== localStorage) return;
    followAccountNumber();
    wasGone ||= pageAccountLeftBy(event);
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
  const goesOn = stillMarked(userId);
  const isGone = async () => (await goesOn()) && pageAccountGone();
  await withAccountStorage(userId, async () => {
    if (await isGone()) await clearLocalData(userId, isGone);
    // The next page to load finds what is left (`finishSignOuts`).
  }).catch(() => {});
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
  // for, so the page loads again afterwards. Nor does the sign-in page wait for a tab that may be
  // stuck: signing in takes the mark away (`storeSession`).
  if (navigator.locks) {
    const resolved = resolveInterruptedSignOut();
    if (!isSignInPage()) await resolved;
  }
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
    const goesOn = stillMarked(userId);
    // One still listed was cut short (`resolveInterruptedSignOut`), or signed in again.
    const isGone = async () => (await goesOn()) && !isListed(userId);
    // Not waited for: another tab that has the lock is deleting it, and this page starts meanwhile.
    const isFree = await withFreeLock(removedKey(userId), async () => {
      if (!(await isGone())) return;
      // A tab that has it open deletes it as it leaves. The mark stays until all is gone.
      const left = await deleteData(userId, isGone, isLastTry);
      if (left === 'nothing' && (await isGone())) localStorage.removeItem(removedKey(userId));
      if (left === 'in use') inUse.push(userId);
    });
    if (!isFree) inUse.push(userId);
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
async function deleteData(userId: string, goesOn: GoesOn, isLastTry = false) {
  try {
    await clearLocalData(userId, goesOn);
    return 'nothing';
  } catch (error) {
    if (isInUse(error) && !isLastTry) return 'in use';
    console.warn("Some of a signed-out account's data is still on this device.", error);
    return 'something';
  }
}

/** How many of an account's changes on this device have not reached the server. */
export async function unsyncedChanges({ user }: { user: { id: string } }) {
  const queued = await countQueuedWrites(user.id);
  if (user.id !== getSignedInUser()?.id) return queued;
  const { pending, sharedTab } = getSyncStatus();
  // Another tab keeps the outbox, or this one does and its writes are in it. Those it could not
  // store are in neither.
  return sharedTab ? queued + pending : Math.max(queued, pending);
}

/**
 * Signs an account out of this device and deletes its data here, unless it has more unsent changes
 * by now than the `agreed` ones that its user was told of. Then it stays as it was, its user has to
 * be asked again, and this resolves with how many there are. Null agrees to any number.
 */
export async function signOutAccount(
  account: Account,
  agreed: number | null,
): Promise<Unsent | null> {
  if (account.user.id === getSignedInUser()?.id) return signOutCurrentAccount(agreed);
  const { id } = account.user;
  let inUse = false;
  const unsent = await whileSigningOut(id, agreed, async () => {
    const goesOn = stillMarked(id);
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
      if (!(await goesOn())) return;
      forgetAccount(id);
      inUse = (await deleteData(id, goesOn)) === 'in use';
    });
  });
  // This page stays, so no start follows to do it.
  if (inUse) tryAgain([id]).catch(() => {});
  return unsent;
}

/**
 * Signs out the account in use, then carries on as another if one is signed in. `agreed` is as for
 * `signOutAccount`.
 */
export async function signOutCurrentAccount(agreed: number | null): Promise<Unsent | null> {
  const user = getSignedInUser();
  const leave = async () => {
    const goesOn = user && stillMarked(user.id);
    // Offline the server keeps the session until it expires; the device forgets it either way.
    await authClient
      .signOut({ fetchOptions: { signal: AbortSignal.timeout(5000) } })
      .catch(() => undefined);
    if (!user || !goesOn) return clearAuthToken();
    await withAccountStorage(user.id, async () => {
      if (!(await goesOn())) return;
      clearAuthToken();
      await deleteData(user.id, goesOn);
    });
    // What follows writes the list of accounts, and another tab can have added one while this was stuck.
    await goesOn();
  };
  if (user) {
    const unsent = await whileSigningOut(user.id, agreed, leave);
    if (unsent) return unsent;
  } else await leave();
  const next = getAccounts()[0];
  if (next) activateAccount(next.user.id);
  // A full load drops this user's synced data from memory.
  loadPage(next ? accountPath(next.user.id) : '/login');
  return null;
}
