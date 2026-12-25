import {
  type CreateCoffee,
  createCoffeeSchema,
  type UpdateCoffee,
  updateCoffeeSchema,
} from '@dial/shared';
import { useLiveQuery } from '@tanstack/react-db';
import { uuidv7 } from 'uuidv7';
import { write } from './collections';
import { sinceFlag } from './flags';
import { type New, newRow } from './newRow';
import { coffees } from './synced/coffees';

/** Every coffee, archived ones too, by name. */
export function useCoffees() {
  const { data, isLoading } = useLiveQuery((q) =>
    q.from({ coffee: coffees }).orderBy(({ coffee }) => coffee.name),
  );
  return { coffees: data, isLoading };
}

/** Returns the id of the new coffee. */
export function addCoffee(values: New<typeof createCoffeeSchema>) {
  const coffee: CreateCoffee = createCoffeeSchema.parse({ ...values, id: uuidv7() });
  write(() => coffees.insert({ ...coffee, archivedAt: null, ...newRow() }));
  return coffee.id;
}

export function updateCoffee(id: string, values: UpdateCoffee) {
  const { archived, ...changes } = updateCoffeeSchema.parse(values);
  return write(() =>
    coffees.update(id, (draft) => {
      Object.assign(draft, changes);
      if (archived !== undefined) draft.archivedAt = sinceFlag(archived, draft.archivedAt);
    }),
  );
}

/** Offer it only without bags: the server refuses the rest, and the coffee comes back. */
export function deleteCoffee(id: string) {
  return write(() => coffees.delete(id));
}
