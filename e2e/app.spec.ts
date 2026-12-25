import { expect, test } from './fixtures';

test('the page shows its name and reaches the server', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /^Dial( Preview| Dev)?$/ })).toBeVisible();
  await expect(page.getByText('Connected to the server.')).toBeVisible();
});

test('the page recovers once an unreachable server is back', async ({ page }) => {
  await page.route('**/api/health', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByText('The server could not be reached.')).toBeVisible();

  await page.unroute('**/api/health');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Connected to the server.')).toBeVisible();
});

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
  await page.goto('/no/such/page');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await page.getByRole('link', { name: 'Go to the start page' }).click();
  await expect(page.getByText('Connected to the server.')).toBeVisible();
});
