import {
  CAFFEINE_PRESETS_MAX,
  type CaffeinePreset,
  DEFAULT_CAFFEINE_PRESETS,
  type UpdateUserSettings,
} from '@dial/shared';
import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  moveCaffeinePreset,
  removeCaffeinePreset,
  restoreDefaultPresets,
  saveCaffeinePreset,
  useCanChangePresets,
} from './caffeinePresets';

const row = vi.hoisted(() => ({ caffeinePresets: null as CaffeinePreset[] | null }));
const device = vi.hoisted(() => ({ isLoading: false, bar: undefined as object | undefined }));
vi.mock('./bars', () => ({ useBar: () => device }));
vi.mock('./userSettings', () => ({
  useUserSettings: () => ({ ...row, isLoading: device.isLoading }),
  getUserSettings: () => row,
  updateUserSettings: (changes: UpdateUserSettings) => Object.assign(row, changes),
}));

const preset = (id: string): CaffeinePreset => ({ id, label: id, caffeineMg: 50 });
const ids = () => row.caffeinePresets?.map(({ id }) => id);

beforeEach(() => {
  row.caffeinePresets = ['a', 'b', 'c'].map(preset);
});

it('changes the defaults into a list of the user’s own', () => {
  row.caffeinePresets = null;
  saveCaffeinePreset(preset('mine'));
  expect(ids()).toEqual([...DEFAULT_CAFFEINE_PRESETS.map(({ id }) => id), 'mine']);
});

it('changes a preset in its place, and adds no more than the list holds', () => {
  expect(saveCaffeinePreset({ ...preset('b'), caffeineMg: 60 })).toBe(true);
  expect(row.caffeinePresets?.[1]).toEqual({ id: 'b', label: 'b', caffeineMg: 60 });
  row.caffeinePresets = Array.from({ length: CAFFEINE_PRESETS_MAX }, (_, i) => preset(`${i}`));
  expect(saveCaffeinePreset(preset('more'))).toBe(false);
  expect(ids()).not.toContain('more');
});

it('moves a preset between two others, or to an end', () => {
  moveCaffeinePreset('c', 'a', 'b');
  expect(ids()).toEqual(['a', 'c', 'b']);
  moveCaffeinePreset('b', null, 'a');
  expect(ids()).toEqual(['b', 'a', 'c']);
  moveCaffeinePreset('b', 'c', null);
  expect(ids()).toEqual(['a', 'c', 'b']);
  // One that another device has removed since the list was drawn.
  moveCaffeinePreset('gone', 'a', 'b');
  expect(ids()).toEqual(['a', 'c', 'b']);
});

it('puts a removed preset back in its place, among what has changed since', () => {
  const undo = removeCaffeinePreset('b');
  expect(ids()).toEqual(['a', 'c']);
  saveCaffeinePreset(preset('d'));
  undo();
  expect(ids()).toEqual(['a', 'b', 'c', 'd']);
  undo();
  expect(ids()).toEqual(['a', 'b', 'c', 'd']);
});

it('has the defaults again when their removal is undone', () => {
  row.caffeinePresets = null;
  const undo = removeCaffeinePreset('matcha');
  expect(ids()).not.toContain('matcha');
  undo();
  expect(row.caffeinePresets).toBeNull();
});

it('restores the defaults, and undoes that without losing what was added since', () => {
  const undo = restoreDefaultPresets();
  expect(row.caffeinePresets).toBeNull();
  saveCaffeinePreset(preset('new'));
  undo();
  expect(ids()).toEqual(['a', 'b', 'c', 'new']);
});

it('says what an undo has no room for, and keeps the user’s own list', () => {
  const full = Array.from({ length: CAFFEINE_PRESETS_MAX }, (_, i) => preset(`${i}`));
  row.caffeinePresets = full;
  const undoRestore = restoreDefaultPresets();
  saveCaffeinePreset(preset('new'));
  expect(undoRestore()).toEqual([preset('new')]);
  expect(row.caffeinePresets).toEqual(full);

  const undoRemove = removeCaffeinePreset('0');
  saveCaffeinePreset(preset('new'));
  expect(undoRemove()).toEqual([preset('0')]);
  expect(ids()).not.toContain('0');
});

it('cannot be changed on a device that may never have had the account’s own', () => {
  const canChange = () => renderHook(useCanChangePresets).result.current;
  Object.assign(device, { isLoading: true, bar: undefined });
  expect(canChange()).toBe(false);
  // Offline, on a device that has synced before.
  device.bar = {};
  expect(canChange()).toBe(true);
  Object.assign(device, { isLoading: false, bar: undefined });
  expect(canChange()).toBe(true);
});
