/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: { url: string; revision: string | null }[];
};

// The app's files, so that it opens without a connection. Its data is not here: the collections
// keep that (`lib/syncedCollection.ts`), and nothing from `/api` is ever cached.

// Activate only after a page has saved its work and the user accepts its update.
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') void self.skipWaiting();
});

/** Not in TypeScript's types, nor in every browser. */
type RoutingEvent = ExtendableEvent & {
  addRoutes?: (rules: { condition: { urlPattern: string }; source: 'network' }[]) => Promise<void>;
};

// What the page asks of the server goes past the worker, which has no answer to it. To let a new
// build take over, Chromium stops the old worker. A request that reaches it in that moment starts
// it again, and the new one then waits for good (`reloadForWebUpdate`).
self.addEventListener('install', (event: RoutingEvent) => {
  const routes = event.addRoutes?.(
    ['/api/*', '/build.json'].map((urlPattern) => ({
      condition: { urlPattern },
      source: 'network' as const,
    })),
  );
  // Without them the app still opens offline, so a browser that turns them down installs it too.
  if (routes) event.waitUntil(routes.catch(() => {}));
});
clientsClaim();
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('/index.html'), { denylist: [/^\/api\//] }),
);
