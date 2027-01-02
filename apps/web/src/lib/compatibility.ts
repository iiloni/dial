import {
  API_PROTOCOL_HEADER,
  API_PROTOCOL_VERSION,
  type CompatibilityIssue,
  protocolCompatibility,
  protocolErrorSchema,
  protocolRangeSchema,
} from '@dial/shared';
import { getAuthToken } from './auth';
import { getServerUrl } from './serverUrl';
import { tryAgainSoon } from './shapeRetry';
import { refuseHeld } from './signOutMark';
import { getSyncStatus, subscribeToSyncStatus, updateSyncStatus } from './syncStatus';

export class CompatibilityError extends Error {
  constructor(readonly issue: CompatibilityIssue) {
    super(
      issue === 'client-too-old'
        ? 'This app is older than the server. Update it and try again.'
        : 'The server is older than this app. Ask its admin to update it.',
    );
  }
}

/** The server, or something in front of it, answered the check with an error. */
class CheckError extends Error {
  constructor(readonly response: Response) {
    super('Could not check API compatibility');
  }
}

let checkedUntil = 0;
let checking: Promise<void> | null = null;
/** The last check got no answer it could use. */
let unreachable = false;
/**
 * The shapes whose last request failed, by path, unless the server has come back since. True for one
 * that got through too soon after another return, and is yet to tell of its own.
 */
const awayShapes = new Map<string, boolean>();
/**
 * The shapes whose last request, or the check before it, a proxy answered with a 401, by path. With
 * how long that took, and whether the proxy seems to let the shape through again since.
 */
const refusedShapes = new Map<string, { tookMs: number; isLetThrough: boolean }>();
/** The shapes that this page has asked for to sync them, by path. Their own requests tell how they fare. */
const askedShapes = new Set<string>();
/**
 * Whether a proxy turned shapes away with a 401, and the server has given no rows of theirs since. Of
 * those that were asked for so far.
 */
export const areShapesRefused = () => refusedShapes.size > 0;
/**
 * How long a shape's request goes unanswered at least before it counts as let through, or twice as
 * long as the proxy last took to refuse it. Most do so at once, and the server holds a live request
 * for some 20 seconds while nothing changes.
 */
const LET_THROUGH_MS = 2000;
/**
 * The least between two returns that shapes tell of, and between two that the check does. A change
 * that cannot get through would otherwise be sent again each time that a server which comes and
 * goes is back, or that one of the shapes loses a request.
 */
const RETURNS_APART_MS = 30_000;
/** When each last told of one while changes waited. Without any, nothing was sent again. */
let shapeReturnedAt = Number.NEGATIVE_INFINITY;
let checkReturnedAt = Number.NEGATIVE_INFINITY;
/** Tells later of a return by the check that came too soon after the last. */
let heldBack: ReturnType<typeof setTimeout> | undefined;
/** The same for a return that a shape told of too soon. */
let shapeHeldBack: ReturnType<typeof setTimeout> | undefined;
/**
 * When each shape last got through after a failure, by path, and not sooner than `RETURNS_APART_MS` after
 * the time before. Since the outbox last got to another change.
 */
const gotThroughAt = new Map<string, number>();
/** How many requests for shapes were made, and which was the last of them that failed. */
let shapeRequests = 0;
let lastFailed = 0;
/** Something in front of the server refused the last write, as it may refuse the next. */
let writeRefused = false;
/** The requests that change something and are on their way, past the check before them. */
let writesUnderWay = 0;
const backListeners = new Set<() => void>();

/**
 * Calls `listener` once the server is back: it answers the check after it had not, or else a shape
 * gets through that had itself failed, unless a proxy refused the last write. One that synced all
 * along says nothing new, or it would keep saying so for as long as another fails.
 */
export function onServerBack(listener: () => void) {
  backListeners.add(listener);
  return () => void backListeners.delete(listener);
}

