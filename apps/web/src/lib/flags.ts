/**
 * A time that only the server sets, such as `archivedAt`, as its request has it: whether it is set.
 * The device keeps one of its own meanwhile.
 */
export function asFlag(changes: object, time: string, flag: string): object {
  const value: unknown = Reflect.get(changes, time);
  return value === undefined ? changes : { ...changes, [flag]: value !== null };
}

/** The other way: such a time once the flag is given. Set again, it keeps its first time. */
export function sinceFlag(flag: boolean, current: string | null) {
  return flag ? (current ?? new Date().toISOString()) : null;
}
