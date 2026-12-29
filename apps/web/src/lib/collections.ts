import { moveWeight, type TxidResponse } from '@dial/shared';
import {
  BroadcastChannelLeader,
  NonRetriableError,
  type OfflineTransaction,
  OfflineTransactionAPI,
  startOfflineExecutor,
} from '@tanstack/offline-transactions';
import { getActiveTransaction, type PendingMutation, type Transaction } from '@tanstack/react-db';
import { toast } from 'sonner';
import { z } from 'zod';
import { ApiError, UnexpectedAnswer } from './api';
import { isSigningOut } from './auth';
import {
  BlockedError,
  describeChange,
  type Forgotten,
  forgetGone,
  type IsGone,
  isLostWithout,
  rowsThatStay,
} from './blockedWrites';
import {
  CompatibilityError,
  isServerThere,
  isWriteUnderWay,
  noteFirstTry,
  noteWriteRefused,
  onServerBack,
  ProxySignInError,
  wasNeverSent,
} from './compatibility';
import { FinishedWrites } from './finishedWrites';
import { StayError } from './leavePage';
import { registerLocalData } from './localData';
import { createOnlineDetector, outboxName } from './localStore';
import { keepTrying, OutboxLeader } from './outboxLeader';
import { noteOwnChange } from './ownChange';
import { type LogPosition, logPositionSchema } from './shapeLog';
import { tryAgainSoon } from './shapeRetry';
import {
  ChangeHeldError,
  type GoesOn,
  holdChangesWhile,
  isHeld,
  onSignOutMark,
  tellWhenHeld,
  untilSignOutMark,
} from './signOutMark';
import {
  database,
  outbox,
  type Synced,
  shapeLogs,
  syncedCollections,
  user,
} from './syncedCollection';
import {
  addPendingWrite,
  getPendingWriteIds,
  getSyncStatus,
  settlePendingWrite,
  updateSyncStatus,
} from './syncStatus';
import { streamedRow, type TakenMutation, type TakenStore, TakenWrites } from './takenWrites';
import { appliedChanges } from './writeRequests';

// Every file in `synced/` makes a collection as it loads. Found by where they are, so that a new
// one is added without a list to edit.
import.meta.glob(['./synced/*.ts', '!./synced/*.test.ts'], { eager: true });

/** By id, which queued writes name them by. */
const writableCollections = Object.fromEntries(
  [...syncedCollections].map(([id, { collection }]) => [id, collection]),
);

/** Takes the writes that are done out of the outbox, in order also when the device's storage fails. */
const finished = new FinishedWrites(outboxName(user?.id ?? ''), {
  remove: (id) => executor.removeFromOutbox(id),
  store: async (ids) => {
    // Another tab has them now, and may have sent them.
    if (!executor.isOfflineEnabled) return;
    const unsent = new Set(getPendingWriteIds());
    await Promise.all(
      queuedWrites()
        .filter(({ id }) => ids.has(id) && unsent.has(id) && !givenUp.has(id))
        // biome-ignore lint/complexity/useLiteralKeys: private.
        .map((transaction) => executor['outbox']?.add(transaction)),
    );
  },
  isLeaving: isSigningOut,
  untilStays: () => untilSignOutMark(() => !mayNotSave()),
});

/** Moves writes out of the outbox too, so not before the older ones that are done. */
const takenInOrder: TakenStore | null = outbox.taken && {
  ...outbox.taken,
  take: (...write) => finished.inOrder(async () => outbox.taken?.take(...write)),
};

/** Writes the server has taken, which stay on the device until their rows are. */
const takenWrites = new TakenWrites(
  shapeLogs,
  writableCollections,
  database && takenInOrder && { store: takenInOrder, rows: database.rows },
);

/** How long to wait for Electric to stream a write back before letting it settle anyway. */
const SYNC_WAIT_MS = 30_000;

/** Writes that would be lost with the page: nothing has stored them yet. */
const unstoredWrites = new Set<string>();
let onAllStored = () => {};
function noteStored(id: string) {
  unstoredWrites.delete(id);
  if (unstoredWrites.size === 0) onAllStored();
}
/** Writes this tab sent without the outbox, which nothing sends again. */
const sentDirectly = new Set<string>();
/** Changes that failed for good. Their writes are rolled back only a little later. */
const undone = new WeakSet<PendingMutation>();
/** Writes whose rows were corrected while they were not in the outbox, or only on their way. */
const correctedUnstored = new Set<string>();

/** What the outbox keeps with a write. */
interface WriteMetadata {
  /** The rows, by `globalKey`, that the server changes by itself as part of the write. */
  predicted: string[];
  /**
   * How far the log of each collection had been read before the write was first sent. Until the page
   * that made it sends it, that is where it was as the write was made: one that closes during the
   * first try leaves that.
   */
  places: Record<string, LogPosition>;
  /** The rows whose request got no answer, so that the server may have it. */
  unanswered: string[];
}
const metadataSchema = z.object({
  predicted: z.array(z.string()),
  // An older build left neither.
  places: z.record(z.string(), logPositionSchema).default({}),
  unanswered: z.array(z.string()).default([]),
});
const metadataOf = ({ metadata }: Pick<QueuedWrite, 'metadata'>): WriteMetadata =>
  metadataSchema.safeParse(metadata).data ?? { predicted: [], places: {}, unanswered: [] };
/** The unsent writes that this page made. No other can have tried to send them. */
const madeHere = new Set<string>();

type QueuedWrite = Pick<OfflineTransaction, 'id' | 'mutations' | 'metadata'>;

/** One request, and the changes the server makes with it: its own first, then those predicted. */
interface WriteRequest {
  send: () => Promise<TxidResponse> | null;
  mutations: PendingMutation[];
}