/** What the check failed with, ahead of a request that was then not sent. */
const unsent = new WeakSet<Error>();
export const wasNeverSent = (error: unknown) => error instanceof Error && unsent.has(error);

/** Whether a change may have been sent before the server was back, and so fail. */
export const isWriteUnderWay = () => writesUnderWay > 0;

/**
 * The outbox gets to another change, which has not been sent again yet and waits for no time. What
 * came back before this is of no more use to it. Not told as the one before it is done, since that can
 * take a while to stream, and the server can come and go meanwhile.
 */
export function noteFirstTry() {
  dropHeldBack();
  gotThroughAt.clear();
  shapeReturnedAt = checkReturnedAt = Number.NEGATIVE_INFINITY;
}

/** Forgets the returns that are yet to be told of. */
function dropHeldBack() {
  clearTimeout(heldBack);
  clearTimeout(shapeHeldBack);
  heldBack = undefined;
  for (const [shape, isBack] of awayShapes) if (isBack) awayShapes.delete(shape);
}

/** A shape's request failed, the one with the number `request`. */
function noteAway(shape: string, request: number) {
  awayShapes.set(shape, false);
  lastFailed = Math.max(lastFailed, request);
}

/**
 * Whether the next answer to a shape can tell of a return: its last request failed, and it has not just
 * been back. Otherwise one whose live requests alone fail would be asked for its rows over and over.
 */
export function canTellOfReturn(shape: string) {
  const at = gotThroughAt.get(shape) ?? Number.NEGATIVE_INFINITY;
  return awayShapes.get(shape) === false && performance.now() >= at + RETURNS_APART_MS;
}

/**
 * A shape that had failed gets through. The check can work while the database is away or being
 * restored, so it does not always tell.
 */
function shapeIsBack(shape: string) {
  if (canTellOfReturn(shape)) gotThroughAt.set(shape, performance.now());
  if (writeRefused) awayShapes.delete(shape);
  if (!awayShapes.has(shape)) return;
  awayShapes.set(shape, true);
  clearTimeout(shapeHeldBack);
  const wait = shapeReturnedAt + RETURNS_APART_MS - performance.now();
  if (wait <= 0) {
    tellOfShapes();
    return;
  }
  // Told of once the time is over, as the server can hold the shape's next request for long.
  const madeBefore = shapeRequests;
  shapeHeldBack = setTimeout(() => {
    // If any is away again, the next return tells. One that failed only before this is not: the server
    // can hold its request since (`canTellOfReturn`).
    const isAway = unreachable || lastFailed > madeBefore;
    if (!isAway && !writeRefused && awayShapes.size > 0) tellOfShapes();
  }, wait);
}

function tellOfShapes() {
  if (getSyncStatus().pending > 0) shapeReturnedAt = performance.now();
  awayShapes.clear();
  serverIsBack();
}

/**
 * The server holds the request of a shape that a proxy had refused, which ends "Offline" unless there
 * is more to it than that. It is no return (`onServerBack`): the shape's answer tells of that.
 */
function noteLetThrough(shape: string) {
  const refused = refusedShapes.get(shape);
  if (refused) refused.isLetThrough = true;
  const isRefused = [...refusedShapes.values()].some(({ isLetThrough }) => !isLetThrough);
  const failsOtherwise = [...awayShapes].some(
    ([other, isBack]) => !isBack && !refusedShapes.has(other),
  );
  if (isRefused || failsOtherwise) return;
  if (navigator.onLine && getSyncStatus().pending === 0) updateSyncStatus({ offline: false });
}

/** The check works after it had not. It may never fail again, so one too soon is told of later. */
function checkIsBack() {
  const wait = checkReturnedAt + RETURNS_APART_MS - performance.now();
  if (wait <= 0) {
    awayShapes.clear();
    tellOfCheck();
    return;
  }
  // The shapes that failed still count as away meanwhile, so that one of them can tell sooner. Also
  // after this: the database may not be back yet.
  heldBack ??= setTimeout(() => {
    heldBack = undefined;
    // Away again, the next return tells.
    if (!unreachable) tellOfCheck();
  }, wait);
}

