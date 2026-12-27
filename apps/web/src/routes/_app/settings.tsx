import { createFileRoute, Outlet, useChildMatches } from '@tanstack/react-router';
import { Page } from '@/components/Page/Page';
import { SettingsLayout } from '@/components/SettingsLayout/SettingsLayout';
import { useLayoutMode } from '@/lib/layout';
import { usePageBack } from '@/lib/pageBack';
import { settingsPageFor, useAdminAccess } from '@/lib/settings';

export const Route = createFileRoute('/_app/settings')({ component: SettingsPage });

function SettingsPage() {
  // The destination's, before the outgoing page's snapshot is taken.
  const page = useChildMatches({
    select: (matches) => settingsPageFor(matches.at(-1)?.pathname ?? ''),
  });
  const admin = useAdminAccess();
  const { side } = useLayoutMode();
  const goBack = usePageBack();
  // An admin page opened before the server confirms the role is not listed, so it is not shown
  // as the open one either.
  const current = page?.section === 'Admin' && !admin ? null : page;
  return (
    <Page
      title={side ? 'Settings' : (current?.label ?? 'Settings')}
      wide={side}
      // Where the dock has Back, a pull leaves Settings as it does.
      onPull={side ? undefined : goBack}
    >
      <SettingsLayout current={current} wide={side} admin={admin}>
        <Outlet />
      </SettingsLayout>
    </Page>
  );
}
