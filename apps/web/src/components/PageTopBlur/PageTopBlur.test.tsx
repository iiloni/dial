import { act, render, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PageTopBlur, pageTopBlur, usePageTopBlur } from './PageTopBlur';

afterEach(() => pageTopBlur.set(false));

describe('PageTopBlur', () => {
  it('spans the viewport rather than the page column', () => {
    const { container } = render(<PageTopBlur />);
    const blur = container.querySelector('[data-page-top-blur]');
    expect(blur).toHaveClass('page-top-blur', 'fixed', 'inset-x-0', 'top-0', 'z-30');
    expect(blur?.closest('[data-page-column-layer]')).toBeNull();
  });

  it('comes in once the page on screen has scrolled its title away', async () => {
    const { container } = render(<PageTopBlur />);
    const blur = container.querySelector<HTMLElement>('[data-page-top-blur]');
    expect(blur?.style.opacity).toBe('0');
    act(() => pageTopBlur.set(true));
    await waitFor(() => expect(blur?.style.opacity).toBe('1'));
    act(() => pageTopBlur.set(false));
    await waitFor(() => expect(blur?.style.opacity).toBe('0'));
  });
});

describe('usePageTopBlur', () => {
  it('lets only the page on screen drive the blur, and gives it up as it leaves', () => {
    const active = renderHook(({ collapsed }) => usePageTopBlur(true, collapsed), {
      initialProps: { collapsed: false },
    });
    const incoming = renderHook(() => usePageTopBlur(false, true));
    expect(pageTopBlur.get()).toBe(false);
    active.rerender({ collapsed: true });
    expect(pageTopBlur.get()).toBe(true);
    incoming.unmount();
    expect(pageTopBlur.get()).toBe(true);
    active.unmount();
    expect(pageTopBlur.get()).toBe(false);
  });

  it('keeps what the next page set when the last one leaves after it', () => {
    const leaving = renderHook(() => usePageTopBlur(true, false));
    renderHook(() => usePageTopBlur(true, true));
    leaving.unmount();
    expect(pageTopBlur.get()).toBe(true);
  });
});
