import {
  type BrewLog,
  type BrewRows,
  createBrewSchema,
  planBrew,
  planBrewEdit,
  type UpdateBrew,
  updateBrewSchema,
} from '@dial/shared';
import { deepEquals, eq, useLiveQuery } from '@tanstack/react-db';
import { useMemo } from 'react';
import { uuidv7 } from 'uuidv7';
import { getSignedInUser } from './auth';
import { cellarOf } from './bags';
import { write } from './collections';
import { type New, newRow } from './newRow';
import { bags } from './synced/bags';
import { bars } from './synced/bars';
import { brewers } from './synced/brewers';
import { BREW_SENT_TOGETHER, brewLogs } from './synced/brewLogs';
import { caffeineEntries } from './synced/caffeineEntries';
import { coffees } from './synced/coffees';
import { freezeIntervals } from './synced/freezeIntervals';
import { grinders } from './synced/grinders';
import { useAwaitingSync } from './syncStatus';

/**
 * Brews. Each write is one request, and what it makes of the bag, the portion and the caffeine
 * entry is predicted with the function the server uses (`brewWrites.ts` in `@dial/shared`), so that
 * it shows the same offline. `lib/brews.ts` on the server is the other half of this file.
 */

/**
 * Every brew, newest first, **with the deleted ones**: a session leads back through them
 * (`brewSession`). Leave out those with a `deletedAt` wherever brews are shown or counted.
 */
export function useBrews() {
  const { data, isLoading } = useLiveQuery((q) =>
    q
      .from({ brew: brewLogs })
      .orderBy(({ brew }) => brew.brewedAt, 'desc')
      .orderBy(({ brew }) => brew.id, 'desc'),
  );
  return { brews: data, isLoading };
}

/**
 * The brews made with a grinder or a brewer, newest first, without the deleted ones. While
 * `isAwaited`, there may be more: having none is not known yet.
 */
export function useBrewsWith(what: 'grinderId' | 'brewerId', id: string) {
  const { data, isLoading } = useLiveQuery(
    (q) =>
      q
        .from({ brew: brewLogs })
        .where(({ brew }) => eq(brew[what], id))
        .orderBy(({ brew }) => brew.brewedAt, 'desc')
        .orderBy(({ brew }) => brew.id, 'desc'),
    [what, id],
  );
  const isAwaited = useAwaitingSync(isLoading, 0);
  const brews = useMemo(() => data.filter(({ deletedAt }) => deletedAt === null), [data]);
  return { brews, isAwaited };
}

const NONE: BrewLog[] = [];

/**
 * The same in no order, for what opens while something slides: it reads the collection as it is,
 * where ordering thousands of brews in a query of its own takes many frames on a slow phone.
 */
export function useAllBrews() {
  const { data, isLoading } = useLiveQuery(() => brewLogs);
  return { brews: data ?? NONE, isLoading };
}

/** A bag's brews that are not deleted, newest first. */
export function useBagBrews(bagId: string) {
  const { brews, isLoading } = useAllBrews();
  const ofBag = useMemo(
    () => newestFirst(brews.filter((brew) => brew.bagId === bagId && brew.deletedAt === null)),
    [brews, bagId],
  );
  return { brews: ofBag, isLoading };
}

/** One brew, deleted or not. Undefined when there is none, or none yet while it is loading. */
export function useBrew(id: string) {
  const { data, isLoading } = useLiveQuery(
    (q) => q.from({ brew: brewLogs }).where(({ brew }) => eq(brew.id, id)),
    [id],
  );
  return { brew: data?.[0], isLoading };
}

/** In the order of `useBrews`. */
export const newestFirst = (brews: readonly BrewLog[]) =>
  [...brews].sort((a, b) => (a.brewedAt + a.id < b.brewedAt + b.id ? 1 : -1));

function onDevice<T>(row: T | undefined, what: string): T {
  if (!row) throw new Error(`That ${what} is not on this device.`);
  return row;
}

