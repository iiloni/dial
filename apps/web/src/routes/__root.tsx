import { createRootRoute, Outlet, useRouterState } from '@tanstack/react-router';
import { MotionConfig } from 'motion/react';
import { RootError, RootNotFound } from '@/components/RouteMessages/RouteMessages';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useApplyAppIcon } from '@/lib/appIcon';
import { useBackButton } from '@/lib/backButton';
import { useKeyboardTracking } from '@/lib/keyboard';
import { useLaunchImages } from '@/lib/launchImage';
import { useLaunchScreenReady } from '@/lib/launchScreen';
import { useSystemBarsStyle } from '@/lib/systemBars';
import { useApplyTheme } from '@/lib/theme';

export const Route = createRootRoute({
  component: Root,
  errorComponent: RootError,
  notFoundComponent: RootNotFound,
});

// Toasts drop in at the top, clear of the status bar.
const toastOffset = { top: 'calc(var(--safe-top) + 0.5rem)' };

function Root() {
  useBackButton();
  useApplyTheme();
  useApplyAppIcon();
  useLaunchImages();
  useSystemBarsStyle();
  useKeyboardTracking();
  useLaunchScreenReady(
    useRouterState({
      select: (state) =>
        state.status === 'idle' &&
        state.resolvedLocation !== undefined &&
        !state.matches.some((match) => match.staticData.holdsLaunchScreen),
    }),
  );
  return (
    <MotionConfig reducedMotion="user">
      <TooltipProvider>
        <Outlet />
        <Toaster position="top-center" offset={toastOffset} mobileOffset={toastOffset} />
      </TooltipProvider>
    </MotionConfig>
  );
}
