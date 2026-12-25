/** Wrong passwords an account may give before it has to wait. */
const LIMIT = 5;
const WAIT_MS = 60_000;

const failures = new Map<string, { count: number; until: number }>();

/**
 * Counts a guess at a signed-in account's password. False when there were too many lately. Better
 * Auth limits only its own routes, and by address: here a session that somebody else got hold of
 * must not try passwords either. Counted before the check, so that guesses sent at once all count.
 */
export function mayTryPassword(userId: string, now = Date.now()) {
  for (const [id, { until }] of failures) if (until <= now) failures.delete(id);
  const count = (failures.get(userId)?.count ?? 0) + 1;
  if (count > LIMIT) return false;
  failures.set(userId, { count, until: now + WAIT_MS });
  return true;
}

/** The password was right. */
export const forgetAttempts = (userId: string) => void failures.delete(userId);
