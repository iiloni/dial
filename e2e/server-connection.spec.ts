import { expect, type Page, test } from './fixtures';
import {
  APP_LOAD_TIMEOUT,
  disconnect,
  expectBarOf,
  expectServer,
  expectStored,
  signUpAtBar,
  zoneShown,
} from './helpers';

/**
 * Asks for the next change to the bar, which the server answers only once there is one, or after 20
 * seconds. The app of a production build always has such a request open for every table. That of the
 * development server asks again and again instead, so this makes one.
 */
const askForNextChange = (page: Page, headers: Record<string, string>) =>
  page.evaluate(async (headers) => {
    const query = new URLSearchParams({ offset: '-1' });
    const ask = () => fetch(`/api/shapes/bars?${query}`, { headers, cache: 'no-store' });
    for (let caughtUp = false; !caughtUp; ) {
      const response = await ask();
      await response.text();
      if (!response.ok) throw new Error(`The bars were answered with ${response.status}`);
      query.set('handle', response.headers.get('electric-handle') ?? '');
      query.set('offset', response.headers.get('electric-offset') ?? '');
      caughtUp = response.headers.has('electric-up-to-date');
    }
    query.set('live', 'true');
    const done = (nextChange: string) => Object.assign(window, { nextChange });
    done('waiting');
    ask()
      .then((response) => response.text())
      .then(done, (error: Error) => done(error.name));
  }, headers);

const nextChange = (page: Page) =>
  page.evaluate(() => (window as unknown as { nextChange: string }).nextChange);

test('nothing gets through once the server is cut off, not even over an open request', async ({
  page,
  context,
  isMobile,
}) => {
  test.skip(isMobile, 'The connection does not depend on the layout.');
  const account = await signUpAtBar(page);
  await expectBarOf(page, account);
  await expectStored(page, 'bars', [{ timeZone: 'UTC' }]);
  await askForNextChange(page, account.headers);
  await page.waitForTimeout(500);
  expect(await nextChange(page)).toBe('waiting');

  const reconnect = await disconnect(context);
  await expect.poll(() => nextChange(page)).toBe('TypeError');
  // The browser has its connection, and another device goes on.
  expect(await page.evaluate(() => navigator.onLine)).toBe(true);
  const moved = await page.request.patch('/api/bar', {
    headers: account.headers,
    data: { timeZone: 'Asia/Seoul' },
  });
  expect(moved.ok()).toBe(true);
  await expectServer(page, account, 'bars', { timeZone: 'Asia/Seoul' });
  // Longer than the app needs for a change while it has the server.
  await page.waitForTimeout(3000);
  await expect(zoneShown(page, 'Asia/Seoul')).toHaveCount(0);

  await reconnect();
  await expect(zoneShown(page, 'Asia/Seoul')).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
});