/**
 * The requests of a write, in the order its changes were made. A predicted change has none: it
 * goes with the change made before it, or with the first one.
 */
function requestsOf({ mutations, metadata }: QueuedWrite): WriteRequest[] {
  const predicted = new Set(metadataOf({ metadata }).predicted);
  const requests: WriteRequest[] = [];
  const early: PendingMutation[] = [];
  for (const mutation of mutations) {
    if (predicted.has(mutation.globalKey)) {
      (requests.at(-1)?.mutations ?? early).push(mutation);
      continue;
    }
    requests.push({ send: () => send(mutation), mutations: [mutation, ...early.splice(0)] });
  }
  return requests;
}

function send(mutation: PendingMutation) {
  const { type, modified, original } = mutation;
  const synced = syncedOf(mutation);
  const { insert, update, delete: remove } = synced.requests;
  const key = String(mutation.key);
  if (type === 'insert' && insert) return insert(modified);
  if (type === 'update' && update) return update(key, appliedChanges(synced, mutation));
  if (type === 'delete' && remove) return remove(key, original);
  throw reject('Nothing sends this change.');
}

function syncedOf({ collection }: PendingMutation): Synced {
  const found = syncedCollections.get(collection.id);
  if (!found) throw reject('Nothing sends this change.');
  return found;
}

/** How far the log of each collection these change had been read before they are sent. */
async function placesOf(mutations: readonly PendingMutation[]) {
  const ids = [...new Set(mutations.map(({ collection }) => collection.id))];
  return new Map<string, LogPosition | null>(
    await Promise.all(ids.map(async (id) => [id, await takenWrites.placeOf(id)] as const)),
  );
}

/**
 * How far each collection's log had been read without what a request asks for, when the server may
 * have that by an earlier try: `first` says how far before that. It can have streamed since, and
 * newer changes after it. That it has not is known while the log is where it was, or while a row it
 * made is still missing, or one it deleted still there. Ask right before the request is sent again,
 * since the server then still has what was made.
 */
function placesWithout(mutations: readonly PendingMutation[], first: WriteMetadata['places']) {
  const places = new Map<string, { sentAt: LogPosition | null; isToCome: boolean }>();
  for (const { collection } of mutations) {
    const { position, isHydrated } = shapeLogs.of(collection.id);
    const from = first[collection.id] ?? null;
    const isToCome =
      (position !== null && from !== null && isSame(position, from)) ||
      (isHydrated &&
        mutations.some(
          (each) =>
            each.collection === collection &&
            each.type !== 'update' &&
            (each.type === 'delete') === Boolean(streamedRow(collection, each.key)),
        ));
    places.set(collection.id, { sentAt: isToCome ? position : from, isToCome });
  }
  return places;
}

/** Whether no change may be saved now: also while a sign-out only counts them, and may be called off. */
const mayNotSave = () => isSigningOut() || (user !== null && isHeld(user.id));

/**
 * Whether no change may leave now. Its user agreed to lose what waits when the account signs out. One
 * that a tab without the outbox sends goes on while the changes are counted again, since it is not
 * among those.
 */
const mayNotSend = (isQueued: boolean) => (isQueued ? mayNotSave() : isSigningOut());
holdChangesWhile(() => mayNotSend(executor.isOfflineEnabled));

/** The write that the outbox tried last. */
let lastTried: string | undefined;

/** Writes that another tab deleted with the outbox, as it signed the account out. */
const givenUp = new Set<string>();

/** Ends a write that its user gave up on, or agreed to lose. */
function refuseDropped(id: string) {
  if (discarded.has(id) || givenUp.has(id)) throw new NonRetriableError('Discarded');
}

/**
 * Sends a request of a write once it may leave. This is the one place that keeps the changes of an
 * account that is signing out, whatever woke the outbox. Such a change waits here rather than fail,
 * so it is sent as if nothing had happened if the account stays. One that has left cannot be called
 * back.
 */
async function sendUnlessHeld<T>(id: string, isQueued: boolean, send: () => Promise<T>) {
  for (;;) {
    await discarding.get(id);
    if (mayNotSend(isQueued)) await untilSignOutMark(() => !mayNotSend(isQueued));
    refuseDropped(id);
    try {
      return await send();
    } catch (error) {
      // Held only as it was about to leave. From the start again: the account may have a new token.
      if (!(error instanceof ChangeHeldError)) throw error;
      // By what refused it, or this would go round while that still does: this tab can have got the
      // outbox since it began to send this change directly.
      await untilSignOutMark(() => !mayNotSend(executor.isOfflineEnabled));
    }
  }
}

/**
 * Sends one queued transaction to the API, then waits until Electric streams it back so the
 * optimistic state hands over to synced rows without flicker. The outbox retries whatever
 * this throws, except `NonRetriableError`, which drops the write and rolls it back.
 */
