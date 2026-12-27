import { API_PROTOCOL_HEADER } from '@dial/shared';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('./serverUrl', () => ({ getServerUrl: () => 'https://dial.example' }));
const auth = vi.hoisted(() => ({ token: 'token' as string | null }));
vi.mock('./auth', () => ({ getAuthToken: () => auth.token }));
const compatibleFetch = vi.hoisted(() => vi.fn());
vi.mock('./compatibility', () => ({ compatibleFetch }));

import { ApiError, api } from './api';

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
const failure = (sent: Promise<unknown>) =>
  sent.then(
    () => {
      throw new Error('Expected the write to fail');
    },
    (error: unknown) => error,
  );

beforeEach(() => {
  auth.token = 'token';
  compatibleFetch.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('sends a write as this page’s account alone and returns its transaction', async () => {
  compatibleFetch.mockResolvedValueOnce(json({ txid: 7 }));
  expect(await api.updateBar({ timeZone: 'Europe/Paris' })).toEqual({ txid: 7 });
  expect(compatibleFetch).toHaveBeenCalledExactlyOnceWith(
    'https://dial.example/api/bar',
    expect.objectContaining({
      method: 'PATCH',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer token' },
      body: '{"timeZone":"Europe/Paris"}',
      signal: expect.any(AbortSignal),
    }),
  );
});

it.each([
  ['Dial itself', { error: 'Account data not found' }, 404, true],
  ['its validation', { error: { issues: [] } }, 400, true],
  ['a proxy without the route', 'Not Found', 404, false],
  ['a sign-in page in front of it', '<html>Sign in</html>', 403, false],
  ['something that answers JSON', { message: 'Forbidden' }, 403, false],
  ['a gateway that answers as Dial would', { error: 'Forbidden' }, 403, false, false],
  ['something that answers a JSON list', [], 403, false],
])('tells a refusal by %s apart', async (_, body, status, refused, marked = true) => {
  const response = typeof body === 'string' ? new Response(body, { status }) : json(body, status);
  if (marked) response.headers.set(API_PROTOCOL_HEADER, '1');
  compatibleFetch.mockResolvedValueOnce(response);
  const error = await failure(api.updateUserSettings({ sound: false }));
  expect(error).toBeInstanceOf(ApiError);
  // `isServers` also where the server says nothing of the write, such as for a route it lacks.
  expect(error).toMatchObject({ status, refused, isServers: marked });
});

it.each([
  ['an HTML page', () => new Response('<html>Sign in</html>')],
  ['another shape', () => json({ ok: true })],
  ['nothing', () => new Response(null)],
])('takes a 200 that is no word on the write for a failure to retry: %s', async (_, answer) => {
  compatibleFetch.mockResolvedValueOnce(answer());
  const error = await failure(api.updateUserSettings({ sound: false }));
  expect(error).not.toBeInstanceOf(ApiError);
  expect(error).toMatchObject({ name: 'Error', isServers: false });
  const own = answer();
  own.headers.set(API_PROTOCOL_HEADER, '1');
  compatibleFetch.mockResolvedValueOnce(own);
  expect(await failure(api.updateUserSettings({ sound: false }))).toMatchObject({
    isServers: true,
  });
});

it('gives up on a connection that hangs, so the writes behind it are not held up', async () => {
  const timeout = vi.spyOn(AbortSignal, 'timeout');
  compatibleFetch.mockResolvedValueOnce(json({ txid: 7 }));
  await api.updateUserSettings({ sound: false });
  expect(timeout).toHaveBeenCalledWith(30_000);
});
