import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { paneReveal } from '@/lib/splitView';
import { DetailPane } from './DetailPane';

afterEach(() => paneReveal.jump(0));

it('slides with the reveal, as wide as it is given, and is out of use once closed', async () => {
  const pane = (open: boolean) => (
    <DetailPane open={open} width={400}>
      <button type="button">Finish bag</button>
    </DetailPane>
  );
  const { container, rerender } = render(pane(true));
  const element = container.querySelector<HTMLElement>('[data-detail-pane]');
  expect(element?.style.width).toBe('400px');
  expect(element?.style.transform).toBe('translateX(400px)');
  act(() => paneReveal.set(1));
  await act(() => new Promise(requestAnimationFrame));
  expect(element?.style.transform).toBe('none');
  expect(element).not.toHaveAttribute('inert');
  rerender(pane(false));
  expect(element).toHaveAttribute('inert');
  expect(screen.getByText('Finish bag')).toBeInTheDocument();
});