async function pushWrites({ transaction }: { transaction: QueuedWrite }) {
  const taken: TakenMutation[] = [];
  /** Those of them that this try brought, whose rows are on their way. */
  const brought: Pick<TakenMutation, 'mutation' | 'txid'>[] = [];
  const { places: first, unanswered } = metadataOf(transaction);
  /** The outbox stores it with the write when a try fails. */
  const note = () => Object.assign(transaction.metadata ?? {}, { places: first, unanswered });
  /** What the server has, also when it refuses a later change of the same write. */
  const accepted = new Set<PendingMutation>();
  if (!executor.isOfflineEnabled) sentDirectly.add(transaction.id);
  const isQueued = !sentDirectly.has(transaction.id);
  if (isQueued && lastTried !== transaction.id) {
    lastTried = transaction.id;
    noteFirstTry();
  }
  try {
    await discarding.get(transaction.id);
    refuseDropped(transaction.id);
    // In the order they were made, also when a retry follows one that got halfway.
    for (const request of requestsOf(transaction)) {
      const [own] = request.mutations;
      if (!own) continue;
      const mayBeThere = unanswered.includes(own.globalKey);
      const sent = await sendUnlessHeld(transaction.id, isQueued, async () => {
        const places = await placesOf(request.mutations);
        const without = placesWithout(request.mutations, first);
        // The writes before it may have streamed while it waited for them. Not for a delete: another
        // device can have made that before this one sent it.
        if (madeHere.has(transaction.id) && !mayBeThere && own.type !== 'delete')
          for (const [id, place] of places) if (place) first[id] = place;
        note();
        const answer = await request.send()?.catch((error: unknown) => {
          if (mayHaveArrived(error) && !mayBeThere) unanswered.push(own.globalKey);
          note();
          throw error;
        });
        return answer && { answer, places, without };
      });
      if (!sent) continue;
      const { answer, places, without } = sent;
      const txid = answer.txid ?? answer.appliedTxid;
      // The server makes an edit once more. What that did to the other rows it did the first time.
      const isNew = answer.txid !== null && !(mayBeThere && own.type === 'update');
      for (const mutation of request.mutations) {
        accepted.add(mutation);
        if (txid === undefined) continue;
        const { id } = mutation.collection;
        const change = {
          mutation: { ...mutation, changes: appliedChanges(syncedOf(mutation), mutation) },
          txid,
        };
        if (answer.txid !== null) brought.push(change);
        if (isNew || (mutation === own && answer.txid !== null)) {
          taken.push({ ...change, sentAt: places.get(id) ?? null });
          continue;
        }
        const { sentAt = null, isToCome = false } = without.get(id) ?? {};
        // Only the row that was made is known to have `txid` in its collection's log.
        const isNamed = mutation === own && mutation.type === 'insert' && isToCome;
        taken.push({ ...change, sentAt, untilNext: !isNamed });
      }
    }
  } catch (error) {
    noteWriteRefused(isProxyRefusal(error));
    const left = transaction.mutations.filter((mutation) => !accepted.has(mutation));
    await splitTaken(transaction, taken);
    const isBlocked = isProxyRefusal(error) && !error.isServers && (await isServerThere());
    // One that was given up is not tried again, and its user has agreed to that.
    const classified = givenUp.has(transaction.id)
      ? new NonRetriableError('Discarded')
      : classifyWriteError(isBlocked ? new BlockedError() : error);
    const refused = classified instanceof NonRetriableError;
    noteBlocked(transaction, classified instanceof BlockedError ? left : []);
    // Before it leaves the outbox: a page that closes in between finds both, and sends it again.
    if (refused || sentDirectly.has(transaction.id)) await undo(left);
    if (refused) settlePendingWrite(transaction.id);
    throw classified;
  }
  noteWriteRefused(false);
  noteBlocked(transaction, []);
  updateSyncStatus({ offline: false, signedOut: false });
  noteStored(transaction.id);
  // Out of the outbox now rather than once it streams back: a page that closed in between would
  // send it again at its next start, over anything newer. That page shows it instead. What cannot
  // be kept leaves all the same, and the outbox removes it once more after this.
  const isKept = await keepTaken(transaction.id, taken);
  if (!isKept && isQueued) await finished.finish(transaction.id);
  settlePendingWrite(transaction.id);
  await Promise.all(
    brought.map(({ mutation, txid }) =>
      // The server has the write; a slow stream only delays the hand-over.
      syncedOf(mutation)
        .collection.utils.awaitTxId(txid, SYNC_WAIT_MS)
        .catch(() => false),
    ),
  );
  takenWrites.show(transaction.id);
}

/**
 * Takes out of a write that failed what the server has of it, and keeps that as taken. A retry
 * would send it once more, over anything newer, and a refusal of the rest would undo it here. The
 * rest is stored along with it: a page that closed in between would send all of it again.
 */
async function splitTaken(transaction: QueuedWrite, taken: readonly TakenMutation[]) {
  const [first] = taken;
  if (!first || isSigningOut()) return;
  // By a row, which is in one part only: two parts can name the same transaction.
  const part = `${transaction.id}:${first.mutation.globalKey}`;
  const rest = () => {
    if (givenUp.has(transaction.id)) return new Map<string, string>();
    // biome-ignore lint/complexity/useLiteralKeys: private, as is what it stores a write with.
    const { serializer } = executor['outbox'];
    const queued = queuedWrites().filter(({ id }) => id === transaction.id);
    return new Map(queued.map((write) => [write.id, serializer.serialize(write)]));
  };
  const kept = takenWrites.take(part, taken, rest);
  // Shown under the write before it is taken out of it, so that it never leaves the screen.
  takenWrites.show(part);
  takeOut(transaction, new Set(taken.map(({ mutation }) => mutation.globalKey)));
  await kept;
}

/** Takes the changes to these rows out of a write. */
function takeOut({ id, mutations }: QueuedWrite, rows: ReadonlySet<string>) {
  const states = new Set(mutations.map(({ collection }) => collection._state));
  // The page that made the write shows this same list. One that found it in the outbox shows its
  // own.
  // biome-ignore lint/complexity/useLiteralKeys: private, and the only way to it.
  const restored: Transaction | undefined = executor['restorationTransactions'].get(id);
  for (const list of new Set([mutations, restored?.mutations ?? mutations]))
    list.splice(0, Infinity, ...list.filter(({ globalKey }) => !rows.has(globalKey)));
  const left = new Set(mutations.map(({ collection }) => collection._state));
  for (const state of states) {
    // Nothing would tell a collection that the write has none of its rows left in that it is done,
    // and the rows that stream would wait for it.
    if (!left.has(state)) state.transactions.delete(id);
    state.recomputeOptimisticState(true);
    if (state.pendingSyncedTransactions.length > 0) state.commitPendingTransactions();
  }
}

