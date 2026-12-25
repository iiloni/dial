import { createRootRoute, Outlet } from '@tanstack/react-router';
import { RootError, RootNotFound } from '@/components/RouteMessages/RouteMessages';

export const Route = createRootRoute({
  component: Outlet,
  errorComponent: RootError,
  notFoundComponent: RootNotFound,
});
