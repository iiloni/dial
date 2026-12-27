import {
  caffeineEntrySchema,
  createCaffeineEntrySchema,
  updateCaffeineEntrySchema,
} from '@dial/shared';
import { api } from '../api';
import { asFlag } from '../flags';
import { syncedCollection } from '../syncedCollection';
import { changedFields } from '../writeRequests';

/**
 * What the signed-in user drank, deleted entries too. Change them only through `lib/caffeine`. A
 * brew's entry comes and changes with its brew, and is only predicted for that.
 */
export const caffeineEntries = syncedCollection({
  id: 'caffeineEntries',
  version: 1,
  schema: caffeineEntrySchema,
  key: (entry) => entry.id,
  title: ({ source, label }) =>
    source === 'brew' ? `the caffeine of ${label}` : `the drink ${label}`,
  needs: { brewLogId: 'brewLogs' },
  requests: {
    insert: (row) => {
      const body = changedFields(createCaffeineEntrySchema, row);
      return body && api.createCaffeineEntry(body);
    },
    update: (id, changes) => {
      const body = changedFields(
        updateCaffeineEntrySchema,
        asFlag(changes, 'deletedAt', 'deleted'),
      );
      return body && api.updateCaffeineEntry(id, body);
    },
  },
});
