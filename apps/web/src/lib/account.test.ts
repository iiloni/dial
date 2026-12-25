import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { useAccountLocked } from './account';
import { updateSyncStatus } from './syncStatus';

const NORMAL = { offline: false, signedOut: false, incompatibility: null };
afterEach(() => updateSyncStatus(NORMAL));

it('says why the account cannot be changed, the reason to act on first', () => {
  const { result } = renderHook(useAccountLocked);
  expect(result.current).toBeNull();
  act(() => updateSyncStatus({ offline: true }));
  expect(result.current).toMatch(/^You are offline/);
  act(() => updateSyncStatus({ incompatibility: 'server-too-old' }));
  expect(result.current).toMatch(/^Your server needs an update/);
  act(() => updateSyncStatus({ incompatibility: 'client-too-old' }));
  expect(result.current).toMatch(/^Update the app/);
  act(() => updateSyncStatus({ signedOut: true }));
  expect(result.current).toMatch(/^Sign in again/);
});
