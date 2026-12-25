import { createRootRoute, Outlet } from '@tanstack/react-router';
import { MotionConfig } from 'motion/react';
import { RootError, RootNotFound } from '@/components/RouteMessages/RouteMessages';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useKeyboardTracking } from '@/lib/keyboard';
import { useApplyTheme } from '@/lib/theme';

export const Route = createRootRoute({
  component: Root,
  errorComponent: RootError,
  notFoundComponent: RootNotFound,
});

// Toasts drop in at the top, clear of the status bar.
const toastOffset = { top: 'calc(var(--safe-top) + 0.5rem)' };

function Root() {
  useApplyTheme();
  useKeyboardTracking();
  return (
    <MotionConfig reducedMotion="user">
      <TooltipProvider>
        <Outlet />
        <Toaster position="top-center" offset={toastOffset} mobileOffset={toastOffset} />
      </TooltipProvider>
    </MotionConfig>
  );
}
