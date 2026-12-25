import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ platform: 'android' }));
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => mocks.platform } }));

async function load(platform: string) {
  mocks.platform = platform;
  vi.resetModules();
  return import('./localRows');
}

/** What persistence does: begin, write the device's rows, commit, then follow the server. */
function collection(id: string, committed: true | Promise<void> = true) {
  return {
    id,
    sync: {
      rowUpdateMode: 'full',
      sync: (params: { collection: { id: string }; commit: () => true | Promise<void> }) =>
        params.commit(),
    },
    start(options: { sync: { sync: (params: never) => unknown } }) {
      options.sync.sync({ collection: { id }, commit: () => committed } as never);
    },
  };
}

beforeEach(() => vi.clearAllMocks());

it('is ready once each collection has published its rows, even when it has none', async () => {
  const { trackLocalRows, useLocalRowsReady } = await load('android');
  let finish = () => {};
  const bags = collection('bags');
  const brews = collection(
    'brews',
    new Promise<void>((resolve) => {
      finish = resolve;
    }),
  );
  const trackedBags = trackLocalRows(bags);
  const trackedBrews = trackLocalRows(brews);
  expect(trackedBags.sync.rowUpdateMode).toBe('full');
  const { result } = renderHook(() => useLocalRowsReady());
  expect(result.current).toBe(false);
  act(() => bags.start(trackedBags));
  expect(result.current).toBe(false);
  act(() => brews.start(trackedBrews));
  expect(result.current).toBe(false);
  await act(async () => finish());
  expect(result.current).toBe(true);
});

it('waits for nothing in a browser, or without a database', async () => {
  const web = await load('web');
  const bags = collection('bags');
  expect(web.trackLocalRows(bags)).toBe(bags);
  expect(renderHook(() => web.useLocalRowsReady()).result.current).toBe(true);
  const android = await load('android');
  expect(renderHook(() => android.useLocalRowsReady()).result.current).toBe(true);
});