/** False for a write that is not on the device now: one to a signed-out account must not be. */
async function keepTaken(id: string, taken: readonly TakenMutation[]) {
  if (taken.length === 0 || isSigningOut()) return false;
  return takenWrites.take(id, taken);
}

/**
 * Sorts a failed write into one to retry (the connection or the server may come back, or
 * the user may sign in again) and one that will never succeed. Retried errors get fixed
 * messages: the outbox gives up on any whose message mentions some 4xx status codes.
 */
function classifyWriteError(error: unknown): Error {
  // A protocol mismatch must never become a permanent rejection that discards local edits.
  if (error instanceof CompatibilityError) return new Error(error.message);
  // Already reported.
  if (error instanceof NonRetriableError) return error;
  if (error instanceof z.ZodError) return reject('Invalid change');
  if (error instanceof BlockedError) {
    updateSyncStatus({ offline: false });
    return error;
  }
  if (error instanceof ApiError) {
    // `sendChange` has said so, unless the token was replaced: the retry sends the new one.
    if (error.status === 401) return new Error('Waiting for sign-in');
    // Only the server itself can say a write will never succeed.
    if (error.refused && error.status < 500 && error.status !== 408 && error.status !== 429) {
      updateSyncStatus({ offline: false });
      // A 404 is an edit to something deleted on another device before it arrived.
      return reject(
        error.status === 404 ? 'It was deleted on another device.' : 'The server turned it down.',
      );
    }
    updateSyncStatus({ offline: true });
    return new Error('Server unavailable');
  }
  // `fetch` rejects when the server cannot be reached.
  updateSyncStatus({ offline: true });
  return new Error('Server unreachable');
}

/** Whether the server may have done what a request asked for though this is how it ended. */
const mayHaveArrived = (error: unknown) =>
  !wasNeverSent(error) &&
  !(error instanceof ChangeHeldError) &&
  !(error instanceof CompatibilityError) &&
  !(error instanceof ProxySignInError) &&
  !(error instanceof ApiError && error.status < 500 && error.status !== 408);

/** Whether something in front of the server kept a write, rather than being unable to pass it on. */
const isProxyRefusal = (error: unknown): error is UnexpectedAnswer | ApiError | ProxySignInError =>
  error instanceof UnexpectedAnswer ||
  // Its 401. One that is left as an `ApiError` ended the session.
  error instanceof ProxySignInError ||
  (error instanceof ApiError &&
    !error.refused &&
    error.status < 500 &&
    ![401, 408, 429].includes(error.status));

/** Writes the user gave up on, which are dropped in place of their next try. */
const discarded = new Set<string>();
/** Those that the device is taking out of the outbox for that. Each settles once it has, or could not. */
const discarding = new Map<string, Promise<void>>();

/**
 * Notes that the first write in the outbox is held up on its way, by what is left of it to send, or
 * with nothing left that it is not. What was sent directly is undone, so it holds nothing up.
 */
function noteBlocked({ id, metadata }: QueuedWrite, left: PendingMutation[]) {
  if (sentDirectly.has(id)) return;
  const [request] = requestsOf({ id, metadata, mutations: left });
  const change = request?.mutations[0];
  if (!change) return updateSyncStatus({ blocked: null });
  const next = { id, ...describeChange(change, syncedOf(change)) };
  const { blocked } = getSyncStatus();
  if (!blocked || !isSame(blocked, next)) updateSyncStatus({ blocked: next });
}

/**
 * Drops the change that something in front of the server keeps refusing, and undoes it here, with
 * the later ones that count on it. The rest is then sent. One that gets through after all before then
 * stays. Throws when nothing can be dropped now, or when the device cannot take it out of the outbox,
 * where the next page would find it: then nothing changes.
 */
export async function discardBlockedWrite(id: string) {
  // biome-ignore lint/complexity/useLiteralKeys: private, and the only way to send before the wait is over.
  const sender = executor['executor'];
  // It may be on its way.
  await sender?.executeAll().catch(() => {});
  // By the outbox and not by what is shown: that try may have failed in another way. One that got
  // through can still be there, until it has streamed.
  if (!queuedWrites().some((write) => write.id === id) || !getPendingWriteIds().includes(id))
    return;
  if (isSigningOut()) return;
  if (!onlineDetector.isOnline()) throw new Error('Nothing can be sent now.');
  const removing = finished.takeOut(id).then(() => void discarded.add(id));
  // A try that begins meanwhile waits to know.
  discarding.set(
    id,
    removing.catch(() => {}),
  );
  try {
    await removing;
  } finally {
    discarding.delete(id);
  }
  // Undoing it must not store it again (`storeAgain`).
  settlePendingWrite(id);
  await dropDependants(id);
  if (getSyncStatus().blocked?.id === id) updateSyncStatus({ blocked: null });
  sender?.resetRetryDelays();
  await sender?.executeAll();
}

/**
 * Takes out of the outbox what was built on a discarded write: the server would refuse it, change by
 * change, and say that something was deleted on another device or still in use. What it takes
 * without that write stays. A change goes with all that it predicts. Stored right after the discarded
 * one has left the outbox, since a device that cannot take that out must not lose these. A page that
 * closes in between sends them, and the server refuses them.
 */
