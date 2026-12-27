import { act, render } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { SlidingList } from './SlidingList';

const { lookBefore, slideFrom } = vi.hoisted(() => ({ lookBefore: vi.fn(), slideFrom: vi.fn() }));
vi.mock('@/lib/slide', () => ({ lookBefore, slideFrom }));

beforeEach(() => {
  vi.clearAllMocks();
});

const view = (rows: string[]) => (
  <SlidingList of={rows}>
    {rows.map((row) => (
      <p key={row}>{row}</p>
    ))}
  </SlidingList>
);

it('looks at the rows before they change, and slides them from there after', async () => {
  const was = new Map();
  let seen = '';
  lookBefore.mockImplementation((root: HTMLElement) => {
    seen = root.textContent;
    return was;
  });
  const { rerender, container } = render(view(['a', 'b']));
  await act(async () => rerender(view(['a'])));
  expect(seen).toBe('ab');
  expect(slideFrom).toHaveBeenCalledExactlyOnceWith(container.firstElementChild, was);
});

it('leaves a list alone that is the same, or that nobody changed here', async () => {
  const rows = ['a'];
  lookBefore.mockReturnValue(null);
  const { rerender } = render(view(rows));
  await act(async () => rerender(view(rows)));
  expect(lookBefore).not.toHaveBeenCalled();
  await act(async () => rerender(view(['b'])));
  expect(lookBefore).toHaveBeenCalledOnce();
  expect(slideFrom).not.toHaveBeenCalled();
});
