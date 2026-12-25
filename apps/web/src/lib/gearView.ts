import { type Brewer, defaultBrewer, defaultGrinder, type Grinder } from '@dial/shared';

/** One row of the Gear tab. */
export type Listed<T> = {
  row: T;
  /** What a new brew starts with, where there is another it could be. */
  isDefault: boolean;
};

type Named = { id: string; name: string; archivedAt: string | null };

/** The default ones first, then by name, and the archived ones apart (docs/spec.md, "Gear"). */
function listed<T extends Named>(
  rows: readonly T[],
  defaultOf: (row: T) => T | null,
  rivalsOf: (row: T, inUse: readonly T[]) => readonly T[],
) {
  const byName = rows.toSorted((a, b) => a.name.localeCompare(b.name));
  const inUse = byName.filter(({ archivedAt }) => archivedAt === null);
  const first = (row: T) => defaultOf(row)?.id === row.id;
  return {
    inUse: [...inUse.filter(first), ...inUse.filter((row) => !first(row))].map(
      (row): Listed<T> => ({ row, isDefault: first(row) && rivalsOf(row, inUse).length > 1 }),
    ),
    archived: byName.filter(({ archivedAt }) => archivedAt !== null),
  };
}

export function listedGrinders(grinders: readonly Grinder[]) {
  const first = defaultGrinder(grinders);
  return listed(
    grinders,
    () => first,
    (_, inUse) => inUse,
  );
}

export const listedBrewers = (brewers: readonly Brewer[]) =>
  listed(
    brewers,
    ({ archetype }) => defaultBrewer(brewers, archetype),
    ({ archetype }, inUse) => inUse.filter((other) => other.archetype === archetype),
  );
