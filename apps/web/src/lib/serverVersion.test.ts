import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ observeSignedOut: vi.fn() }));
vi.mock('./auth', () => ({ getAuthToken: () => 'token' }));
vi.mock('./serverUrl', () => ({ getServerUrl: () => 'http://server' }));
vi.mock('./compatibility', () => ({
  checkCompatibility: vi.fn(async () => {}),
  compatibleFetch: vi.fn(),
  observeSignedOut: mocks.observeSignedOut,
  CompatibilityError: class extends Error {},
}));
vi.mock('./webUpdates', () => ({ checkForWebUpdates: vi.fn(async () => {}) }));

import { useServerVersion } from './serverVersion';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('tells a server that refuses from one that is not there', async () => {
  const fetch = vi.fn(async () => Response.json({ error: 'Unauthorized' }, { status: 401 }));
  vi.stubGlobal('fetch', fetch);
  const { result } = renderHook(useServerVersion);
  await waitFor(() => expect(result.current.failed).toBe('signed-out'));
  fetch.mockResolvedValueOnce(Response.json({}, { status: 500 }));
  await act(result.current.check);
  expect(result.current.failed).toBe('refused');
  fetch.mockRejectedValueOnce(new TypeError('offline'));
  await act(result.current.check);
  expect(result.current.failed).toBe('unreachable');
  mocks.observeSignedOut.mockRejectedValueOnce(new TypeError('A proxy’s'));
  await act(result.current.check);
  expect(result.current.failed).toBe('unreachable');
  fetch.mockResolvedValueOnce(Response.json({ version: '1.2.0', channel: 'stable' }));
  await act(result.current.check);
  expect(result.current).toMatchObject({ failed: null, server: { version: '1.2.0' } });
});

it('gives up on a server that never answers, also when the page is just opened', async () => {
  const timeout = new AbortController();
  vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeout.signal);
  vi.stubGlobal(
    'fetch',
    vi.fn(
      (_url: string, { signal }: RequestInit) =>
        new Promise((_, reject) =>
          signal?.addEventListener('abort', () => reject(signal.reason), { once: true }),
        ),
    ),
  );
  const { result } = renderHook(useServerVersion);
  expect(result.current.checking).toBe(true);
  timeout.abort(new DOMException('Too slow', 'TimeoutError'));
  await waitFor(() =>
    expect(result.current).toMatchObject({ checking: false, failed: 'unreachable' }),
  );
});
