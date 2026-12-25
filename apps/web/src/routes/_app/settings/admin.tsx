import { createFileRoute, Navigate, Outlet } from '@tanstack/react-router';
import { hasAdminRole } from '@/lib/admin';
import { authClient } from '@/lib/auth';
import { DEFAULT_SETTINGS_PATH } from '@/lib/settings';

export const Route = createFileRoute('/_app/settings/admin')({ component: AdminSettings });

/**
 * Admin pages open once the session says this account is an admin. A failed refetch keeps
 * the last session it had, so an admin stays put through a dropped connection; without any
 * session yet (offline from the start) the page says so rather than leaving. A refused
 * session is not a connection problem, and leaves.
 */
function AdminSettings() {
  const { data, error, isPending } = authClient.useSession();
  if (hasAdminRole(data?.user)) return <Outlet />;
  if (isPending) return null;
  if (error && !data && error.status !== 401)
    return (
      <p role="status" className="px-1 text-muted-foreground text-sm">
        Connect to the server to open the admin pages.
      </p>
    );
  return <Navigate to={DEFAULT_SETTINGS_PATH} replace />;
}
