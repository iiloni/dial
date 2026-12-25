import type { BurrZeroEvent, createBrewerSchema, createGrinderSchema } from '@dial/shared';
import { toast } from 'sonner';
import { closeIfOpen, offerUndo } from './bagActions';
import { addBrewer, deleteBrewer, updateBrewer } from './brewers';
import { hasBrews } from './brewRefs';
import { BURR_EVENT_NAMES, offsetText } from './gearText';
import {
  addBurrZeroEvent,
  addGrinder,
  deleteBurrZeroEvent,
  deleteGrinder,
  updateGrinder,
} from './grinders';
import { haptics } from './haptics';
import type { New } from './newRow';
import { brewers } from './synced/brewers';
import { burrZeroEvents } from './synced/burrZeroEvents';
import { grinders } from './synced/grinders';

/**
 * What one tap does to a grinder, a brewer or the Burr & Zero Log, as `lib/bagActions.ts` does it to
 * a bag: at once, with a toast and Undo. Deleting gear has no Undo, so `GearSheets` asks first.
 */

export type GearKind = 'grinder' | 'brewer';

const GEAR = {
  grinder: {
    name: (id: string) => grinders.get(id)?.name,
    isBrewed: (id: string) => hasBrews('grinderId', id),
    isArchived: (id: string) => Boolean(grinders.get(id)?.archivedAt),
    archive: (id: string, archived: boolean) => updateGrinder(id, { archived }),
    remove: deleteGrinder,
  },
  brewer: {
    name: (id: string) => brewers.get(id)?.name,
    isBrewed: (id: string) => hasBrews('brewerId', id),
    isArchived: (id: string) => Boolean(brewers.get(id)?.archivedAt),
    archive: (id: string, archived: boolean) => updateBrewer(id, { archived }),
    remove: deleteBrewer,
  },
};

function offerRemoval(kind: GearKind, id: string) {
  const { name, isBrewed, remove } = GEAR[kind];
  offerUndo(id, `Added ${name(id)}`, () => {
    // One that has been brewed with since stays, and its view offers Archive.
    if (name(id) === undefined || isBrewed(id)) return;
    closeIfOpen(id);
    remove(id);
  });
}

export function addNewGrinder(values: New<typeof createGrinderSchema>) {
  const id = addGrinder(values);
  haptics.success();
  offerRemoval('grinder', id);
  return id;
}

export function addNewBrewer(values: New<typeof createBrewerSchema>) {
  const id = addBrewer(values);
  haptics.success();
  offerRemoval('brewer', id);
  return id;
}

/** Hides it from what brews pick from, or brings it back. Its brews stay as they are. */
export function archiveGear(kind: GearKind, id: string, archived: boolean) {
  const { name, archive } = GEAR[kind];
  const said = name(id);
  if (said === undefined) return;
  archive(id, archived);
  haptics.success();
  offerUndo(id, archived ? `Archived ${said}` : `${said} is back in use`, () => {
    if (name(id) !== undefined) archive(id, !archived);
  });
}

/** For good, once it has been asked. */
export function removeGear(kind: GearKind, id: string) {
  const { name, isBrewed, isArchived, remove } = GEAR[kind];
  // A brew can have come from another device while it was asked. The server would refuse.
  if (isBrewed(id)) {
    toast(`${name(id)} has brews now, so it stays`, {
      id: `cellar-${id}`,
      action: isArchived(id)
        ? undefined
        : { label: 'Archive', onClick: () => archiveGear(kind, id, true) },
    });
    return;
  }
  closeIfOpen(id);
  toast.dismiss(`cellar-${id}`);
  remove(id);
}

/** What new brews start with. The mark goes from the one that had it, and Undo gives it back. */
export function makeDefaultGrinder(id: string) {
  const before = [...grinders.values()].find(({ isDefault }) => isDefault)?.id;
  updateGrinder(id, { isDefault: true });
  haptics.success();
  offerUndo(id, `New brews start with ${grinders.get(id)?.name}`, () => {
    // Another one has it by now.
    if (!grinders.get(id)?.isDefault) return;
    if (before && grinders.has(before)) updateGrinder(before, { isDefault: true });
    else updateGrinder(id, { isDefault: false });
  });
}

/** The same among the brewers of one archetype. */
export function makeDefaultBrewer(id: string) {
  const archetype = brewers.get(id)?.archetype;
  const before = [...brewers.values()].find(
    (brewer) => brewer.archetype === archetype && brewer.isDefaultForArchetype,
  )?.id;
  updateBrewer(id, { isDefaultForArchetype: true });
  haptics.success();
  offerUndo(id, `${brewers.get(id)?.name} comes first now`, () => {
    if (!brewers.get(id)?.isDefaultForArchetype) return;
    if (before && brewers.has(before)) updateBrewer(before, { isDefaultForArchetype: true });
    else updateBrewer(id, { isDefaultForArchetype: false });
  });
}

type LogValues = Pick<
  BurrZeroEvent,
  'grinderId' | 'eventType' | 'occurredAt' | 'zeroOffsetDelta' | 'burrLabel' | 'note'
>;

const logged = ({ eventType, zeroOffsetDelta: delta }: LogValues) =>
  `${BURR_EVENT_NAMES[eventType]}${delta === null ? '' : `, ${offsetText(delta)}`}`;

/** Swap burrs or Adjust zero point. No brew changes: readings are translated when they are read. */
export function logBurrEvent(values: LogValues) {
  const id = addBurrZeroEvent(values);
  haptics.success();
  offerUndo(values.grinderId, logged(values), () => {
    if (burrZeroEvents.has(id)) deleteBurrZeroEvent(id);
  });
}

export function removeLogEntry(id: string) {
  const entry = burrZeroEvents.get(id);
  if (!entry) return;
  const { grinderId, eventType, occurredAt, zeroOffsetDelta, burrLabel, note } = entry;
  const values = { grinderId, eventType, occurredAt, zeroOffsetDelta, burrLabel, note };
  deleteBurrZeroEvent(id);
  haptics.success();
  offerUndo(grinderId, `Took “${logged(values)}” out of the log`, () => {
    // Back as a new entry: the server has forgotten the old one.
    if (grinders.has(grinderId)) addBurrZeroEvent(values);
  });
}
