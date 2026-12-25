import type { VersionInfo } from '@dial/shared';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  native: true,
  install: vi.fn(async (_: object) => {}),
  fetchServerVersion: vi.fn(),
}));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => mocks.native },
  registerPlugin: () => ({ install: mocks.install }),
}));
vi.mock('./serverVersion', () => ({ fetchServerVersion: mocks.fetchServerVersion }));

const newer: VersionInfo = { version: '1.2.0-preview', channel: 'preview' };

/** The module of an app built as preview 1.1.0. */
async function load() {
  vi.stubEnv('DIAL_VERSION', '1.1.0-preview');
  vi.stubEnv('DIAL_CHANNEL', 'preview');
  vi.resetModules();
  const { renderHook } = await import('@testing-library/react');
  const update = await import('./androidUpdate');
  return { ...update, state: () => renderHook(update.useAndroidUpdate).result.current };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.native = true;
  mocks.fetchServerVersion.mockResolvedValue(newer);
});

it('can install only a newer release of its own channel, and only in the Android app', async () => {
  const { canInstallRelease } = await load();
  expect(canInstallRelease(newer)).toBe(true);
  expect(canInstallRelease(null)).toBe(false);
  // A server without releases, such as one built from a checkout.
  expect(canInstallRelease({ version: null, channel: 'dev' })).toBe(false);
  expect(canInstallRelease({ version: '1.1.0-preview', channel: 'preview' })).toBe(false);
  expect(canInstallRelease({ version: '1.2.0', channel: 'stable' })).toBe(false);
  mocks.native = false;
  expect(canInstallRelease(newer)).toBe(false);
});

it('installs what the server runs now, once', async () => {
  const { installServerRelease, state } = await load();
  const first = installServerRelease();
  await installServerRelease();
  expect(state().installing).toBe(true);
  await first;
  expect(mocks.install).toHaveBeenCalledOnce();
  expect(mocks.install).toHaveBeenCalledWith(newer);
  expect(state()).toEqual({ installing: false, error: null });
});

it('installs nothing when the server cannot say, or went back to this app’s release', async () => {
  const { installServerRelease, state } = await load();
  mocks.fetchServerVersion.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await installServerRelease();
  expect(state().error).toMatch(/could not say which version/);
  mocks.fetchServerVersion.mockResolvedValueOnce({ version: '1.1.0-preview', channel: 'preview' });
  await installServerRelease();
  expect(state().error).toMatch(/no longer has a newer version/);
  expect(mocks.install).not.toHaveBeenCalled();
});