function tellOfCheck() {
  if (getSyncStatus().pending > 0) checkReturnedAt = performance.now();
  serverIsBack();
}

function serverIsBack() {
  dropHeldBack();
  for (const listener of backListeners) listener();
}

/**
 * Says whether a proxy refused the last write. It does answer, so a shape that gets through says
 * nothing about that write, and shapes that fail now and then must not have it sent each time.
 */
export function noteWriteRefused(refused: boolean) {
  // What got through meanwhile told of nothing, so it must not hold up what does.
  if (writeRefused && !refused) gotThroughAt.clear();
  writeRefused = refused;
}

/** The bootstrap endpoint is stable and public, including when data requests are blocked. */
export function checkCompatibility(force = false): Promise<void> {
  if (!force && Date.now() < checkedUntil) return Promise.resolve();
  checking ??= (async () => {
    const response = await fetch(`${getServerUrl()}/api/compatibility`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    // Every Dial server has this route. Without it, this is a proxy whose server is restarting, or
    // something else. Nothing is sent, and it is asked again.
    if (!response.ok) throw new CheckError(response);
    const range = protocolRangeSchema.safeParse(await response.json());
    // A malformed bootstrap response is retryable, never a Zod write-validation failure.
    if (!range.success) throw new Error('Could not verify API compatibility');
    updateSyncStatus({
      incompatibility: protocolCompatibility(API_PROTOCOL_VERSION, range.data),
    });
    checkedUntil = Date.now() + 60_000;
    if (unreachable) {
      unreachable = false;
      tryAgainSoon();
      checkIsBack();
    }
  })()
    .catch((error: unknown) => {
      unreachable = true;
      throw error;
    })
    .finally(() => {
      checking = null;
    });
  return checking;
}

/**
 * Whether the server itself answers right now. To ask once something else has answered a write: a
 * proxy whose server is away, or a network that wants a sign-in first, keeps everything from the
 * server, and not just that write. The next one is then sent only once the check works again.
 */
export async function isServerThere() {
  checkedUntil = 0;
  try {
    await checkCompatibility(true);
    return true;
  } catch {
    return false;
  }
}

export async function ensureCompatible() {
  await checkCompatibility();
  const { incompatibility } = getSyncStatus();
  if (incompatibility) throw new CompatibilityError(incompatibility);
}

/** Also handles a server upgrade between the bootstrap check and an actual request. */
export async function observeProtocolResponse(response: Response) {
  if (response.status !== 426) return;
  const error = protocolErrorSchema.safeParse(await response.clone().json());
  if (!error.success) throw new Error('Could not verify API compatibility');
  const issue = protocolCompatibility(API_PROTOCOL_VERSION, error.data.protocol);
  if (!issue) throw new Error('The server rejected a supported API protocol');
  updateSyncStatus({ incompatibility: issue });
  checkedUntil = Date.now() + 60_000;
  throw new CompatibilityError(issue);
}

/** The token the server last turned down. */
let refusedToken: string | null = null;

/**
 * Says the session has ended, unless the request went with a token this device has since
 * replaced, as a password change does, or with none: its 401 is about that old session.
 */
function noteRefusal(headers: Headers) {
  const sent = headers.get('authorization');
  const token = getAuthToken();
  if (token !== null && sent !== `Bearer ${token}`) return;
  refusedToken = token;
  updateSyncStatus({ signedOut: true });
}

/**
 * Carries on once another tab has signed this account in again or changed its password. The
 * server can turn the old token down here before that tab has stored the new one.
 */
function noticeNewToken() {
  const token = getAuthToken();
  if (getSyncStatus().signedOut && token && token !== refusedToken)
    updateSyncStatus({ signedOut: false });
}
window.addEventListener('storage', noticeNewToken);
// A page kept in the back/forward cache hears of nothing meanwhile.
window.addEventListener('pageshow', noticeNewToken);

function headersOf(input: Parameters<typeof fetch>[0], init?: RequestInit) {
  const headers = new Headers(input instanceof Request ? input.headers : undefined);
  new Headers(init?.headers).forEach((value, key) => {
    headers.set(key, value);
  });
  return headers;
}

/** Something in front of the server asked for a sign-in, so the request never reached it. */
export class ProxySignInError extends TypeError {
  readonly isServers = false;
}

/** The sessions the server is being asked about, by the credential of each. */
const sessionQuestions = new Map<string | null, Promise<boolean>>();

/**
 * Whether the server says that a session has ended. It answers this question with a 200 either way,
 * so a proxy that puts a page of its own in place of the server's 401s lets the answer through.
 */
function hasSessionEnded(authorization: string | null) {
  let question = sessionQuestions.get(authorization);
  if (!question) {
    question = fetch(`${getServerUrl()}/api/auth/get-session`, {
      cache: 'no-store',
      // The cookie can be another account's.
      credentials: 'omit',
      headers: new Headers(authorization ? { Authorization: authorization } : undefined),
      signal: AbortSignal.timeout(10_000),
    })
      .then(async (response) => {
        if (response.ok) return (await response.json()) === null;
        await response.body?.cancel();
        return false;
      })
      .catch(() => false)
      .finally(() => sessionQuestions.delete(authorization));
    sessionQuestions.set(authorization, question);
  }
  return question;
}

/** The answer, unless the request that waits for it is called off first. */
function unlessCalledOff<T>(answer: Promise<T>, signal?: AbortSignal | null) {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal?.reason);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    answer.then(resolve, reject).finally(() => signal?.removeEventListener('abort', abort));
  });
}

