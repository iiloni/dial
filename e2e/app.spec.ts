import { expect, test } from './fixtures';
import { APP_LOAD_TIMEOUT, signUp } from './helpers';

test('the API reports health with closed headers @api', async ({ request }) => {
  const response = await request.get('/api/health');
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ ok: true });
  expect(response.headers()['content-security-policy']).toBe(
    "default-src 'none'; frame-ancestors 'none'",
  );
  expect(response.headers()['x-content-type-options']).toBe('nosniff');
});

test('an unknown address leads back to the start page', async ({ page }) => {
  await signUp(page);
  await page.goto('/no/such/page');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
  await page.getByRole('link', { name: 'Go to the start page' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Bar' })).toBeVisible();
});

test('a browser that is too old for the app is told so', async ({ page }) => {
  const notice = page.getByRole('alert').filter({ hasText: 'Dial needs a newer browser' });
  await page.goto('/login');
  await expect(page.getByLabel('Email')).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
  await expect(notice).toHaveCount(0);
  await page.addInitScript(() => Reflect.deleteProperty(Array.prototype, 'toSorted'));
  await page.reload();
  await expect(notice).toBeInViewport({ ratio: 1 });
});
