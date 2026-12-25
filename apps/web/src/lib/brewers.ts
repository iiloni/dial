import {
  type CreateBrewer,
  createBrewerSchema,
  type UpdateBrewer,
  updateBrewerSchema,
} from '@dial/shared';
import { useLiveQuery } from '@tanstack/react-db';
import { uuidv7 } from 'uuidv7';
import { refuseWhileBrewed, removeBrewsOf } from './brewRefs';
import { write } from './collections';
import { sinceFlag } from './flags';
import { type New, newRow } from './newRow';
import { brewers } from './synced/brewers';

/** Every brewer, archived ones too, by name. `defaultBrewer` picks the one to start with. */
export function useBrewers() {
  const { data, isLoading } = useLiveQuery((q) =>
    q.from({ brewer: brewers }).orderBy(({ brewer }) => brewer.name),
  );
  return { brewers: data, isLoading };
}

/** The server takes the mark from the others of the archetype. */
function clearOtherDefaults({ id, archetype }: Pick<CreateBrewer, 'id' | 'archetype'>) {
  for (const other of [...brewers.values()])
    if (other.isDefaultForArchetype && other.archetype === archetype && other.id !== id)
      brewers.update(other.id, (draft) => {
        draft.isDefaultForArchetype = false;
      });
}

/** Returns the id of the new brewer. */
export function addBrewer(values: New<typeof createBrewerSchema>) {
  const brewer: CreateBrewer = createBrewerSchema.parse({ ...values, id: uuidv7() });
  write((predict) => {
    brewers.insert({ ...brewer, archivedAt: null, ...newRow() });
    if (brewer.isDefaultForArchetype) predict(() => clearOtherDefaults(brewer));
  });
  return brewer.id;
}

export function updateBrewer(id: string, values: UpdateBrewer) {
  const { archived, ...changes } = updateBrewerSchema.parse(values);
  return write((predict) => {
    const brewer = brewers.get(id);
    brewers.update(id, (draft) => {
      Object.assign(draft, changes);
      if (archived !== undefined) draft.archivedAt = sinceFlag(archived, draft.archivedAt);
    });
    if (brewer && changes.isDefaultForArchetype && !brewer.isDefaultForArchetype)
      predict(() => clearOtherDefaults(brewer));
  });
}

/** Its deleted brews go with it. Offer it only when `hasBrews` finds no others. */
export function deleteBrewer(id: string) {
  refuseWhileBrewed('brewerId', id);
  return write((predict) => {
    brewers.delete(id);
    predict(() => removeBrewsOf('brewerId', id));
  });
}