/**
 * Notices by its 401 that the session a request went with has ended. Something in front of the
 * server can answer one too, which says nothing about the session (docs/sync.md, "Whose 401 it
 * is"): that rejects as `fetch` does when the server cannot be reached. `compatibleFetch` and
 * `sendChange` see to it. A request made in another way calls this itself.
 */
export async function observeSignedOut(
  response: Response,
  headers: Headers,
  signal?: AbortSignal | null,
) {
  if (response.status !== 401) return;
  const isOwn = response.headers.has(API_PROTOCOL_HEADER);
  if (!isOwn && !(await unlessCalledOff(hasSessionEnded(headers.get('authorization')), signal))) {
    // The next request asks first whether the server is there.
    checkedUntil = 0;
    // Left unread, it could keep one of the browser's few connections to the server busy.
    await response.body?.cancel();
    throw new ProxySignInError('Something in front of the server asks for a sign-in');
  }
  noteRefusal(headers);
}

export const compatibleFetch: typeof fetch = (input, init) => gatedFetch(input, init);

/** Sends a change from the outbox, unless its account is signing out by the time it would leave. */
export const sendChange: typeof fetch = (input, init) =>
  gatedFetch(input, init, (...request) => {
    refuseHeld();
    return fetch(...request);
  });

/** Sends a shape's request, and notices one that is held after a proxy had refused the last. */
const fetchShape = (shape: string, input: Parameters<typeof fetch>[0], init: RequestInit) =>
  gatedFetch(input, init, async (...request) => {
    askedShapes.add(shape);
    const refused = refusedShapes.get(shape);
    if (!refused) return fetch(...request);
    // For the request alone: the check before it and the question about the session take a while too.
    const timer = setTimeout(
      () => noteLetThrough(shape),
      Math.max(LET_THROUGH_MS, 2 * refused.tookMs),
    );
    try {
      return await fetch(...request);
    } finally {
      clearTimeout(timer);
    }
  });

