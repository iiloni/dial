import { expect, test } from './fixtures';
import {
  changeSettings,
  disconnect,
  expectAgreement,
  expectBarOf,
  expectServer,
  expectShown,
  expectStored,
  signUpAtBar,
  syncStatus,
} from './helpers';

// It gives the page a changed source file, which a build has joined with others.
test('a collection whose columns changed syncs again, and keeps its queued writes', {
  tag: '@development',
}, async ({ page, context }) => {
  const account = await signUpAtBar(page, 'Europe/Lisbon');
  await changeSettings(page, { caffeineDailyLimitMg: 300 });
  await expectAgreement(page, account);
  await expectStored(page, 'bars', [{ timeZone: 'Europe/Lisbon' }]);
  await expectStored(page, 'userSettings', [{ caffeineDailyLimitMg: 300 }]);
  const reconnect = await disconnect(context);
  await changeSettings(page, { bedtime: '21:00' });
  await expect(syncStatus(page)).toHaveText('Offline · 1 unsaved');

  // The next version of the app, as a device that updates while offline starts it.
  let bumped = false;
  await page.route('**/src/lib/synced/userSettings.ts*', async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    const next = source.replace(/version: 1\b/, 'version: 2');
    bumped = next !== source;
    await route.fulfill({ response, body: next });
  });
  await page.reload();
  // Rows of the old columns are gone from the device; the other collection's are not. The queued
  // write brings the row it changed.
  await expectBarOf(page, account);
  expect(bumped).toBe(true);
  await expectStored(page, 'userSettings', []);
  await expectStored(page, 'bars', [{ timeZone: 'Europe/Lisbon' }]);
  await expect(syncStatus(page)).toHaveText('Offline · 1 unsaved');
  const both = { caffeineDailyLimitMg: 300, bedtime: '21:00' };
  await expectShown(page, 'userSettings', both);

  await reconnect();
  await expectServer(page, account, 'userSettings', both);
  await expect(syncStatus(page)).toHaveCount(0);
  await expectShown(page, 'userSettings', both);
  await expectAgreement(page, account);
  await expectStored(page, 'userSettings', [both]);
});
