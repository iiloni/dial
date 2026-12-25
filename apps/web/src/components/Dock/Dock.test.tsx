import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { putBrewDraft } from '@/lib/brewDraft';
import { typeInto } from '@/lib/brewForm';
import { brewAction } from '@/lib/brewPage';
import { pauseBrewTimer, startBrewTimer } from '@/lib/brewTimer';
import { followDetail } from '@/lib/detailView';
import { validateMainSearch } from '@/lib/pageView';
import { draft } from '@/test/brewDraft';
import { Dock, SideDock } from './Dock';

const BAG = '0199f2aa-0000-7000-8000-000000000001';

vi.mock('@/lib/settings', async (original) => ({
  ...(await original<typeof import('@/lib/settings')>()),
  useAdminAccess: () => true,
}));

vi.mock('@/lib/auth', async (original) => ({
  ...(await original<typeof import('@/lib/auth')>()),
  getSignedInUser: () => ({ id: 'ada' }),
}));

beforeEach(() => {
  localStorage.clear();
  brewAction.set(null);
  followDetail(null);
});

async function open(entries: string[], side = false) {
  const root = createRootRoute({
    component: () => (
      <TooltipProvider>
        <Outlet />
        {side ? <SideDock /> : <Dock />}
      </TooltipProvider>
    ),
  });
  const route = (path: string) => createRoute({ getParentRoute: () => root, path });
  const router = createRouter({
    routeTree: root.addChildren([
      ...(['/', '/cellar', '/insights'] as const).map((path) =>
        createRoute({
          getParentRoute: () => root,
          path,
          validateSearch: validateMainSearch(path),
        }),
      ),
      route('/brew'),
      route('/settings/appearance'),
      route('/settings/admin/users'),
    ]),
    history: createMemoryHistory({ initialEntries: entries }),
  });
  await act(() => router.load());
  render(<RouterProvider router={router} />);
  return router;
}

const press = async (name: string, role = 'button') => {
  await act(async () => {
    fireEvent.click(screen.getByRole(role, { name }));
  });
};

it.each([false, true])('has the main pages and Brew, at the side: %s', async (side) => {
  const router = await open(['/'], side);
  const nav = within(screen.getByRole('navigation', { name: 'Main' }));
  expect(nav.getAllByRole('link').map((link) => link.getAttribute('aria-label'))).toEqual([
    'Bar',
    'Cellar',
    'Insights',
  ]);
  expect(nav.getByRole('link', { name: 'Bar' })).toHaveAttribute('aria-current', 'page');
  const length = router.history.length;
  await press('Cellar', 'link');
  expect(router.state.location.pathname).toBe('/cellar');
  // A tab replaces history, so Back leaves the app instead of cycling tabs.
  expect(router.history.length).toBe(length);
  await press('Brew');
  expect(router.state.location.pathname).toBe('/brew');
  await press('Back');
  await waitFor(() => expect(router.state.location.pathname).toBe('/cellar'));
});

it('comes back to the tab a page was left on, and keeps what is open beside it', async () => {
  localStorage.setItem('dial-view:insights', JSON.stringify('drift'));
  const router = await open([`/?bag=${BAG}`]);
  act(() => followDetail({ kind: 'bag', id: BAG }));
  await press('Insights', 'link');
  expect(router.state.location.search).toEqual({ view: 'drift', bag: BAG });
});

it('leads back from a page opened by its address to the main page last open', async () => {
  const router = await open(['/insights']);
  await act(() => router.navigate({ to: '/brew', replace: true }));
  await press('Back');
  await waitFor(() => expect(router.state.location.pathname).toBe('/insights'));
});

it.each([false, true])('reads Resume while a brew is unsaved, at the side: %s', async (side) => {
  const unsaved = draft();
  putBrewDraft('new', unsaved);
  await open(['/'], side);
  // Only looked at, there is nothing to go on with.
  expect(screen.getByRole('button', { name: 'Brew' })).toBeInTheDocument();
  act(() => putBrewDraft('new', typeInto(unsaved, { doseGrams: 19 })));
  expect(await screen.findByRole('button', { name: 'Resume' })).toBeInTheDocument();
  act(() => putBrewDraft('new', null));
  expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();
});

it('offers the brew page’s Save where Brew was, and only while there is one', async () => {
  const onPress = vi.fn();
  await open(['/', '/brew']);
  expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Brew' })).toBeNull();
  act(() => brewAction.set({ label: 'Save', onPress }));
  await press('Save');
  expect(onPress).toHaveBeenCalledOnce();
  act(() => brewAction.set({ label: 'Save', onPress, disabled: true }));
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
});

it('picks between the pages of Settings, without adding to history', async () => {
  const router = await open(['/', '/settings/appearance']);
  const length = router.history.length;
  await press('Settings page: Appearance');
  const picker = within(screen.getByRole('navigation', { name: 'Settings pages' }));
  expect(picker.getByRole('button', { name: 'Appearance' })).toHaveAttribute('aria-current');
  fireEvent.keyDown(document.body, { key: 'Escape' });
  await waitFor(() =>
    expect(screen.queryByRole('navigation', { name: 'Settings pages' })).toBeNull(),
  );
  expect(screen.getByRole('button', { name: 'Settings page: Appearance' })).toHaveFocus();
  await press('Settings page: Appearance');
  await press('Users');
  expect(router.state.location.pathname).toBe('/settings/admin/users');
  expect(router.history.length).toBe(length);
  await press('Back');
  await waitFor(() => expect(router.state.location.pathname).toBe('/'));
});

it.each([false, true])(
  'shows a running timer that leads to its brew, at the side: %s',
  async (side) => {
    startBrewTimer('espresso', { bag: BAG }, 65_000);
    const router = await open(['/'], side);
    const timer = 'Back to the brew, timer running';
    expect(screen.getByRole('button', { name: timer })).toHaveTextContent('1:05');
    expect(screen.queryByRole('button', { name: 'Brew' })).toBeNull();
    await press(timer);
    expect(router.state.location).toMatchObject({ pathname: '/brew', search: { bag: BAG } });
    // The page has the timer itself.
    await waitFor(() => expect(screen.queryByRole('button', { name: timer })).toBeNull());

    await act(() => router.navigate({ to: '/settings/appearance' }));
    expect(screen.getByRole('button', { name: timer })).toBeInTheDocument();
    // Beside it, and maybe the brew page's own on its way out.
    expect(screen.getAllByRole('button', { name: 'Back' })).not.toHaveLength(0);
    await act(() => router.navigate({ to: '/' }));
    act(() => void pauseBrewTimer());
    expect(await screen.findByRole('button', { name: 'Brew' })).toBeInTheDocument();
  },
);
