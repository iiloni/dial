import { API_PROTOCOL_HEADER, API_PROTOCOL_VERSION } from '@dial/shared';
import { afterEach, expect, it, vi } from 'vitest';
import { CompatibilityError, compatibleFetch } from './compatibility';

afterEach(() => vi.unstubAllGlobals());

const answer = (status: number, body: unknown) => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json(body, { status }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
};

it('says which protocol it speaks, beside the caller’s own headers', async () => {
  const fetch = answer(200, {});
  await compatibleFetch('http://server/api/admin/users', {
    headers: { Authorization: 'Bearer a' },
  });
  const headers = new Headers(fetch.mock.calls[0]![1]!.headers);
  expect(headers.get(API_PROTOCOL_HEADER)).toBe(String(API_PROTOCOL_VERSION));
  expect(headers.get('authorization')).toBe('Bearer a');
});

it('says to update when the server has moved past this app', async () => {
  answer(426, {
    code: 'INCOMPATIBLE_PROTOCOL',
    error: 'Incompatible',
    protocol: { min: API_PROTOCOL_VERSION + 1, max: API_PROTOCOL_VERSION + 2 },
  });
  const error = await compatibleFetch('http://server/api/bar').catch((thrown: unknown) => thrown);
  expect(error).toBeInstanceOf(CompatibilityError);
  expect(error).toMatchObject({ issue: 'client-too-old' });
});

it('hands over a refusal that is not the protocol gate’s', async () => {
  answer(426, { error: 'Use TLS' });
  expect((await compatibleFetch('http://server/api/bar')).status).toBe(426);
});
