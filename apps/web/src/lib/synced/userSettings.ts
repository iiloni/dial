import { DEFAULT_USER_SETTINGS, updateUserSettingsSchema, userSettingsSchema } from '@dial/shared';
import { api } from '../api';
import { syncedCollection } from '../syncedCollection';
import { changedFields, userSettingsCreateRequest } from '../writeRequests';

/**
 * The signed-in user's own settings: one row, or none until the user first changes one, which
 * reads as the defaults (`DEFAULT_USER_SETTINGS`). Change it only through `lib/userSettings`.
 */
export const userSettings = syncedCollection({
  id: 'userSettings',
  version: 1,
  schema: userSettingsSchema,
  key: (settings) => settings.userId,
  title: () => 'your settings',
  requests: {
    // The server makes the row on the first write, so a device's first change is a create.
    insert: (row) => {
      const body = userSettingsCreateRequest(row);
      return body && api.updateUserSettings(body);
    },
    update: (_userId, changes) => {
      const body = changedFields(updateUserSettingsSchema, changes);
      return body && api.updateUserSettings(body);
    },
  },
  // Another device may have made the row, which then takes the fields this one set.
  insertSets: (row) => userSettingsCreateRequest(row) ?? {},
  blank: (row) => ({ ...row, ...DEFAULT_USER_SETTINGS }),
});
