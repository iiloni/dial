import { DEFAULT_USER_SETTINGS, type UserSettings, updateUserSettingsSchema } from '@dial/shared';
import { describe, expect, it } from 'vitest';
import { appliedChanges, changedFields, userSettingsCreateRequest } from './writeRequests';

const times = { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
const settings: UserSettings = { userId: 'user-1', ...DEFAULT_USER_SETTINGS, ...times };

describe('the changed fields', () => {
  it('are only those the server takes', () => {
    const changes = { sound: false, userId: 'user-2', updatedAt: times.updatedAt };
    expect(changedFields(updateUserSettingsSchema, changes)).toEqual({ sound: false });
  });

  it('are null when there are none, so that nothing is sent', () => {
    expect(changedFields(updateUserSettingsSchema, {})).toBeNull();
    const none = { updatedAt: times.updatedAt, sound: undefined, removedField: 1 };
    expect(changedFields(updateUserSettingsSchema, none)).toBeNull();
  });

  it('are refused when the server would refuse them', () => {
    expect(() => changedFields(updateUserSettingsSchema, { bedtime: 'late' })).toThrow();
  });
});

describe('what a change sets on the server’s row', () => {
  const together = [['unit', 'size']];
  const modified = { name: 'Beans', unit: 'g', size: 500 };
  const update = (changes: object) =>
    appliedChanges({ together }, { type: 'update', changes, modified } as never);

  it('is what it changed, with the fields that travel with that', () => {
    expect(update({ name: 'Beans' })).toEqual({ name: 'Beans' });
    expect(update({ size: 500 })).toEqual({ unit: 'g', size: 500 });
  });

  it('leaves out a field that a row of an older build has not', () => {
    const older = { type: 'update', changes: { size: 500 }, modified: { size: 500 } };
    expect(appliedChanges({ together }, older as never)).toEqual({ size: 500 });
  });

  it('is nothing for a delete, and for a create that finds a row unless it is an upsert', () => {
    const change = (type: string) => ({ type, changes: modified, modified }) as never;
    expect(appliedChanges({ together }, change('delete'))).toEqual({});
    expect(appliedChanges({ together }, change('insert'))).toEqual({});
    const insertSets = () => ({ name: 'Beans' });
    expect(appliedChanges({ insertSets }, change('insert'))).toEqual({ name: 'Beans' });
  });
});

describe('the first change of a user’s settings', () => {
  it('sends only the fields set otherwise than the defaults', () => {
    expect(userSettingsCreateRequest({ ...settings, sound: false })).toEqual({ sound: false });
    const changes = {
      bedtime: '21:30',
      caffeinePresets: [{ id: 'tea', label: 'Tea', caffeineMg: 40 }],
    };
    expect(userSettingsCreateRequest({ ...settings, ...changes })).toEqual(changes);
  });

  it('sends nothing for a row of defaults, so another device’s choices stand', () => {
    expect(userSettingsCreateRequest(settings)).toBeNull();
  });
});