/** `send` is called once the check is through, which can take ten seconds. */
async function gatedFetch(
  input: Parameters<typeof fetch>[0],
  init?: RequestInit,
  send: typeof fetch = (...request) => fetch(...request),
) {
  await ensureCompatible().catch((error: unknown) => {
    if (error instanceof Error) unsent.add(error);
    throw error;
  });
  const headers = headersOf(input, init);
  headers.set(API_PROTOCOL_HEADER, String(API_PROTOCOL_VERSION));
  const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
  const underWay = method === 'GET' ? 0 : 1;
  writesUnderWay += underWay;
  let response: Response;
  try {
    response = await send(input, { ...init, headers });
    const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    await observeSignedOut(response, headers, signal);
  } finally {
    writesUnderWay -= underWay;
  }
  await observeProtocolResponse(response);
  return response;
}

/**
 * Each attempt carries the token this device holds when it is sent: Electric works its headers
 * out once per call, and a retry with a replaced token would only be refused again. Never the
 * browser's cookie: that is whichever account signed in last, whose rows would end up in this
 * account's copy.
 */
function asThisAccount(input: Parameters<typeof fetch>[0], init?: RequestInit): RequestInit {
  const headers = headersOf(input, init);
  const token = getAuthToken();
  if (token && headers.has('authorization')) headers.set('authorization', `Bearer ${token}`);
  return { ...init, headers, credentials: 'omit' };
}

function pause(ms: number, signal?: AbortSignal | null) {
  return new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', abort, { once: true });
  });
}

function waitForSync(ready: () => boolean, signal?: AbortSignal | null) {
  return new Promise<void>((resolve, reject) => {
    const finish = () => {
      unsubscribe();
      signal?.removeEventListener('abort', finish);
      if (signal?.aborted) reject(signal.reason);
      else resolve();
    };
    const unsubscribe = subscribeToSyncStatus(() => {
      if (ready()) finish();
    });
    signal?.addEventListener('abort', finish, { once: true });
    if (ready() || signal?.aborted) finish();
  });
}

/** An error that says when to come back, as the server's own does while it restores a backup. */
const saysWhen = ({ status, headers }: Response) =>
  (status === 429 || status >= 500) && headers.has('retry-after');

/** Whether a proxy asked for a sign-in in place of the shape, or already of the check before it. */
const isProxySignIn = (error: unknown) =>
  error instanceof ProxySignInError ||
  (error instanceof CheckError && error.response.status === 401);

/** What Electric's client handles without giving up: a new log (409), and what it tries again. */
const recoverable = (status: number) => status === 409 || status === 429 || status >= 500;

/**
 * The whole answer, once it is clear that Electric gave it and that all of it arrived. Electric's
 * client ends the stream for good over another 4xx, an answer without its headers or one cut off
 * halfway, and a proxy, a captive portal or a lost connection gives those. It tries again after
 * an error.
 */
async function shapeAnswer(response: Response, shape: string, request: number) {
  if (!response.ok) {
    if (response.status >= 500) noteAway(shape, request);
    if (recoverable(response.status)) return response;
    throw new Error(`A shape was answered with ${response.status}`);
  }
  if (!response.headers.has('electric-handle')) throw new Error('Not an answer from Electric');
  const body = await response.text();
  // The server answers again. A write still waiting says so itself once it has tried, unless it is
  // known to be refused on the way, and an event says when the device has a connection.
  const { pending, blocked } = getSyncStatus();
  if (navigator.onLine && (pending === 0 || blocked)) updateSyncStatus({ offline: false });
  shapeIsBack(shape);
  return new Response(body || null, response);
}