const rows: BrewRows = {
  cellar: cellarOf,
  coffee: (id) => onDevice(coffees.get(id), 'coffee'),
  brewer: (id) => onDevice(brewers.get(id), 'brewer'),
  grinder: (id) => grinders.get(id),
};

/** The clock and the bar's zone, or this device's until the bar has synced. */
const moment = () => ({
  now: new Date(),
  zone: [...bars.values()][0]?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
});

/** The server refuses it, which offline shows only later. */
function checkPortion(id: string | null | undefined, bagId: string) {
  const portion = freezeIntervals.get(id ?? '');
  if (portion && portion.bagId !== bagId) throw new Error('That portion is of another bag.');
}

type Plan = ReturnType<typeof planBrew> | ReturnType<typeof planBrewEdit>;

/** Shows what the server makes of the cellar. Rows that stay the same are left alone. */
function showCellars(plan: Plan) {
  for (const { id, ...changes } of plan.bags)
    bags.update(id, (draft) => {
      Object.assign(draft, changes);
    });
  for (const { id, weightGrams } of plan.portions)
    freezeIntervals.update(id, (draft) => {
      draft.weightGrams = weightGrams;
    });
}

/**
 * Logs a brew, with how much of it the user drank in `servings`. Returns its id, which is also that
 * of its caffeine entry. `deleteBrew` undoes it. An `id` of the caller's own makes the same brew of
 * two requests, from two tabs for one.
 */
export function logBrew(values: New<typeof createBrewSchema> & { id?: string }) {
  const userId = getSignedInUser()?.id;
  if (!userId) throw new Error('Nobody is signed in.');
  const sent = createBrewSchema.parse({ id: uuidv7(), ...values });
  checkPortion(sent.freezeIntervalId, sent.bagId);
  const plan = planBrew(sent, rows, moment());
  const { brew, entry, servings } = plan;
  const { id } = brew;
  const times = newRow();
  write((predict) => {
    brewLogs.insert({ ...brew, loggedBy: userId, servings, ...times });
    predict(() => {
      showCellars(plan);
      caffeineEntries.insert({
        ...entry,
        id,
        userId,
        source: 'brew',
        brewLogId: id,
        servings,
        ...times,
      });
    });
  });
  return id;
}

/**
 * The fields that a request will have: those that change the row, and those that are sent with one
 * that does. What is worked out from the others would not happen on the server.
 */
function sentOf(brew: BrewLog, values: UpdateBrew): UpdateBrew {
  const now = { ...brew, deleted: brew.deletedAt !== null };
  const changed = new Set(
    Object.entries(values)
      .filter(([field, value]) => !deepEquals(value, now[field as keyof UpdateBrew]))
      .map(([field]) => field),
  );
  for (const fields of BREW_SENT_TOGETHER)
    if (fields.some((field) => changed.has(field))) for (const field of fields) changed.add(field);
  return Object.fromEntries(Object.entries(values).filter(([field]) => changed.has(field)));
}

/**
 * Changes a brew: only the fields that differ from what it has. How much of it was drunk is
 * `updateCaffeineEntry`'s. Returns null when nothing differs, since there is nothing to send.
 */
export function updateBrew(id: string, values: UpdateBrew) {
  const brew = onDevice(brewLogs.get(id), 'brew');
  const sent = sentOf(brew, updateBrewSchema.parse(values));
  if (Object.keys(sent).length === 0) return null;
  checkPortion(sent.freezeIntervalId, sent.bagId ?? brew.bagId);
  const plan = planBrewEdit(brew, sent, rows, moment());
  return write((predict) => {
    brewLogs.update(id, (draft) => {
      Object.assign(draft, plan.brew);
    });
    predict(() => {
      showCellars(plan);
      // Another member's brew has an entry this device never gets.
      if (caffeineEntries.has(id))
        caffeineEntries.update(id, (draft) => {
          Object.assign(draft, plan.entry);
        });
    });
  });
}

/** Gives back its weight and takes away its caffeine. `restoreBrew` undoes it. */
export const deleteBrew = (id: string) => updateBrew(id, { deleted: true });
export const restoreBrew = (id: string) => updateBrew(id, { deleted: false });
