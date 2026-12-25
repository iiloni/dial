import {
  burrZeroEventSchema,
  createBurrZeroEventSchema,
  updateBurrZeroEventSchema,
} from '@dial/shared';
import { api } from '../api';

import { syncedCollection } from '../syncedCollection';
import { changedFields } from '../writeRequests';

/** The Burr & Zero Log of every grinder. Change it only through `lib/grinders`. */
export const burrZeroEvents = syncedCollection({
  id: 'burrZeroEvents',
  version: 1,
  schema: burrZeroEventSchema,
  key: (row) => row.id,
  requests: {
    insert: (row) => {
      const body = changedFields(createBurrZeroEventSchema, row);
      return body && api.createBurrZeroEvent(body);
    },
    update: (id, changes) => {
      const body = changedFields(updateBurrZeroEventSchema, changes);
      return body && api.updateBurrZeroEvent(id, body);
    },
    delete: (id) => api.deleteBurrZeroEvent(id),
  },
});
