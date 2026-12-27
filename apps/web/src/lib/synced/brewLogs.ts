import {
  BREW_FIELD_GROUPS,
  brewLogSchema,
  createBrewSchema,
  servingsSchema,
  updateBrewSchema,
} from '@dial/shared';
import { api } from '../api';
import { asFlag } from '../flags';
import { syncedCollection } from '../syncedCollection';
import { changedFields } from '../writeRequests';

/**
 * The fields that are always sent as one. A recommendation is about its taste, and the server
 * clears it for a new taste that comes without one. So one that stays the same is sent too.
 */
export const BREW_SENT_TOGETHER = [
  ...BREW_FIELD_GROUPS,
  ['tasteBucket', 'guidedRecommendation', 'guidedAccepted'],
] as const;

/** Every brew of the bar, deleted ones too. Change them only through `lib/brews`. */
export const brewLogs = syncedCollection({
  id: 'brewLogs',
  version: 1,
  schema: brewLogSchema.extend({
    /**
     * Only on a brew this device made, until it has streamed: what its caffeine entry starts with,
     * which is where the server keeps it.
     */
    servings: servingsSchema.optional(),
  }),
  key: (brew) => brew.id,
  title: ({ snapshotCoffeeName }) => `the brew of ${snapshotCoffeeName}`,
  needs: { bagId: 'bags', brewerId: 'brewers' },
  mentions: {
    grinderId: { in: 'grinders', follows: ['snapshotGrinderName'], keepsOld: true },
    // Not the old one: an edit has given its coffee back by then.
    freezeIntervalId: { in: 'freezeIntervals' },
    previousBrewId: { in: 'brewLogs' },
  },
  holds: { bagId: 'bags', brewerId: 'brewers', grinderId: 'grinders' },
  requests: {
    insert: (row) => {
      const body = changedFields(createBrewSchema, row);
      return body && api.createBrew(body);
    },
    update: (id, changes) => {
      const body = changedFields(updateBrewSchema, asFlag(changes, 'deletedAt', 'deleted'));
      return body && api.updateBrew(id, body);
    },
  },
  together: BREW_SENT_TOGETHER,
});
