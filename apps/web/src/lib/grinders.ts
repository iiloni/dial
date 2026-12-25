import {
  type CreateBurrZeroEvent,
  type CreateGrinder,
  createBurrZeroEventSchema,
  createGrinderSchema,
  suitsBurrEvent,
  type UpdateBurrZeroEvent,
  type UpdateGrinder,
  updateBurrZeroEventSchema,
  updateGrinderSchema,
} from '@dial/shared';
import { eq, useLiveQuery } from '@tanstack/react-db';
import { uuidv7 } from 'uuidv7';
import { forgetInBrews, refuseWhileBrewed } from './brewRefs';
import { write } from './collections';
import { sinceFlag } from './flags';
import { type New, newRow } from './newRow';
import { burrZeroEvents } from './synced/burrZeroEvents';
import { grinders } from './synced/grinders';

/** Every grinder, archived ones too, by name. `defaultGrinder` picks the one to start with. */
export function useGrinders() {
  const { data, isLoading } = useLiveQuery((q) =>
    q.from({ grinder: grinders }).orderBy(({ grinder }) => grinder.name),
  );
  return { grinders: data, isLoading };
}

/** The Burr & Zero Log of every grinder, for what reads the grinds of many brews. */
export function useBurrZeroLog() {
  const { data, isLoading } = useLiveQuery((q) => q.from({ event: burrZeroEvents }));
  return { events: data, isLoading };
}

/** A grinder's Burr & Zero Log, newest first. */
export function useBurrZeroEvents(grinderId: string) {
  const { data, isLoading } = useLiveQuery(
    (q) =>
      q
        .from({ event: burrZeroEvents })
        .where(({ event }) => eq(event.grinderId, grinderId))
        .orderBy(({ event }) => event.occurredAt, 'desc')
        .orderBy(({ event }) => event.id, 'desc'),
    [grinderId],
  );
  return { events: data, isLoading };
}

/** One entry of any grinder's log. Undefined when there is none, or none yet while it is loading. */
export function useLogEntry(id: string) {
  const { data, isLoading } = useLiveQuery(
    (q) => q.from({ event: burrZeroEvents }).where(({ event }) => eq(event.id, id)),
    [id],
  );
  return { entry: data[0], isLoading };
}

/** The server takes the mark from the others when a grinder becomes the default. */
function clearOtherDefaults(id: string) {
  for (const other of [...grinders.values()])
    if (other.isDefault && other.id !== id)
      grinders.update(other.id, (draft) => {
        draft.isDefault = false;
      });
}

/** Returns the id of the new grinder. */
export function addGrinder(values: New<typeof createGrinderSchema>) {
  const grinder: CreateGrinder = createGrinderSchema.parse({ ...values, id: uuidv7() });
  write((predict) => {
    grinders.insert({ ...grinder, archivedAt: null, ...newRow() });
    if (grinder.isDefault) predict(() => clearOtherDefaults(grinder.id));
  });
  return grinder.id;
}

export function updateGrinder(id: string, values: UpdateGrinder) {
  const { archived, ...changes } = updateGrinderSchema.parse(values);
  return write((predict) => {
    const becomesDefault = changes.isDefault && !grinders.get(id)?.isDefault;
    grinders.update(id, (draft) => {
      Object.assign(draft, changes);
      if (archived !== undefined) draft.archivedAt = sinceFlag(archived, draft.archivedAt);
    });
    if (becomesDefault) predict(() => clearOtherDefaults(id));
  });
}

/** Its Burr & Zero Log goes with it. Offer it only without brews: the server refuses. */
export function deleteGrinder(id: string) {
  refuseWhileBrewed('grinderId', id);
  return write((predict) => {
    grinders.delete(id);
    predict(() => {
      for (const event of [...burrZeroEvents.values()])
        if (event.grinderId === id) burrZeroEvents.delete(event.id);
      forgetInBrews('grinderId', id);
    });
  });
}

/** Swap burrs or Adjust zero point. Returns the id of the new entry. */
export function addBurrZeroEvent(values: New<typeof createBurrZeroEventSchema>) {
  const event: CreateBurrZeroEvent = createBurrZeroEventSchema.parse({ ...values, id: uuidv7() });
  write(() => burrZeroEvents.insert({ ...event, ...newRow() }));
  return event.id;
}

export function updateBurrZeroEvent(id: string, values: UpdateBurrZeroEvent) {
  const changes = updateBurrZeroEventSchema.parse(values);
  const event = burrZeroEvents.get(id);
  if (event && !suitsBurrEvent(event.eventType, changes))
    throw new Error('That field is for the other type of event.');
  return write(() =>
    burrZeroEvents.update(id, (draft) => {
      Object.assign(draft, changes);
    }),
  );
}

export function deleteBurrZeroEvent(id: string) {
  return write(() => burrZeroEvents.delete(id));
}
