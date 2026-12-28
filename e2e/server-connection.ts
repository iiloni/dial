import type { BrowserContext, Page, Request } from './fixtures';

const pagesOf = (target: Page | BrowserContext) => ('pages' in target ? target.pages() : [target]);

/** How long a page asks for nothing before it counts as loaded. */
const QUIET_MS = 100;

/** Waits until the page has nothing left to do, and then a moment for what it does off its thread. */
const settled = (page: Page) =>
  page.evaluate(
    (ms) =>
      new Promise<void>((resolve) => {
        const wait = () => setTimeout(resolve, ms);
        // WebKit has no requestIdleCallback.
        if ('requestIdleCallback' in window) requestIdleCallback(wait);
        else wait();
      }),
    QUIET_MS,
  );

/**
 * Waits until the page has what it is loading besides data. Ending a request for a module breaks
 * that module for as long as the page lives: Chromium does not ask for it again.
 */
export async function modulesLoaded(page: Page) {
  const seen = new Set<Request>();
  // What a module imports is asked for only once it has been read, which takes a slow page a while.
  // So nothing under way does not mean loaded before the page has also been quiet.
  for (let isQuiet = false; ; ) {
    const loading = (await page.requests()).filter(
      (request) => !seen.has(request) && !new URL(request.url()).pathname.startsWith('/api/'),
    );
    if (!loading.length && isQuiet) return;
    for (const request of loading) seen.add(request);
    // One that failed has no response.
    await Promise.all(loading.map(async (request) => (await request.response())?.finished()));
    await settled(page);
    isQuiet = true;
  }
}

/**
 * Ends the requests that are open, as a lost connection does: `fetch` fails with a `TypeError`.
 * `page.route` and `context.setOffline` leave them open, and a production build keeps one per table
 * for up to 20 seconds, which still brings the next change of another device.
 */
export async function endOpenRequests(target: Page | BrowserContext) {
  await Promise.all(
    pagesOf(target).map(async (page) => {
      await modulesLoaded(page);
      await page.evaluate(() => window.stop());
    }),
  );
}
