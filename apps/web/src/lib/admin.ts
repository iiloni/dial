import {
  adminUserSchema,
  type CreateInvite,
  createInviteResponseSchema,
  invitesResponseSchema,
  type ListUsers,
  resetUserPasswordResponseSchema,
  type UserRole,
  userActionResponseSchema,
  usersResponseSchema,
} from '@dial/shared';
import { z } from 'zod';
import { endExpiredSession, getAuthToken } from './auth';
import { CompatibilityError, compatibleFetch } from './compatibility';
import { getServerUrl } from './serverUrl';

/**
 * The server's user directory and invites, for its admins (Throw's ADR 0018). These are
 * plain requests rather than queued writes: each needs the server's answer now.
 */
export class AdminRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }

  /** The server no longer takes this session for an admin's. */
  get accessDenied() {
    return this.status === 401 || this.status === 403;
  }
}

const errorSchema = z.object({ error: z.string() });

async function failure(response: Response) {
  let parsed: unknown = null;
  try {
    parsed = await response.json();
  } catch {
    // Not from the API: a proxy's error page.
  }
  const error = errorSchema.safeParse(parsed);
  return new AdminRequestError(
    response.status,
    error.success ? error.data.error : 'The server did not answer as expected.',
  );
}

function withTimeout(signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(20_000);
  if (!signal) return timeout;
  // Older browsers lack `AbortSignal.any`; the caller's signal alone still cancels.
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : signal;
}

async function send(
  path: string,
  { method = 'GET', body, signal }: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<unknown> {
  const token = getAuthToken() ?? '';
  let response: Response;
  try {
    response = await compatibleFetch(`${getServerUrl()}/api/admin${path}`, {
      method,
      cache: 'no-store',
      signal: withTimeout(signal),
      // Only the token says whose request this is; the cookie can be another account's.
      credentials: 'omit',
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error instanceof CompatibilityError) throw new AdminRequestError(426, error.message);
    throw new AdminRequestError(0, 'Could not reach the Dial server.');
  }
  // The session has ended, unless this device has replaced the token since, as a password
  // change in another tab does. Signing in again returns to this page.
  if (response.status === 401 && token === getAuthToken()) {
    endExpiredSession();
    // The page is about to load again: nobody is left to be answered.
    return new Promise(() => {});
  }
  if (!response.ok) throw await failure(response);
  return response.json();
}

/** Whether the session's user is an admin. The server decides again on every request. */
export const hasAdminRole = (user: { role?: string | null } | null | undefined) =>
  user?.role === 'admin';

const user = (id: string) => `/users/${encodeURIComponent(id)}`;

export const adminApi = {
  users: async (query: ListUsers, signal?: AbortSignal) => {
    const search = new URLSearchParams({
      search: query.search,
      offset: String(query.offset),
      limit: String(query.limit),
    });
    return usersResponseSchema.parse(await send(`/users?${search}`, { signal }));
  },
  setRole: async (id: string, role: UserRole) =>
    adminUserSchema.parse(await send(`${user(id)}/role`, { method: 'PATCH', body: { role } })),
  resetPassword: async (id: string) =>
    resetUserPasswordResponseSchema.parse(
      await send(`${user(id)}/reset-password`, { method: 'POST' }),
    ),
  deleteUser: async (id: string) =>
    userActionResponseSchema.parse(await send(user(id), { method: 'DELETE' })),
  invites: async (signal?: AbortSignal) =>
    invitesResponseSchema.parse(await send('/invites', { signal })),
  createInvite: async (body: CreateInvite) =>
    createInviteResponseSchema.parse(await send('/invites', { method: 'POST', body })),
  deleteInvite: async (id: string) =>
    userActionResponseSchema.parse(
      await send(`/invites/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    ),
};

/** A date as the admin pages list it: day, month and year, in the device's language. */
export const formatDay = (value: string) =>
  new Date(value).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

export const formatMoment = (value: string) =>
  new Date(value).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
