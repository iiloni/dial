import { brewerSchema, createBrewerSchema, updateBrewerSchema } from '@dial/shared';
import { api } from '../api';
import { asFlag } from '../flags';
import { syncedCollection } from '../syncedCollection';
import { changedFields } from '../writeRequests';

/** The brewers of the bar. Change them only through `lib/brewers`. */
export const brewers = syncedCollection({
  id: 'brewers',
  version: 1,
  schema: brewerSchema,
  key: (row) => row.id,
  title: ({ name }) => `the brewer ${name}`,
  requests: {
    insert: (row) => {
      const body = changedFields(createBrewerSchema, row);
      return body && api.createBrewer(body);
    },
    update: (id, changes) => {
      const body = changedFields(updateBrewerSchema, asFlag(changes, 'archivedAt', 'archived'));
      return body && api.updateBrewer(id, body);
    },
    delete: (id) => api.deleteBrewer(id),
  },
});
