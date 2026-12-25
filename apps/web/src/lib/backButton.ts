import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { useRouter } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { getAccounts } from './auth';
import { tabPathOf } from './dockState';
import { usePageBack } from './pageBack';

type Handler = () => void;

/** What is open over the page, or beside it, and Android's Back closes, newest last. */
const handlers: Array<{ current: Handler }> = [];

/** While `active`, Android's Back calls `onBack` instead of leaving the page. */
export function useBackHandler(active: boolean, onBack: Handler) {
  const ref = useRef(onBack);
  ref.current = onBack;
  useEffect(() => {
    if (!active) return;
    const entry = { current: () => ref.current() };
    handlers.push(entry);
    return () => {
      handlers.splice(handlers.indexOf(entry), 1);
    };
  }, [active]);
}

/** Pages without an account around them. */
const OUTSIDE = ['/login', '/setup'];

/**
 * Answers Android's Back, by gesture or button: it closes what was opened last, as Escape does,
 * then goes back as the dock's Back does, and leaves the app from a main page.
 */
export function useBackButton() {
  const router = useRouter();
  const goBack = usePageBack();
  const latest = useRef<(canGoBack: boolean) => void>(() => {});
  latest.current = (canGoBack) => {
    const { pathname } = router.state.location;
    const top = handlers.at(-1);
    if (top) top.current();
    // What a sign-in or a switch left behind a main page is not a page to go to.
    else if (tabPathOf(pathname)) void App.minimizeApp();
    else if (!OUTSIDE.includes(pathname) || router.history.canGoBack()) goBack();
    // Adding an account came from a page of the one in use.
    else if (canGoBack && getAccounts().length > 0) window.history.back();
    else void App.minimizeApp();
  };
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    // Registering a listener replaces Capacitor's default of going back.
    const listener = App.addListener('backButton', ({ canGoBack }) => latest.current(canGoBack));
    return () => void listener.then((handle) => handle.remove());
  }, []);
}
