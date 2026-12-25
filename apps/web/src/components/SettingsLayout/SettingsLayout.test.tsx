import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterContextProvider,
  RouterProvider,
} from '@tanstack/react-router';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SETTINGS_PAGES, settingsPageFor } from '@/lib/settings';
import { SettingsLayout } from './SettingsLayout';

async function open(path: string, { wide = true, admin = false } = {}) {
  const root = createRootRoute({
    component: () => (
      <SettingsLayout
        current={settingsPageFor(window.location.pathname) ?? settingsPageFor(path)}
        wide={wide}
        admin={admin}
      >
        <p>Page content</p>
      </SettingsLayout>
    ),
  });
  const routes = SETTINGS_PAGES.map(({ path: page }) =>
    createRoute({ getParentRoute: () => root, path: page }),
  );
  const router = createRouter({
    routeTree: root.addChildren(routes),
    history: createMemoryHistory({ initialEntries: ['/', path] }),
  });
  await act(() => router.load());
  render(<RouterProvider router={router} />);
  return router;
}

it('lists the pages beside the open one, under their sections, and names it', async () => {
  await open('/settings/appearance');
  const nav = within(screen.getByRole('navigation', { name: 'Settings pages' }));
  expect(nav.getByRole('link', { name: 'Appearance' })).toHaveAttribute('aria-current', 'page');
  expect(nav.getByRole('region', { name: 'You' })).toBeInTheDocument();
  expect(nav.queryByRole('region', { name: 'Admin' })).toBeNull();
  expect(screen.getByRole('heading', { level: 2, name: 'Appearance' })).toBeInTheDocument();
  expect(screen.getByText('Page content')).toBeInTheDocument();
});

it('moves between pages without adding to history, for an admin', async () => {
  const router = await open('/settings/appearance', { admin: true });
  const before = router.history.length;
  const users = screen.getByRole('link', { name: 'Users' });
  expect(users).not.toHaveAttribute('aria-current');
  fireEvent.click(users);
  await vi.waitFor(() => expect(router.state.location.pathname).toBe('/settings/admin/users'));
  expect(router.history.length).toBe(before);
});

it('leaves the list to the dock on a phone', async () => {
  await open('/settings/appearance', { wide: false });
  expect(screen.queryByRole('navigation', { name: 'Settings pages' })).toBeNull();
  expect(screen.getByText('Page content')).toBeInTheDocument();
});

it('keeps the open page mounted as a phone folds', () => {
  const page = (wide: boolean) => (
    <SettingsLayout current={null} wide={wide} admin={false}>
      <input aria-label="Name" />
    </SettingsLayout>
  );
  const root = createRootRoute();
  const router = createRouter({ routeTree: root, history: createMemoryHistory() });
  const { rerender } = render(
    <RouterContextProvider router={router}>{page(true)}</RouterContextProvider>,
  );
  const field = screen.getByRole('textbox', { name: 'Name' });
  rerender(<RouterContextProvider router={router}>{page(false)}</RouterContextProvider>);
  expect(screen.getByRole('textbox', { name: 'Name' })).toBe(field);
});
