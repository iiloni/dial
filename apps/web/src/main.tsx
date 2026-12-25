import '@fontsource-variable/bricolage-grotesque/standard.css';
import '@fontsource-variable/figtree';
import { Capacitor } from '@capacitor/core';
import { createRouter, RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { finishSignOuts } from './lib/accounts';
import { onAccountNumberChange, pageAccountGone, routerRewrite } from './lib/auth';
import { keepScrollAcrossDetails } from './lib/detailView';
import { loadPage } from './lib/pageLoad';
import { pageViewTransition } from './lib/pageTransition';
import { keepStorageCopy } from './lib/storageCopy';
import { initializeWebUpdates } from './lib/webUpdates';
import { routeTree } from './routeTree.gen';
import './styles.css';

document.documentElement.dataset.platform = Capacitor.getPlatform();
const router = createRouter({
  routeTree,
  // A page of one of several accounts is at `/u/<number>/…` (Throw's ADR 0016); routes never say
  // so. Not a `basepath`, which is fixed: reordering the accounts changes the number.
  rewrite: routerRewrite,
  defaultViewTransition: pageViewTransition,
});
keepScrollAcrossDetails(router);

// A rewrite the router has not seen makes it parse the address again and its links rebuild
// theirs, now with the account's new number.
onAccountNumberChange(() => router.update({ ...router.options, rewrite: { ...routerRewrite } }));

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

initializeWebUpdates();
keepStorageCopy();

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

// Before anything opens an account's data.
await finishSignOuts();
if (pageAccountGone()) {
  loadPage('/');
} else {
  createRoot(root).render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
}
