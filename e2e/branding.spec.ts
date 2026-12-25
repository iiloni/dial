import { DUO_APP, type PageSize } from './devices';
import { expect, type Page, test } from './fixtures';
import { signUp } from './helpers';

const iconLinks = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]')].map((link) =>
      link.getAttribute('href'),
    ),
  );
const iconsIn = (folder: string) =>
  ['favicon.ico', 'favicon-mark.svg', 'apple-touch-icon.png'].map((file) => `${folder}/${file}`);

test('a dev build changes its app icon, and keeps it over a reload', async ({ page }) => {
  await signUp(page, undefined, '/settings/appearance');
  const section = page.getByRole('region', { name: 'App icon' });
  const artwork = section.getByRole('img');
  const drawn = () =>
    artwork.evaluate((image) => image instanceof HTMLImageElement && image.naturalWidth > 0);
  // The development stack is the dev channel.
  await expect(artwork).toHaveAccessibleName('Dev app icon');
  expect(await iconLinks(page)).toEqual(iconsIn('/dev'));

  for (const [name, folder] of [
    ['Preview', '/preview'],
    ['Stable', ''],
  ] as const) {
    await section.getByRole('button', { name, exact: true }).click();
    await expect(artwork).toHaveAccessibleName(`${name} app icon`);
    await expect.poll(drawn).toBe(true);
    expect(await iconLinks(page)).toEqual(iconsIn(folder));
  }
  await page.reload();
  await expect(artwork).toHaveAccessibleName('Stable app icon');
  expect(await iconLinks(page)).toEqual(iconsIn(''));
});

/** The launch images whose media match this page's screen: their size in pixels and their color. */
const launchImages = (page: Page) =>
  page.evaluate(async () => {
    const links = document.querySelectorAll<HTMLLinkElement>(
      'link[rel="apple-touch-startup-image"]',
    );
    const matching = [...links].filter((link) => matchMedia(link.media).matches);
    return Promise.all(
      matching.map(async (link) => {
        const image = new Image();
        image.src = link.href;
        await image.decode();
        const context = document.createElement('canvas').getContext('2d')!;
        context.drawImage(image, 0, 0);
        const color = [...context.getImageData(9, 9, 1, 1).data].join();
        return `${image.naturalWidth}x${image.naturalHeight} ${color}`;
      }),
    );
  });
const LIGHT = '246,243,237,255';
const DARK = '26,22,18,255';

// Stands for Safari on an iPhone, the only browser that has `standalone`.
const inSafariTab = () => Object.defineProperty(navigator, 'standalone', { value: false });

test.describe('an iPhone gets a launch image for its screen', () => {
  const screens: [string, PageSize][] = [
    ['a phone', { width: 393, height: 852 }],
    ['the Duo folded', DUO_APP.folded],
    ['the Duo unfolded', DUO_APP.unfolded],
  ];
  for (const [name, size] of screens) {
    test(name, async ({ browser, baseURL }) => {
      const context = await browser.newContext({
        baseURL,
        viewport: size,
        screen: size,
        deviceScaleFactor: 3,
        isMobile: true,
        colorScheme: 'light',
      });
      const page = await context.newPage();
      await page.addInitScript(inSafariTab);
      await page.goto('/login');
      const upright = `${size.width * 3}x${size.height * 3}`;
      await expect.poll(() => launchImages(page)).toEqual([`${upright} ${LIGHT}`]);
      await page.emulateMedia({ colorScheme: 'dark' });
      expect(await launchImages(page)).toEqual([`${upright} ${DARK}`]);
      // A theme chosen in the app wins over the phone's.
      await page.evaluate(() => localStorage.setItem('dial-theme', '"light"'));
      await page.reload();
      await expect.poll(() => launchImages(page)).toEqual([`${upright} ${LIGHT}`]);
      await context.close();
    });
  }

  test('for the Duo’s other screen as well', async ({ browser, baseURL }) => {
    const { folded, unfolded } = DUO_APP;
    const context = await browser.newContext({
      baseURL,
      viewport: folded,
      screen: folded,
      deviceScaleFactor: 3,
      isMobile: true,
    });
    const page = await context.newPage();
    await page.addInitScript(inSafariTab);
    await page.goto('/login');
    const media = () =>
      page.evaluate(() =>
        [
          ...document.querySelectorAll<HTMLLinkElement>('link[rel="apple-touch-startup-image"]'),
        ].map((link) => link.media),
      );
    // Two screens, upright and sideways, in light and dark.
    await expect.poll(async () => (await media()).length).toBe(8);
    const other = `(device-width: ${unfolded.width}px) and (device-height: ${unfolded.height}px)`;
    expect((await media()).filter((query) => query.startsWith(other))).toHaveLength(4);
    await context.close();
  });
});

test('other browsers get no launch image', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('img', { name: 'Dial Dev', exact: true })).toBeVisible();
  await expect(page.locator('link[rel="apple-touch-startup-image"]')).toHaveCount(0);
});
