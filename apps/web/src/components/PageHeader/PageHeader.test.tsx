import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { pageTopBlur } from '@/components/PageTopBlur/PageTopBlur';
import { TooltipProvider } from '@/components/ui/tooltip';
import { layoutMode } from '@/lib/layout';
import { PageHeader } from './PageHeader';

// The lockup measures its width and reads the theme, which jsdom does not provide.
vi.mock('@/components/BrandLockup/BrandLockup', () => ({
  BrandLockup: () => <img alt="Dial" />,
}));
vi.mock('@/components/AccountSwitcher/AccountSwitcher', () => ({
  AccountSwitcher: () => <button type="button">Switch account</button>,
}));

afterEach(() => layoutMode.set({ split: false, side: false, short: false }));

async function open(entries = ['/']) {
  const root = createRootRoute({
    notFoundComponent: () => null,
    component: () => (
      <TooltipProvider>
        <PageHeader title="Bar" />
      </TooltipProvider>
    ),
  });
  const router = createRouter({
    routeTree: root,
    history: createMemoryHistory({ initialEntries: entries }),
  });
  await act(() => router.load());
  render(<RouterProvider router={router} />);
  return router;
}

it('gives the title, Settings and the account', async () => {
  await open();
  expect(screen.getByRole('heading', { level: 1, name: 'Bar' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute(
    'href',
    '/settings/appearance',
  );
  expect(screen.getByRole('button', { name: 'Switch account' })).toBeInTheDocument();
  // Scrolling to the top is offered once the title has left for its corner.
  expect(screen.getByRole('button', { name: 'Scroll to top' })).toBeDisabled();
});

it('keeps its controls in the page column and leaves the blur to the shell', async () => {
  await open();
  const header = document.querySelector('[data-page-header]');
  expect(header?.closest('[data-page-column-layer]')).not.toBeNull();
  expect(header?.querySelector('.page-top-blur')).toBeNull();
  // At the top of the page, the title rides it and the blur stays out.
  expect(pageTopBlur.get()).toBe(false);
});

it('starts with the title in its corner on a short page, without the brand or the glass', async () => {
  layoutMode.set({ split: false, side: false, short: true });
  await open();
  expect(screen.getByAltText('Dial').closest('[aria-hidden=true]')).not.toBeNull();
  expect(screen.getByRole('button', { name: 'Scroll to top' })).toBeDisabled();
  expect(pageTopBlur.get()).toBe(false);
});

it('adds one step to history for Settings, however often it is pressed there', async () => {
  const router = await open();
  const settings = async () => {
    await act(async () => {
      fireEvent.click(screen.getByRole('link', { name: 'Settings' }));
    });
    expect(router.state.location.pathname).toBe('/settings/appearance');
  };
  await settings();
  expect(router.history.length).toBe(2);
  await act(() => router.navigate({ to: '/settings/admin/users', replace: true }));
  await settings();
  await settings();
  expect(router.history.length).toBe(2);
});