async function dropDependants(id: string) {
  const queue = queuedWrites();
  const place = queue.findIndex((write) => write.id === id);
  const write = queue[place];
  if (!write) return;
  const nameOf = (collectionId: string, key: unknown) => JSON.stringify([collectionId, key]);
  const gone = new Set<string>();
  const isGone: IsGone = (collectionId, key) => gone.has(nameOf(collectionId, key));
  const forgotten: Forgotten = new Map();
  const staying = rowsThatStay();
  const lose = (mutations: readonly PendingMutation[]) => {
    for (const mutation of mutations) {
      undone.add(mutation);
      staying.undone(mutation, syncedOf(mutation));
      const { type, collection, key } = mutation;
      // An earlier try may have got through though its answer was lost.
      if (type === 'insert' && !streamedRow(collection, key)) gone.add(nameOf(collection.id, key));
    }
  };
  lose(write.mutations);
  const changed = new Set<string>();
  const cleared = new Set<State>();
  const out: { from: QueuedWrite; rows: Set<string> }[] = [];
  for (const later of queue.slice(place + 1)) {
    const rows = new Set<string>();
    for (const { mutations } of requestsOf(later)) {
      const [own, ...predicted] = mutations;
      const synced = own && syncedCollections.get(own.collection.id);
      if (!synced) continue;
      let isLost = isLostWithout(own, synced, isGone) || staying.refuse(own);
      if (!isLost && forgetGone(own, synced, isGone, forgotten)) {
        changed.add(later.id);
        cleared.add(own.collection._state);
        // All it did was to name what is gone.
        isLost = own.type === 'update' && Object.keys(own.changes).length === 0;
      }
      const lost = isLost
        ? mutations
        : predicted.filter(({ type, collection, key }) => {
            return type !== 'insert' && isGone(collection.id, key);
          });
      lose(lost);
      for (const { globalKey } of lost) rows.add(globalKey);
      for (const mutation of mutations) if (!lost.includes(mutation)) staying.made(mutation);
    }
    if (rows.size === 0) continue;
    changed.add(later.id);
    out.push({ from: later, rows });
  }
  // While they are still there, so that what they did comes out of the rows of the others.
  const corrected = showThroughNewer();
  for (const state of cleared) state.recomputeOptimisticState(true);
  for (const { from, rows } of out) takeOut(from, rows);
  // Nothing is left of these to send.
  const emptied = out.map(({ from }) => from).filter(({ mutations }) => mutations.length === 0);
  for (const each of emptied) discarded.add(each.id);
  await corrected;
  await storeAgain(changed);
  for (const each of emptied) settlePendingWrite(each.id);
}

function reject(reason: string) {
  reportUnsaved(reason);
  return new NonRetriableError(reason);
}

function reportUnsaved(reason: string) {
  toast.error('A change could not be saved', { description: reason });
}

/** Has the change that is under way sent once more right after this try, if that fails. */
async function sendAgain() {
  // biome-ignore lint/complexity/useLiteralKeys: private, and the only way to send before the wait is over.
  const sender = executor['executor'];
  const [trying] = queuedWrites();
  await sender?.executeAll();
  // The ones after it are first sent once it is through, to a server that is back.
  const isStillFirst = queuedWrites()[0]?.id === trying?.id;
  if (isStillFirst) sender?.resetRetryDelays();
  await sender?.executeAll();
}

// A try under way as the server comes back may have begun before that, and fail. One whose own check
// found the server back has yet to send anything, and needs no second. Nor does the one that the
// detector starts, so this comes before it.
onServerBack(() => {
  // biome-ignore lint/complexity/useLiteralKeys: private, and the only way to learn of it.
  const isTrying = Boolean(executor['executor']?.getRunningCount());
  if (isTrying && isWriteUnderWay()) sendAgain().catch(() => {});
});
const onlineDetector = createOnlineDetector();
// The account stays after all, or its sign-out failed: what was held goes at once.
let wasHeld = mayNotSave();
onSignOutMark(() => {
  const before = wasHeld;
  wasHeld = mayNotSave();
  if (before && !wasHeld) onlineDetector.wakeOutbox();
});
const leaderName = outboxName(user?.id ?? '');
const leader =
  outbox.durable && OutboxLeader.isSupported() ? new OutboxLeader(leaderName) : undefined;

// Already durable: they came from the outbox.
const restoredWrites = new Set<string>();
/** When the newest write was queued, by the clock of `nextQueueTime`. */
let lastQueued = 0;

/**
 * The outbox: writes are stored on the device before they are sent, and sent in order,
 * retrying until the server has them. Only one tab per user keeps the outbox; the others
 * send their writes straight away and need a connection.
 */
const executor = startOfflineExecutor({
  collections: writableCollections,
  mutationFns: { push: pushWrites },
  storage: outbox.storage,
  // Browsers offer Web Locks to secure origins only. An outbox in memory is this tab's alone.
  leaderElection:
    leader ?? (outbox.durable ? new BroadcastChannelLeader(leaderName) : soleLeader()),
  onlineDetector,
  onLeadershipChange: (isLeader) => {
    // The tab that has the outbox now finds out for itself what is blocked.
    updateSyncStatus({ sharedTab: !isLeader, ...(!isLeader && { blocked: null }) });
    // Nor can it tell what is done, and sends that again.
    if (!isLeader) finished.forget();
  },
  // Called with the writes an earlier visit, or the tab that had the outbox before this one,
  // left in it. They show as pending until they sync.
  beforeRetry: (queued) => {
    for (const { id, createdAt } of queued) {
      restoredWrites.add(id);
      addPendingWrite(id);
      lastQueued = Math.max(lastQueued, createdAt.getTime());
    }
    return queued;
  },
});