/** Keep Electric's stream alive but idle; its default handling terminates on a 426. */
export const compatibleShapeFetch: typeof fetch = async (input, init) => {
  const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
  const shape = new URL(input instanceof Request ? input.url : input, location.href).pathname;
  for (;;) {
    signal?.throwIfAborted();
    await waitForSync(() => !getSyncStatus().signedOut, signal);
    const askedAt = performance.now();
    shapeRequests += 1;
    const request = shapeRequests;
    try {
      // Never from the HTTP cache, whatever headers a server or proxy sent: a cached snapshot
      // counts as caught up and shows old rows as current (see `routes/shapes.ts`).
      const response = await fetchShape(shape, input, {
        ...asThisAccount(input, init),
        cache: 'no-store',
      });
      refusedShapes.delete(shape);
      // Electric makes a 401 terminal. Keep its local collection alive until reauthentication:
      // a refused current token waits for sign-in above, and a token replaced meanwhile is
      // retried with the new one after a breath.
      if (response.status === 401) {
        await pause(1000, signal);
        continue;
      }
      // The check is answered at once, a shape request only when there are rows.
      if (response.status >= 500 && !saysWhen(response)) checkedUntil = 0;
      return await shapeAnswer(response, shape, request);
    } catch (error) {
      if (!(error instanceof CompatibilityError)) {
        // The server could not be reached, or something else answered for it. Writes cannot say
        // so while the one ahead of them waits for this stream to bring it back (`pushWrites`).
        if (!signal?.aborted) {
          noteAway(shape, request);
          if (isProxySignIn(error))
            refusedShapes.set(shape, { tookMs: performance.now() - askedAt, isLetThrough: false });
          else refusedShapes.delete(shape);
          updateSyncStatus({ offline: true });
          checkedUntil = 0;
        }
        // Electric's client waits that long. Its body is not needed, and other streams share it.
        if (error instanceof CheckError && saysWhen(error.response))
          return new Response(null, error.response);
        throw error;
      }
      await waitForSync(() => !getSyncStatus().incompatibility, signal);
    }
  }
};

/** How long the server may take over a shape for `serverGivesRows`, after the check. */
const GIVES_ROWS_MS = 10_000;

/**
 * Whether the server would give this page the rows of a collection now, for one whose own database is
 * silent. The check does not say so: a proxy can let it through and refuse the shapes. Nor do the
 * shapes, as a page asks for none before the device has said how far it has its rows. So this asks for
 * the shape as a page without rows does, and leaves the answer unread.
 *
 * Rows end no "Offline" and tell of no return (`onServerBack`): the shape's own request follows, and
 * does. A failure of the shape, not of the check, is noted as that request would (`noteFailedQuestion`).
 */
export async function serverGivesRows(collectionId: string) {
  const url = `${getServerUrl()}/api/shapes/${collectionId}?offset=-1`;
  const shape = new URL(url, location.href).pathname;
  try {
    await checkCompatibility(true);
  } catch {
    // Not noted: a page that is offline waits for its rows no more, and shows that it has none
    // (`useAwaitingSync`), while the device's are still to come.
    return false;
  }
  const { incompatibility, signedOut } = getSyncStatus();
  if (incompatibility || signedOut) return false;
  const askedAt = performance.now();
  const signal = AbortSignal.timeout(GIVES_ROWS_MS);
  try {
    const response = await compatibleFetch(url, {
      cache: 'no-store',
      credentials: 'omit',
      headers: { Authorization: `Bearer ${getAuthToken() ?? ''}` },
      signal,
    });
    await response.body?.cancel();
    if (response.ok && response.headers.has('electric-handle')) return true;
    if (response.status !== 401) noteFailedQuestion(shape, response, askedAt);
  } catch (error) {
    // One that is only slow has not failed.
    if (!signal.aborted && !(error instanceof CompatibilityError))
      noteFailedQuestion(shape, error, askedAt);
  }
  return false;
}

/**
 * Notes that `serverGivesRows` was refused a shape, or got something else than its rows. Nothing else
 * would say so for as long as the device is silent. Not once the shape was asked for itself: that
 * tells, and a request that the server still holds from before would look like a return.
 */
function noteFailedQuestion(shape: string, answer: unknown, askedAt: number) {
  if (askedShapes.has(shape)) return;
  const status = answer instanceof Response ? answer.status : 0;
  if (status === 409 || status === 429) return;
  noteAway(shape, shapeRequests);
  if (status >= 500) return;
  if (isProxySignIn(answer))
    refusedShapes.set(shape, { tookMs: performance.now() - askedAt, isLetThrough: false });
  updateSyncStatus({ offline: true });
}
