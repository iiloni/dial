import { createFileRoute, Navigate, Outlet } from '@tanstack/react-router';
import { useEffect } from 'react';
import { hasAdminRole } from '@/lib/admin';
import { authClient, endExpiredSession, hasSessionEnded } from '@/lib/auth';
import { DEFAULT_SETTINGS_PATH } from '@/lib/settings';

export const Route = createFileRoute('/_app/settings/admin')({ component: AdminSettings });

/**
 * Admin pages open once the session says this account is an admin. A failed refetch keeps
 * the last session it had, so an admin stays put through a dropped connection; without any
 * session yet (offline from the start) the page says so rather than leaving. A refused
 * session is not a connection problem, and leaves. One that has ended goes straight to signing in
 * again, which returns here: without it there is nothing to show, so no draft to lose.
 */
function AdminSettings() {
  const { data, error, isPending } = authClient.useSession();
  const ended = !data && !error && !isPending && hasSessionEnded();
  useEffect(() => {
    if (ended) endExpiredSession();
  }, [ended]);
  if (hasAdminRole(data?.user)) return <Outlet />;
  if (isPending || ended) return null;
  if (error && !data && error.status !== 401)
    return (
      <p role="status" className="px-1 text-muted-foreground text-sm">
        Connect to the server to open the admin pages.
      </p>
    );
  return <Navigate to={DEFAULT_SETTINGS_PATH} replace />;
}
