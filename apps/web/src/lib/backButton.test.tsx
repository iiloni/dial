import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({
  back: (_event: { canGoBack: boolean }) => {},
  minimizeApp: vi.fn(),
  remove: vi.fn(),
}));
vi.mock('@capacitor/app', () => ({
  App: {
    minimizeApp: native.minimizeApp,
    addListener: async (_event: string, listener: typeof native.back) => {
      native.back = listener;
      return { remove: native.remove };
    },
  },
}));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));

const page = vi.hoisted(() => ({
  pathname: '/',
  cameFrom: false,
  accounts: [] as object[],
  goBack: vi.fn(),
}));
vi.mock('@tanstack/react-router', () => ({
  useRouter: () => ({
    state: { location: page },
    history: { canGoBack: () => page.cameFrom },
  }),
}));
vi.mock('./auth', () => ({ getAccounts: () => page.accounts }));
vi.mock('./pageBack', () => ({ usePageBack: () => page.goBack }));

import { useBackButton, useBackHandler } from './backButton';

const back = (canGoBack = true) => act(() => native.back({ canGoBack }));

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(page, { pathname: '/', cameFrom: false, accounts: [{}] });
});

it('closes what was opened last, and leaves the page only once nothing is open', () => {
  page.pathname = '/settings';
  const sheet = vi.fn();
  const menu = vi.fn();
  const later = vi.fn();
  const hook = renderHook(
    ({ open, onBack }) => {
      useBackButton();
      useBackHandler(true, sheet);
      useBackHandler(open, onBack);
    },
    { initialProps: { open: true, onBack: menu } },
  );
  back();
  expect(menu).toHaveBeenCalledOnce();
  hook.rerender({ open: true, onBack: later });
  back();
  expect(later).toHaveBeenCalledOnce();
  hook.rerender({ open: false, onBack: later });
  back();
  expect(sheet).toHaveBeenCalledOnce();
  expect(page.goBack).not.toHaveBeenCalled();
});

describe('with nothing open', () => {
  it.each(['/', '/cellar', '/insights', '/cellar/'])('leaves the app from %s', (pathname) => {
    Object.assign(page, { pathname, cameFrom: true });
    renderHook(useBackButton);
    back();
    expect(native.minimizeApp).toHaveBeenCalledOnce();
    expect(page.goBack).not.toHaveBeenCalled();
  });

  it.each(['/settings/appearance', '/brew'])('goes back from %s, however it was opened', (path) => {
    page.pathname = path;
    renderHook(useBackButton);
    back(false);
    expect(page.goBack).toHaveBeenCalledOnce();
    expect(native.minimizeApp).not.toHaveBeenCalled();
  });

  it('goes back to the account in use from adding another', () => {
    const history = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    page.pathname = '/login';
    renderHook(useBackButton);
    back();
    expect(history).toHaveBeenCalledOnce();
    // Signed out, what is behind it asks to sign in all the same.
    page.accounts = [];
    back();
    expect(history).toHaveBeenCalledOnce();
    expect(native.minimizeApp).toHaveBeenCalledOnce();
    // From the sign-in page to the choice of a server, and back.
    Object.assign(page, { pathname: '/setup', cameFrom: true });
    back();
    expect(page.goBack).toHaveBeenCalledOnce();
    history.mockRestore();
  });

  it('stops listening with the page', async () => {
    const hook = renderHook(useBackButton);
    hook.unmount();
    await vi.waitFor(() => expect(native.remove).toHaveBeenCalledOnce());
  });
});
