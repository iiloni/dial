/**
 * The values a form changed of a row, for an update: only those, since the last write wins per
 * field. Fields of one group are one field, so a change to any brings the rest. Compare with the row
 * as it was when the form opened, or another device's change since would be undone. Null when
 * nothing changed, which is not worth a request.
 */
export function changedValues<T extends object>(
  values: T,
  row: { [K in keyof T]?: unknown },
  groups: readonly (readonly (keyof T)[])[] = [],
): Partial<T> | null {
  const fields = Object.keys(values) as (keyof T)[];
  const changed = new Set(
    fields.filter((field) => JSON.stringify(values[field]) !== JSON.stringify(row[field])),
  );
  for (const group of groups)
    if (group.some((field) => changed.has(field))) for (const field of group) changed.add(field);
  if (changed.size === 0) return null;
  return Object.fromEntries(
    fields.filter((field) => changed.has(field)).map((field) => [field, values[field]]),
  ) as Partial<T>;
}