/** The reading of what the outbox already held: until it is done, or tried again if it failed. */
let reading: Promise<void> | null = null;
/** Whether the last reading failed, so that what the outbox holds still waits to be sent. */
let unread = false;
/** Whether the queue itself has been read, also when reading the taken changes then failed. */
let queueRead = false;
// biome-ignore lint/complexity/useLiteralKeys: private, as below.
const readQueue = executor['loadAndReplayTransactions'].bind(executor);
function readOutbox() {
  unread = false;
  // Not twice: it is being sent by then, and what the server takes meanwhile would go again.
  const queue = queueRead
    ? Promise.resolve()
    : readQueue().then(() => {
        queueRead = true;
        showUnderNewer();
      });
  const read = queue.then(() => {
    void showThroughNewer();
    return restoreTaken();
  });
  reading = read;
  read.then(
    () => {
      if (reading === read) reading = null;
    },
    (error: unknown) => {
      if (reading === read) unread = true;
      console.error('The outbox could not be read.', error);
    },
  );
  return read;
}
// Also when this tab takes the outbox over from another. The package sends new writes while it
// still reads the older ones then, and after it has failed to. The page opens all the same when
// it cannot be read: the rows still show, and `olderWritesRead` holds the writes back.
// biome-ignore lint/complexity/useLiteralKeys: private, and the only way to learn of both.
executor['loadAndReplayTransactions'] = () => {
  queueRead = false;
  return readOutbox().catch(() => {});
};
keepTrying(executor, finished, (id) => givenUp.has(id) || discarded.has(id));

/**
 * Settles once the older writes are read, so that a new one goes after them. A reading that
 * failed is tried once more, by the first of the writes that waited for it. While they cannot be
 * read a write is refused, and reported, rather than sent ahead of them.
 */
function olderWritesRead(read: Promise<void>) {
  return read.catch(() => (reading === read ? readOutbox() : reading));
}

/**
 * Shows what the server has taken, before anyone can edit the rows from before that. So the page
 * waits for the device's rows however long they take. If the device goes silent while the server
 * answers, the rows come from there. With neither, the page opens without rows to edit, and shows
 * these if the device answers after all.
 */
function restoreTaken() {
  const restoring = takenWrites.restore(showThroughNewer);
  return database ? database.whileAnswering(restoring) : restoring;
}

type State = PendingMutation['collection']['_state'];
const isActive = ({ state }: Transaction) => state === 'pending' || state === 'persisting';

/**
 * Has the older writes show where the server gets them: after what this tab sent straight away and
 * before what it queues behind them. The package restores them as if they were made now, and the
 * newest write to a row is the one that shows.
 */
function showUnderNewer() {
  // biome-ignore lint/complexity/useLiteralKeys: private, and the only way to them.
  const older: Map<string, Transaction> = executor['restorationTransactions'];
  let sentAt = 0;
  for (const { _state: state } of Object.values(writableCollections))
    for (const transaction of state.transactions.values())
      if (sentDirectly.has(transaction.id) && isActive(transaction))
        sentAt = Math.max(sentAt, transaction.createdAt.getTime());
  const touched = new Set<State>();
  for (const restored of older.values()) {
    const states = new Set(restored.mutations.map(({ collection }) => collection._state));
    // Out and in again, since they are sorted as they go in. Those of one time keep the order they
    // were restored in.
    for (const state of states) state.transactions.delete(restored.id);
    restored.createdAt = new Date(sentAt);
    for (const state of states) {
      state.transactions.set(restored.id, restored);
      touched.add(state);
    }
    // A write that fails takes all that are pending on its rows with it. This one is still queued.
    const rollback = restored.rollback.bind(restored);
    restored.rollback = (config) => (config?.isSecondaryRollback ? restored : rollback(config));
  }
  for (const state of touched) state.recomputeOptimisticState(true);
}

const isSame = (a: object, b: object) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Has a write to one field of a row leave what the older writes did to it showing. A write shows,
 * and is stored with, the whole row as it was when it was made, which may be before this page had
 * read those, or have the values of one that has failed since. `changes`, and the fields that are
 * sent with them, stay as they are, so nothing of an older write is sent with a newer one.
 */
function showThroughNewer() {
  const corrected = new Set<string>();
  const queued = new Map(queuedWrites().map((write) => [write.id, write]));
  for (const synced of syncedCollections.values()) {
    const collection = synced.collection as unknown as PendingMutation['collection'];
    const { _state: state } = collection;
    /** By row, the fields that the writes so far have set, and whether they leave it deleted. */
    const older = new Map<string, { fields: object; deleted: boolean }>();
    let changed = false;
    // In the order the server gets them, and what it has taken before all the others.
    for (const transaction of state.transactions.values()) {
      if (!isActive(transaction)) continue;
      for (const mutation of transaction.mutations) {
        // The others are not all here.
        if (mutation.collection._state !== state) continue;
        const { globalKey, type } = mutation;
        const before = older.get(globalKey);
        const failed = undone.has(mutation);
        const wasShown = mutation.optimistic;
        if (failed) mutation.optimistic = false;
        if (type === 'insert') {
          const streamed = failed ? streamedRow(collection, mutation.key) : undefined;
          if (!failed) older.set(globalKey, { fields: mutation.modified, deleted: false });
          // The writes after it get the row another device made, or have none to edit.
          else if (!before)
            older.set(globalKey, {
              fields: streamed ?? synced.blank?.(mutation.modified) ?? {},
              deleted: !streamed && !synced.blank,
            });
        } else if (type === 'delete') {
          older.set(globalKey, { fields: before?.fields ?? {}, deleted: !failed });
        } else {
          if (before && !failed) {
            const { predicted } = metadataOf(queued.get(transaction.id) ?? transaction);
            if (predicted.includes(globalKey)) moveWeights(synced, mutation, before.fields);
          }
          let set: object = appliedChanges(synced, mutation);
          if (before) {
            const original = { ...mutation.original, ...before.fields };
            const modified = { ...mutation.modified, ...before.fields, ...set };
            if (!isSame(original, mutation.original) || !isSame(modified, mutation.modified)) {
              Object.assign(mutation, { original, modified });
              corrected.add(transaction.id);
              changed = true;
            }
            // An edit does not bring a deleted row back.
            if (!failed) mutation.optimistic = !before.deleted;
          }
          // The writes after one that failed get back what it replaced, or what has streamed
          // since, unless a change before it is newer still.
          if (failed) {
            const row = new Map(
              Object.entries({
                ...mutation.original,
                ...streamedRow(collection, mutation.key),
                ...before?.fields,
              }),
            );
            set = Object.fromEntries(Object.keys(set).map((field) => [field, row.get(field)]));
          }
          older.set(globalKey, {
            fields: { ...before?.fields, ...set },
            deleted: before?.deleted ?? false,
          });
        }
        if (mutation.optimistic !== wasShown) changed = true;
      }
    }
    if (changed) state.recomputeOptimisticState(true);
  }
  return storeAgain(corrected);
}

