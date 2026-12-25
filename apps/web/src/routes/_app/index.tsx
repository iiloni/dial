import { createFileRoute, Link } from '@tanstack/react-router';
import { AccountSwitcher } from '@/components/AccountSwitcher/AccountSwitcher';
import { BarTimeZone } from '@/components/BarTimeZone/BarTimeZone';
import { BrandLockup } from '@/components/BrandLockup/BrandLockup';
import { ServerStatus } from '@/components/ServerStatus/ServerStatus';
import { SyncIndicator } from '@/components/SyncIndicator/SyncIndicator';
import { Button } from '@/components/ui/button';
import { hasAdminRole } from '@/lib/admin';
import { authClient } from '@/lib/auth';

export const Route = createFileRoute('/_app/')({ component: StartPage });

/** Stands in for the app's pages until the first of them is built. */
function StartPage() {
  const { data } = authClient.useSession();
  return (
    <div className="flex min-h-dvh flex-col pt-[calc(var(--safe-top)+0.5rem)] pr-[calc(var(--safe-right)+0.75rem)] pb-[calc(var(--safe-bottom)+1rem)] pl-[calc(var(--safe-left)+0.75rem)]">
      <header className="flex min-h-11 items-center justify-end gap-3">
        <SyncIndicator />
        <AccountSwitcher />
      </header>
      <main className="flex flex-1 flex-col items-center justify-center gap-6 text-center">
        <BrandLockup />
        <ServerStatus />
        <BarTimeZone />
        {hasAdminRole(data?.user) && (
          <Button asChild variant="secondary">
            <Link to="/settings/admin/users">Users and invites</Link>
          </Button>
        )}
      </main>
    </div>
  );
}
