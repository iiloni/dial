import { API_PROTOCOL_HEADER, API_PROTOCOL_VERSION } from '@dial/shared';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({
  getAuthToken: vi.fn<() => string | null>(() => 'token'),
  endExpiredSession: vi.fn(),
}));
vi.mock('./auth', () => auth);
vi.mock('./serverUrl', () => ({ getServerUrl: () => 'http://server' }));

import { adminApi, hasAdminRole } from './admin';
import { checkCompatibility } from './compatibility';
import { ServerRequestError } from './serverRequest';

const answer = (status: number, body: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json(body, {
        status,
        headers: { [API_PROTOCOL_HEADER]: String(API_PROTOCOL_VERSION) },
      }),
    ),
  );
const failureOf = (request: Promise<unknown>) => request.catch((error: unknown) => error);

beforeEach(async () => {
  vi.clearAllMocks();
  auth.getAuthToken.mockReturnValue('token');
  // Asked for once a minute, so not among the requests of a test.
  answer(200, { min: API_PROTOCOL_VERSION, max: API_PROTOCOL_VERSION });
  await checkCompatibility(true);
});
afterEach(() => vi.unstubAllGlobals());

it('sends the page’s own token and never the browser’s cookie', async () => {
  answer(200, { users: [], total: 0 });
  await adminApi.users({ search: 'a b', offset: 25, limit: 25 });
  const [url, init] = vi.mocked(fetch).mock.calls[0]!;
  expect(url).toBe('http://server/api/admin/users?search=a+b&offset=25&limit=25');
  expect(init!.credentials).toBe('omit');
  expect(new Headers(init!.headers).get('authorization')).toBe('Bearer token');
});

it('tells an admin who is one no longer apart from other failures', async () => {
  answer(403, { error: 'Admin access required' });
  expect(await failureOf(adminApi.invites())).toMatchObject({ status: 403, accessDenied: true });
  answer(409, { error: 'You cannot change your own role' });
  expect(await failureOf(adminApi.setRole('a', 'user'))).toMatchObject({
    message: 'You cannot change your own role',
    accessDenied: false,
  });
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
  const failure = await failureOf(adminApi.invites());
  expect(failure).toBeInstanceOf(ServerRequestError);
  expect(failure).toMatchObject({ status: 0, accessDenied: false });
});

it('goes to sign in when the session has ended, without answering', async () => {
  answer(401, { error: 'Unauthorized' });
  const settled = vi.fn();
  void adminApi.invites().then(settled, settled);
  await vi.waitFor(() => expect(auth.endExpiredSession).toHaveBeenCalledOnce());
  await new Promise((resolve) => setTimeout(resolve));
  expect(settled).not.toHaveBeenCalled();
});

it('keeps a session that another tab renewed while the request was out', async () => {
  answer(401, { error: 'Unauthorized' });
  auth.getAuthToken.mockReturnValueOnce('old');
  expect(await failureOf(adminApi.invites())).toMatchObject({ status: 401 });
  expect(auth.endExpiredSession).not.toHaveBeenCalled();
});

it('leaves the page to the sign-out of another tab', async () => {
  auth.getAuthToken.mockReturnValue(null);
  answer(401, { error: 'Unauthorized' });
  expect(await failureOf(adminApi.invites())).toMatchObject({ status: 401, accessDenied: true });
  expect(auth.endExpiredSession).not.toHaveBeenCalled();
});

it('knows an admin', () => {
  expect(hasAdminRole({ role: 'admin' })).toBe(true);
  for (const user of [{ role: 'user' }, {}, null, undefined])
    expect(hasAdminRole(user)).toBe(false);
});
