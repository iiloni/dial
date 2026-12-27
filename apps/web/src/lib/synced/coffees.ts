import {
  COFFEE_FIELD_GROUPS,
  coffeeSchema,
  createCoffeeSchema,
  updateCoffeeSchema,
} from '@dial/shared';
import { api } from '../api';
import { asFlag } from '../flags';
import { syncedCollection } from '../syncedCollection';
import { changedFields } from '../writeRequests';

/** The coffees of the bar. Change them only through `lib/coffees`. */
export const coffees = syncedCollection({
  id: 'coffees',
  version: 1,
  schema: coffeeSchema,
  key: (row) => row.id,
  title: ({ name }) => `the coffee ${name}`,
  requests: {
    insert: (row) => {
      const body = changedFields(createCoffeeSchema, row);
      return body && api.createCoffee(body);
    },
    update: (id, changes) => {
      const body = changedFields(updateCoffeeSchema, asFlag(changes, 'archivedAt', 'archived'));
      return body && api.updateCoffee(id, body);
    },
    delete: (id) => api.deleteCoffee(id),
  },
  together: COFFEE_FIELD_GROUPS,
});

/** For a sentence about what belongs to it, also when it is not on this device. */
export const coffeeName = (id: string) => coffees.get(id)?.name ?? 'a coffee';