/**
 * Has a predicted change take its grams from what the changes before it leave, as the server will.
 * Without this, a bag would go on missing the dose of a brew that was undone before a later one.
 */
function moveWeights({ weights = [] }: Synced, mutation: PendingMutation, before: object) {
  const [had, left]: object[] = [mutation.original, mutation.modified];
  for (const field of weights) {
    if (!(field in mutation.changes)) continue;
    const [held, from, to] = [before, had, left].map(
      (row) => z.number().safeParse(row && Reflect.get(row, field)).data,
    );
    if (held === undefined || from === undefined || to === undefined || held === from) continue;
    const moved = { [field]: moveWeight(held, from, to) };
    Object.assign(mutation, { changes: { ...mutation.changes, ...moved } });
  }
}

/**
 * Stores queued writes with the rows they have now. Not one that the server has taken, which is
 * about to leave the outbox and would be sent again. One of this page that is still on its way to
 * the outbox is stored again once it is there.
 */
async function storeAgain(ids: ReadonlySet<string>) {
  if (ids.size === 0 || isSigningOut()) return;
  const queued = queuedWrites().filter(({ id }) => !givenUp.has(id));
  for (const id of ids) if (!queued.some((each) => each.id === id)) correctedUnstored.add(id);
  await finished.store(ids);
}

/** The writes in the outbox, as this page has them. */
function queuedWrites(): OfflineTransaction[] {
  // biome-ignore lint/complexity/useLiteralKeys: private, and the only way to them.
  return executor['scheduler'].getAllPendingTransactions();
}

/** Takes changes that failed for good off the screen and out of the writes made after them. */
function undo(mutations: readonly PendingMutation[]) {
  for (const mutation of mutations) undone.add(mutation);
  return showThroughNewer();
}

function soleLeader() {
  return {
    requestLeadership: async () => true,
    releaseLeadership: () => {},
    isLeader: () => true,
    onLeadershipChange: () => () => {},
  };
}

const updateConnection = () => updateSyncStatus({ offline: !onlineDetector.isConnected() });
updateConnection();
window.addEventListener('offline', updateConnection);
// When the connection returns, and when the app comes back.
onlineDetector.onConnection(() => {
  updateConnection();
  if (onlineDetector.isConnected()) tryAgainSoon();
});
// Also when the server is back, which says nothing about the connection: the device is offline until
// a change gets through, and a shape that does must not hurry one that keeps failing.
onlineDetector.subscribe(() => {
  if (unread) readOutbox().catch(() => {});
});

await executor.waitForInit();
// A tab without the outbox shows them too, before anyone can edit the rows from before them.
if (!executor.isOfflineEnabled)
  await restoreTaken().catch((error: unknown) =>
    console.error('The outbox could not be read.', error),
  );

/**
 * Queue times order the outbox, so they only go up: two writes in one millisecond, or a clock
 * set back between them, must not swap.
 */
function nextQueueTime() {
  lastQueued = Math.max(Date.now(), lastQueued + 1);
  return new Date(lastQueued);
}

/**
 * The outbox's transaction in the tab that keeps it, or that can have it since no tab does now;
 * a direct one in the others.
 */
function createWrite(metadata: WriteMetadata) {
  if (!executor.isOfflineEnabled && !leader?.isVacant())
    return executor.createOfflineTransaction({
      mutationFnName: 'push',
      autoCommit: false,
      metadata,
    });
  return new OfflineTransactionAPI(
    { mutationFnName: 'push', autoCommit: false, metadata },
    pushWrites,
    async (queued) => {
      // What the last tab left goes first. Sent after this write, it would undo it.
      if (!executor.isOfflineEnabled) await leader?.takeOver();
      if (!executor.isOfflineEnabled) {
        // Another tab had the outbox first.
        await pushWrites({ transaction: queued });
        executor.resolveTransaction(queued.id, undefined);
        return;
      }
      try {
        if (reading) await olderWritesRead(reading);
        refuseDropped(queued.id);
        const timed = { ...queued, createdAt: nextQueueTime() };
        correctedUnstored.delete(queued.id);
        // At once, and once more by the executor, which only gets to it after the change is on
        // screen: a page killed right then would lose what its user saw.
        // biome-ignore lint/complexity/useLiteralKeys: private.
        void executor['outbox']?.add(timed).catch(() => {});
        // biome-ignore lint/complexity/useLiteralKeys: private, and the only way to set the time.
        await executor['persistTransaction'](timed);
      } catch (error) {
        await undo(queued.mutations);
        // It must not be sent by the next page.
        await finished.finish(queued.id);
        throw error;
      }
      if (correctedUnstored.delete(queued.id)) await storeAgain(new Set([queued.id]));
      if (outbox.durable) noteStored(queued.id);
    },
    executor,
  );
}

/** Makes changes that the server makes by itself, as part of the change made before them. */
export type Predict = (change: () => void) => void;

/**
 * Marks the changes that are only predicted. The rest are sent, so a row cannot be both in one
 * write: the request would leave out a person's change, or send a predicted one as theirs.
 */
