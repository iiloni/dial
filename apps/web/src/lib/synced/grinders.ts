import {
  createGrinderSchema,
  GRINDER_SCALE_FIELDS,
  grinderSchema,
  updateGrinderSchema,
} from '@dial/shared';
import { api } from '../api';
import { asFlag } from '../flags';
import { syncedCollection } from '../syncedCollection';
import { changedFields } from '../writeRequests';

/** The grinders of the bar. Change them only through `lib/grinders`, as the Burr & Zero Log. */
export const grinders = syncedCollection({
  id: 'grinders',
  version: 1,
  schema: grinderSchema,
  key: (row) => row.id,
  title: ({ name }) => `the grinder ${name}`,
  requests: {
    insert: (row) => {
      const body = changedFields(createGrinderSchema, row);
      return body && api.createGrinder(body);
    },
    update: (id, changes) => {
      const body = changedFields(updateGrinderSchema, asFlag(changes, 'archivedAt', 'archived'));
      return body && api.updateGrinder(id, body);
    },
    delete: (id) => api.deleteGrinder(id),
  },
  together: [GRINDER_SCALE_FIELDS],
});
