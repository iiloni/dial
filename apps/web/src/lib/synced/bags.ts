import { BAG_FIELD_GROUPS, bagSchema, createBagSchema, updateBagSchema } from '@dial/shared';
import { api } from '../api';
import { asFlag } from '../flags';
import { syncedCollection } from '../syncedCollection';
import { changedFields } from '../writeRequests';
import { coffeeName } from './coffees';

/** The bags of every coffee. Change them only through `lib/bags`, which keeps their `status` right. */
export const bags = syncedCollection({
  id: 'bags',
  version: 1,
  schema: bagSchema,
  key: (row) => row.id,
  title: ({ coffeeId }) => `the bag of ${coffeeName(coffeeId)}`,
  needs: { coffeeId: 'coffees' },
  holds: { coffeeId: 'coffees' },
  weights: ['remainingWeightGrams'],
  requests: {
    insert: (row) => {
      const body = changedFields(createBagSchema, row);
      return body && api.createBag(body);
    },
    update: (id, changes) => {
      const body = changedFields(updateBagSchema, asFlag(changes, 'finishedAt', 'finished'));
      return body && api.updateBag(id, body);
    },
    delete: (id) => api.deleteBag(id),
  },
  together: BAG_FIELD_GROUPS,
});
