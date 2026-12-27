import { barSchema, updateBarSchema } from '@dial/shared';
import { api } from '../api';
import { syncedCollection } from '../syncedCollection';
import { changedFields } from '../writeRequests';

/** The signed-in user's bar: one row, which the server makes. */
export const bars = syncedCollection({
  id: 'bars',
  version: 1,
  schema: barSchema,
  key: (bar) => bar.id,
  title: () => 'your bar’s time zone',
  requests: {
    update: (_id, changes) => {
      const body = changedFields(updateBarSchema, changes);
      return body && api.updateBar(body);
    },
  },
});
