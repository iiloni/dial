import {
  createFreezeIntervalSchema,
  FREEZE_INTERVAL_FIELD_GROUPS,
  freezeIntervalSchema,
  updateFreezeIntervalSchema,
} from '@dial/shared';
import { z } from 'zod';
import { api } from '../api';
import { syncedCollection } from '../syncedCollection';
import { changedFields } from '../writeRequests';
import { bags } from './bags';
import { coffeeName } from './coffees';

const portionSchema = freezeIntervalSchema.extend({
  /**
   * Only on a portion this device made, until it has streamed: what to ask the server for. The
   * row has what that came to here, and the server works it out from its own weights.
   */
  asked: z
    .object({ splitFrom: z.string().optional(), weightGrams: z.number().optional() })
    .optional(),
});

/** The frozen portions of every bag. Change them only through `lib/bags`, since the bag changes too. */
export const freezeIntervals = syncedCollection({
  id: 'freezeIntervals',
  version: 1,
  schema: portionSchema,
  key: (portion) => portion.id,
  title: ({ bagId }) => `the frozen portion of ${coffeeName(bags.get(bagId)?.coffeeId ?? '')}`,
  needs: { bagId: 'bags', 'asked.splitFrom': 'freezeIntervals' },
  weights: ['weightGrams'],
  requests: {
    insert: (row) => {
      const { asked, id, bagId, frozenAt, thawedAt, note } = portionSchema.parse(row);
      return api.createFreezeInterval(
        createFreezeIntervalSchema.parse(
          asked?.splitFrom === undefined
            ? { id, bagId, frozenAt, note, ...asked }
            : { id, thawedAt, ...asked },
        ),
      );
    },
    update: (id, changes) => {
      const body = changedFields(updateFreezeIntervalSchema, changes);
      return body && api.updateFreezeInterval(id, body);
    },
    delete: (id) => api.deleteFreezeInterval(id),
  },
  together: FREEZE_INTERVAL_FIELD_GROUPS,
});
