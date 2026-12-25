import { createFileRoute, Link, Navigate, Outlet } from '@tanstack/react-router';
import { ChevronLeft } from 'lucide-react';
import { type ReactNode, useEffect } from 'react';
import { AccountSwitcher } from '@/components/AccountSwitcher/AccountSwitcher';
import { IconButton } from '@/components/IconButton/IconButton';
import { hasAdminRole } from '@/lib/admin';
import { authClient, endExpiredSession, hasSessionEnded } from '@/lib/auth';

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
  if (hasAdminRole(data?.user))
    return (
      <AdminPage>
        <Outlet />
      </AdminPage>
    );
  if (isPending || ended) return null;
  if (error && !data && error.status !== 401)
    return (
      <AdminPage>
        <p role="status" className="px-1 text-muted-foreground text-sm">
          Connect to the server to open the admin pages.
        </p>
      </AdminPage>
    );
  return <Navigate to="/" replace />;
}

function AdminPage({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 pt-[calc(var(--safe-top)+0.5rem)] pr-[calc(var(--safe-right)+0.75rem)] pb-[calc(var(--safe-bottom)+2rem)] pl-[calc(var(--safe-left)+0.75rem)]">
      <header className="flex min-h-11 items-center gap-1">
        <IconButton label="Back to the start page" tooltipSide="bottom" asChild>
          <Link to="/">
            <ChevronLeft className="size-5" />
          </Link>
        </IconButton>
        <h1 className="flex-1 font-display font-semibold text-2xl tracking-tight">Users</h1>
        <AccountSwitcher />
      </header>
      <main>{children}</main>
    </div>
  );
}
