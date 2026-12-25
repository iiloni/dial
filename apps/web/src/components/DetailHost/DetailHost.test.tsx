import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DetailView } from '@/components/DetailView/DetailView';
import { TooltipProvider } from '@/components/ui/tooltip';
import { closeDetail, openDetail } from '@/lib/detailView';
import { updateLayout } from '@/lib/layout';
import { validateMainSearch } from '@/lib/pageView';
import { paneReveal, useDetailLayout } from '@/lib/splitView';
import { DUO, DUO_BETWEEN, type PageSize } from '../../../../../e2e/devices';
import { DetailHost } from './DetailHost';

const BAG = '0199f2aa-0000-7000-8000-000000000001';
const OTHER = '0199f2aa-0000-7000-8000-000000000002';

vi.mock('motion/react', async () => ({
  ...(await vi.importActual<typeof import('motion/react')>('motion/react')),
  useReducedMotion: () => true,
}));
const mounts = vi.hoisted(() => vi.fn());
vi.mock('./detailViews', () => ({
  DETAIL_VIEWS: {
    bag: function Bag({ id }: { id: string }) {
      useState(() => mounts(id));
      return (
        <DetailView title={`Bag ${id.at(-1)}`} footer={<button type="button">Save</button>}>
          <input aria-label="Notes" />
        </DetailView>
      );
    },
  },
}));

function resize({ width, height }: PageSize) {
  vi.stubGlobal('innerWidth', width);
  vi.stubGlobal('innerHeight', height);
  act(() => {
    window.dispatchEvent(new Event('resize'));
    updateLayout();
  });
}

function App() {
  return (
    <TooltipProvider>
      <button type="button" onClick={() => openDetail({ kind: 'bag', id: BAG })}>
        Open
      </button>
      <DetailHost layout={useDetailLayout()} />
    </TooltipProvider>
  );
}

async function open(entry = '/') {
  const root = createRootRoute({ component: App });
  const index = createRoute({
    getParentRoute: () => root,
    path: '/',
    validateSearch: validateMainSearch('/'),
  });
  const brew = createRoute({ getParentRoute: () => root, path: '/brew' });
  const router = createRouter({
    routeTree: root.addChildren([index, brew]),
    history: createMemoryHistory({ initialEntries: [entry] }),
  });
  await act(() => router.load());
  render(<RouterProvider router={router} />);
  return router;
}

const pane = () => document.querySelector('[data-detail-pane]');

beforeEach(() => {
  mounts.mockClear();
  window.matchMedia = vi.fn().mockReturnValue({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  Element.prototype.scrollTo ??= () => {};
  resize(DUO.folded);
});
afterEach(() => {
  paneReveal.jump(0);
  vi.unstubAllGlobals();
});

it('opens over a folded phone’s page as a named sheet, and gives the focus back', async () => {
  const router = await open();
  const opener = screen.getByRole('button', { name: 'Open' });
  opener.focus();
  fireEvent.click(opener);
  const sheet = await screen.findByRole('dialog', { name: 'Bag 1' });
  expect(sheet).toContainElement(screen.getByRole('textbox', { name: 'Notes' }));
  expect(router.state.location.search).toEqual({ bag: BAG });
  fireEvent.keyDown(document.activeElement ?? sheet, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await waitFor(() => expect(opener).toHaveFocus());
  await waitFor(() => expect(router.state.location.search).toEqual({}));
});

it('closes its sheet for a press beside it, and not for one in the view', async () => {
  await open(`/?bag=${BAG}`);
  const notes = await screen.findByRole('textbox', { name: 'Notes' });
  // Radix listens from the next task on.
  await act(() => new Promise((resolve) => setTimeout(resolve)));
  fireEvent.pointerDown(notes);
  fireEvent.click(notes);
  notes.focus();
  expect(screen.getByRole('dialog', { name: 'Bag 1' })).toContainElement(notes);
  const backdrop = document.querySelector('.bg-black\\/30') as HTMLElement;
  fireEvent.pointerDown(backdrop);
  fireEvent.click(backdrop);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('opens beside the page of an unfolded one, and closes on Escape', async () => {
  resize(DUO.unfolded);
  await open();
  const opener = screen.getByRole('button', { name: 'Open' });
  opener.focus();
  fireEvent.click(opener);
  const view = await screen.findByRole('complementary', { name: 'Bag 1' });
  expect(pane()).toContainElement(view);
  await waitFor(() => expect(view).toHaveFocus());
  fireEvent.keyDown(view, { key: 'Escape' });
  await waitFor(() => expect(pane()).toBeNull());
  expect(opener).toHaveFocus();
});

it('stays mounted, with what was typed and the focus, as the phone folds and unfolds', async () => {
  await open(`/?bag=${BAG}`);
  const notes = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Notes' });
  notes.focus();
  fireEvent.change(notes, { target: { value: 'jasmine, peach' } });
  notes.setSelectionRange(3, 5);

  for (const [size, place] of [
    [DUO_BETWEEN, 'sheet'],
    [DUO.unfolded, 'pane'],
    [DUO_BETWEEN, 'sheet'],
    [DUO.folded, 'sheet'],
  ] as const) {
    resize(size);
    const around = place === 'pane' ? pane() : screen.getByRole('dialog', { name: 'Bag 1' });
    expect(around).toContainElement(notes);
    expect(document.querySelectorAll('[data-detail-view]')).toHaveLength(1);
    expect(notes).toHaveValue('jasmine, peach');
    expect(notes).toHaveFocus();
    expect([notes.selectionStart, notes.selectionEnd]).toEqual([3, 5]);
  }
  expect(mounts).toHaveBeenCalledOnce();
});

it('moves the focus from one placement’s Close to the other’s', async () => {
  await open(`/?bag=${BAG}`);
  (await screen.findByRole('button', { name: 'Close' })).focus();
  resize(DUO.unfolded);
  expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
});

it('shows another view in the same place, and closes in one step back', async () => {
  resize(DUO.unfolded);
  const router = await open();
  fireEvent.click(screen.getByRole('button', { name: 'Open' }));
  await screen.findByRole('complementary', { name: 'Bag 1' });
  await waitFor(() => expect(router.state.location.search).toEqual({ bag: BAG }));
  act(() => openDetail({ kind: 'bag', id: OTHER }));
  await screen.findByRole('complementary', { name: 'Bag 2' });
  await waitFor(() => expect(router.state.location.search).toEqual({ bag: OTHER }));
  act(() => closeDetail());
  await waitFor(() => expect(router.state.location.search).toEqual({}));
  await waitFor(() => expect(pane()).toBeNull());
});

it('lets go of a view that was closing as the phone folded', async () => {
  resize(DUO.unfolded);
  await open(`/?bag=${BAG}`);
  await screen.findByRole('complementary', { name: 'Bag 1' });
  act(() => closeDetail());
  resize(DUO.folded);
  await waitFor(() => expect(document.querySelector('[data-detail-view]')).toBeNull());
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('opens nothing for the same parameter of another page', async () => {
  await open(`/brew?bag=${BAG}`);
  expect(document.querySelector('[data-detail-view]')).toBeNull();
});