function trackPredicted(predicted: string[]) {
  const seen = new Map<string, PendingMutation>();
  const refuse = () => {
    throw new Error('A write cannot both change a row and predict it.');
  };
  const byRow = () =>
    new Map(getActiveTransaction()?.mutations.map((each) => [each.globalKey, each]));
  const predict: Predict = (change) => {
    const before = byRow();
    change();
    const after = byRow();
    for (const [row, mutation] of before)
      if (!seen.has(row) && after.get(row) !== mutation) refuse();
    for (const [row, mutation] of after) if (before.get(row) !== mutation) seen.set(row, mutation);
  };
  /** Called once all changes are made. */
  const finish = () => {
    const made = byRow();
    for (const [row, mutation] of seen) if (made.get(row) !== mutation) refuse();
    if (seen.size > 0 && seen.size === made.size)
      throw new Error('A write needs a change that is sent.');
    predicted.push(...seen.keys());
  };
  return { predict, finish };
}

/**
 * Applies the changes `mutate` makes to the collections optimistically and queues them for
 * the server. The returned transaction's `isPersisted.promise` settles once the server has
 * them, which offline can be much later.
 *
 * Each change is one request. Those the server makes by itself with one of them, in whichever
 * collection, are made inside `predict` right after it: they show at once, are not sent, and wait
 * for the same transaction to stream back.
 */
export function write(mutate: (predict: Predict) => void): Transaction {
  if (mayNotSave()) {
    const reason = 'This account is signing out. Changes cannot be saved.';
    reportUnsaved(reason);
    throw new Error(reason);
  }
  const metadata: WriteMetadata = { predicted: [], places: {}, unanswered: [] };
  const offline = createWrite(metadata);
  const { predict, finish } = trackPredicted(metadata.predicted);
  const transaction = offline.mutate(() => {
    try {
      mutate(predict);
      finish();
    } catch (error) {
      // Nothing of a write that could not be made stays on screen.
      const unmade = getActiveTransaction();
      unmade?.isPersisted.promise.catch(() => {});
      unmade?.rollback({ isSecondaryRollback: true });
      throw error;
    }
  });
  madeHere.add(transaction.id);
  noteOwnChange(transaction.mutations.map(({ key }) => String(key)));
  for (const { collection } of transaction.mutations) {
    const { position } = shapeLogs.of(collection.id);
    if (position) metadata.places[collection.id] = position;
  }
  addPendingWrite(transaction.id);
  unstoredWrites.add(transaction.id);
  const settle = () => {
    madeHere.delete(transaction.id);
    noteStored(transaction.id);
    settlePendingWrite(transaction.id);
  };
  offline.commit().then(settle, (error: unknown) => {
    settle();
    // `pushWrites` reports the changes the server refused. Anything else failed on the
    // device: in a tab without the outbox, a write that could not be sent straight away.
    if (!(error instanceof NonRetriableError)) {
      reportUnsaved(
        // Not whether another tab has the outbox now: this one may have taken it over since.
        !sentDirectly.has(transaction.id)
          ? 'It could not be stored on this device.'
          : error instanceof BlockedError
            ? 'Something between this device and your server refused it.'
            : 'Dial is open in another tab, and only that tab can save changes offline.',
      );
    }
  });
  return transaction;
}

/** Has none of what waits be sent any more. Signing in again does not bring it back. */
function giveUpAll() {
  for (const id of getPendingWriteIds()) {
    givenUp.add(id);
    noteStored(id);
  }
  finished.forget();
}
outbox.onDeleted(giveUpAll);

// A sign-out counts what waits once each tab has stored what it was saving. An outbox in memory is
// this page's alone, and only this page can count it.
if (user)
  void tellWhenHeld(user.id, async () => {
    if (!outbox.durable || unstoredWrites.size === 0) return;
    await new Promise<void>((resolve) => {
      onAllStored = resolve;
    });
  }).catch(() => {});

window.addEventListener('beforeunload', (event) => {
  // What its user agreed to lose needs no question.
  if (unstoredWrites.size > 0 && !isSigningOut()) event.preventDefault();
});

async function clearOutbox(goesOn: GoesOn) {
  // The account can sign in again before this page has gone (`storeSession`).
  giveUpAll();
  unstoredWrites.clear();
  // One that cannot be read is still deleted below.
  await executor.clearOutbox().catch(() => {});
  executor.dispose();
  await outbox.destroy(goesOn);
}

if (user) {
  registerLocalData(user.id, async (goesOn) => {
    // Both are tried: what cannot be deleted must not keep the rest.
    const results = await Promise.allSettled([clearOutbox(goesOn), database?.destroy(goesOn)]);
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
  });
}

/** A reload must wait for in-flight writes to reach durable storage or the server. */
export async function waitForPendingWritesStored(): Promise<void> {
  const deadline = Date.now() + 10_000;
  const unstored = () =>
    getPendingWriteIds().filter((id) => !restoredWrites.has(id) && !givenUp.has(id));
  const { signedOut, incompatibility } = getSyncStatus();
  if (!outbox.durable && (signedOut || incompatibility) && unstored().length) {
    // Nothing can store them, and sending them waits for what this page is left for.
    if (
      !window.confirm(
        'This browser keeps no changes for later. Those not saved yet will be lost. Continue?',
      )
    )
      throw new StayError('Some changes are only on this page.');
    unstoredWrites.clear();
    return;
  }
  while (unstored().length) {
    const queued = new Set(outbox.durable ? (await executor.peekOutbox()).map(({ id }) => id) : []);
    if (unstored().every((id) => queued.has(id))) return;
    if (Date.now() >= deadline) {
      throw new Error('Changes are still being saved. Wait a moment and try reloading again.');
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
