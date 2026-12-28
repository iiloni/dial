import { API_PROTOCOL_VERSION } from '../packages/shared/src/protocol.ts';
import { webBuildSchema } from '../packages/shared/src/releases.ts';
import { isProductionBuild } from './builds';
import { DUO } from './devices';
import { expect, type Page, test } from './fixtures';
import {
  expectBarOf,
  keepWorkingOffline,
  moveBar,
  signUp,
  signUpAtBar,
  syncStatus,
  zoneShown,
} from './helpers';
import { resizeTo } from './sizes';

const development = '00000000-0000-4000-8000-000000000001';
const newer = '00000000-0000-4000-8000-000000000002';

/** Looks for a newer web build as the app does when it opens and when it is returned to. */
const check = (page: Page) =>
  page.evaluate(async () => {
    const { checkForWebUpdates } = await import(/* @vite-ignore */ '/src/lib/webUpdates.ts');
    await checkForWebUpdates();
  });

test('a web update is offered for a build that differs, and waits after Later', async ({
  page,
}) => {
  const { id: current } = isProductionBuild
    ? webBuildSchema.parse(await (await page.request.get('/build.json')).json())
    : { id: development };
  let deployed: unknown = { id: current };
  // A build has them on by itself.
  let enabled = isProductionBuild;
  // The development server disables update checks. Enable the unchanged production logic
  // against controlled metadata; `production-offline.mjs` covers the service worker.
  await page.route('**/src/lib/webUpdates.ts*', async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    const body = source
      .replace(/"DIAL_WEB_BUILD": "false"/, '"DIAL_WEB_BUILD": "true"')
      .replace(/"DIAL_BUILD_ID": "[^"]+"/, `"DIAL_BUILD_ID": "${current}"`);
    enabled = body !== source;
    await route.fulfill({ response, body });
  });
  await page.route('**/build.json?*', (route) => route.fulfill({ json: deployed }));
  await page.route('**/sw.js', (route) =>
    route.fulfill({ contentType: 'application/javascript', body: '' }),
  );
  await signUp(page);
  expect(enabled).toBe(true);
  const prompt = page.getByRole('dialog', { name: 'App update available' });
  await check(page);
  await expect(prompt).toHaveCount(0);
  deployed = { invalid: true };
  await check(page);
  await expect(prompt).toHaveCount(0);

  deployed = { id: newer };
  await check(page);
  await expect(prompt).toBeVisible();
  await expect(prompt.getByRole('button', { name: 'Reload to update' })).toBeVisible();
  await prompt.getByRole('button', { name: 'Later' }).click();
  await expect(prompt).toHaveCount(0);
  await check(page);
  await expect(prompt).toHaveCount(0);
});

test('an update the server requires says so, even with no newer build known, and work goes on without it', async ({
  page,
}) => {
  const account = await signUpAtBar(page);
  await expectBarOf(page, account);
  const nextVersion = API_PROTOCOL_VERSION + 1;
  await page.route('**/api/compatibility', (route) =>
    route.fulfill({ json: { min: nextVersion, max: nextVersion } }),
  );
  const checkProtocol = () =>
    page.evaluate(async () => {
      const { checkCompatibility } = await import(/* @vite-ignore */ '/src/lib/compatibility.ts');
      await checkCompatibility(true).catch(() => {});
    });
  await checkProtocol();
  const prompt = page.getByRole('dialog', { name: 'Update required to sync' });
  await expect(prompt).toBeVisible();
  await expect(prompt.getByRole('button', { name: 'Reload to update' })).toBeVisible();
  await keepWorkingOffline(page);
  // Put off, the page goes on saying so.
  await expect(syncStatus(page)).toHaveText('Update the app to sync');
  await checkProtocol();
  await expect(prompt).toHaveCount(0);
  await moveBar(page, 'Asia/Seoul');
  await expect(syncStatus(page)).toHaveText('Update the app to sync · 1 unsaved');
  // A phone that folds is no reason to ask again.
  for (const size of [DUO.folded, DUO.unfolded, DUO.unfoldedSideways, DUO.folded]) {
    await resizeTo(page, size);
    await expect(prompt).toHaveCount(0);
  }
  await expect(zoneShown(page, 'Asia/Seoul')).toBeVisible();
});
