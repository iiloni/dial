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
