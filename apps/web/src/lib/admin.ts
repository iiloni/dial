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
import { endExpiredSession, getAuthToken } from './auth';
import { ServerRequestError, serverRequest } from './serverRequest';

/**
 * The server's user directory and invites, for its admins (Throw's ADR 0018). These are
 * plain requests rather than queued writes: each needs the server's answer now.
 */
export async function adminRequest(
  path: string,
  options?: Parameters<typeof serverRequest>[1],
): Promise<unknown> {
  const token = getAuthToken();
  try {
    return await serverRequest(`/admin${path}`, options);
  } catch (error) {
    // The session has ended, unless this device has replaced the token since, as a password
    // change in another tab does. Signing in again returns to this page. Without one, another tab
    // has signed the account out, and `followAccountChanges` says where this one goes.
    const isExpired = error instanceof ServerRequestError && error.status === 401;
    if (isExpired && token !== null && token === getAuthToken()) {
      endExpiredSession();
      // The page is about to load again: nobody is left to be answered.
      return new Promise(() => {});
    }
    throw error;
  }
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
    return usersResponseSchema.parse(await adminRequest(`/users?${search}`, { signal }));
  },
  setRole: async (id: string, role: UserRole) =>
    adminUserSchema.parse(
      await adminRequest(`${user(id)}/role`, { method: 'PATCH', body: { role } }),
    ),
  resetPassword: async (id: string) =>
    resetUserPasswordResponseSchema.parse(
      await adminRequest(`${user(id)}/reset-password`, { method: 'POST' }),
    ),
  deleteUser: async (id: string) =>
    userActionResponseSchema.parse(await adminRequest(user(id), { method: 'DELETE' })),
  invites: async (signal?: AbortSignal) =>
    invitesResponseSchema.parse(await adminRequest('/invites', { signal })),
  createInvite: async (body: CreateInvite) =>
    createInviteResponseSchema.parse(await adminRequest('/invites', { method: 'POST', body })),
  deleteInvite: async (id: string) =>
    userActionResponseSchema.parse(
      await adminRequest(`/invites/${encodeURIComponent(id)}`, { method: 'DELETE' }),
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
