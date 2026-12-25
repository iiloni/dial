import { accountSessionsResponseSchema } from '@dial/shared';
import { serverRequest } from './serverRequest';
import { useSyncStatus } from './syncStatus';

/**
 * The signed-in user's own account on the server. Its name and password go through Better Auth's
 * client (`lib/auth.ts`).
 */
export const accountApi = {
  sessions: async (signal?: AbortSignal) =>
    accountSessionsResponseSchema.parse(await serverRequest('/account/sessions', { signal }))
      .sessions,
  endSession: (id: string) =>
    serverRequest(`/account/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  endOtherSessions: () => serverRequest('/account/sessions', { method: 'DELETE' }),
  /** Everything of it on the server. What this device keeps goes with `signOutCurrentAccount`. */
  delete: (password: string) => serverRequest('/account', { method: 'DELETE', body: { password } }),
};

/** What a form says when the server no longer knows the session it was sent with. */
export const SESSION_ENDED = 'Your session has ended. Sign in again to do this.';

/** Why nothing about the account can be changed now, or null when it can. */
export function useAccountLocked() {
  const { offline, signedOut, incompatibility } = useSyncStatus();
  if (signedOut) return 'Sign in again to change your account.';
  if (incompatibility)
    return incompatibility === 'client-too-old'
      ? 'Update the app to change your account.'
      : 'Your server needs an update before you can change your account.';
  return offline
    ? 'You are offline. Changing your account needs a connection to your server.'
    : null;
}
