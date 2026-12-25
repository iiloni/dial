import { act, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { PaneGeometryContext, paneReveal } from '@/lib/splitView';
import { Page } from './Page';

vi.mock('@/components/PageHeader/PageHeader', () => ({
  PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}));

it('puts the title over the content', () => {
  render(
    <Page title="Insights">
      <p>The content</p>
    </Page>,
  );
  expect(screen.getByRole('heading', { name: 'Insights' })).toBeInTheDocument();
  expect(screen.getByText('The content')).toBeInTheDocument();
});

it('glides to its place beside the pane with the pane, and is left alone at rest', () => {
  paneReveal.jump(0);
  const page = (shown: boolean) => (
    <PaneGeometryContext value={{ space: 1336, covered: 668, shown }}>
      <Page title="Bar">
        <p>The content</p>
      </Page>
    </PaneGeometryContext>
  );
  const view = render(page(false));
  const body = view.container.querySelector<HTMLElement>('[data-page-body]');
  if (!body) throw new Error('No page body');
  expect(body.style.translate).toBe('');

  // The column has narrowed; until the pane moves, the page is drawn as wide as it was.
  view.rerender(page(true));
  expect(body.style.width).toBe('1336px');
  act(() => paneReveal.set(0.5));
  expect(body.style.width).toBe('1002px');
  act(() => paneReveal.set(1));
  expect(body.style.width).toBe('');
  expect(body.style.translate).toBe('');
  view.unmount();
});
