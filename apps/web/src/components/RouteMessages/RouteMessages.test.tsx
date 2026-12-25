import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { RootError } from './RouteMessages';

afterEach(() => vi.restoreAllMocks());

it('loads a failed route again', async () => {
  // React and the router report the error as well as showing it.
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  let fails = true;
  const root = createRootRoute({ errorComponent: RootError });
  const index = createRoute({
    getParentRoute: () => root,
    path: '/',
    loader: () => {
      if (fails) throw new Error('Not this time');
    },
    component: () => <p>Loaded</p>,
  });
  const router = createRouter({
    routeTree: root.addChildren([index]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  render(<RouterProvider router={router} />);
  expect(await screen.findByText('Not this time')).toBeInTheDocument();

  fails = false;
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Loaded')).toBeInTheDocument();
});
