import { deviceTimeZone } from '@dial/shared';
import { CloudOff } from 'lucide-react';
import { EmptyState } from '@/components/EmptyState/EmptyState';
import { SettingsRow, SettingsSection } from '@/components/SettingsSection/SettingsSection';
import { Button } from '@/components/ui/button';
import { setBarTimeZone, useBar } from '@/lib/bars';
import { haptics } from '@/lib/haptics';
import { useAwaitingSync } from '@/lib/syncStatus';

/** The Bar page of Settings: the zone its dates are read in, and the device's own if another. */
export function BarSettings() {
  const { bar, isLoading } = useBar();
  const isAwaiting = useAwaitingSync(isLoading, bar ? 1 : 0);
  if (!bar)
    return isAwaiting ? null : (
      <EmptyState icon={CloudOff} title="Not on this device yet">
        Your bar shows here once Dial has reached your server.
      </EmptyState>
    );
  const here = deviceTimeZone();
  return (
    <SettingsSection
      title="Time zone"
      description="The age of a coffee and the caffeine of a day are counted in it."
    >
      <SettingsRow label={bar.timeZone} />
      {here !== null && here !== bar.timeZone && (
        <SettingsRow label="This device" description={here}>
          <Button
            variant="outline"
            aria-label={`Use ${here}`}
            onClick={() => {
              haptics.selection();
              setBarTimeZone(bar.id, here);
            }}
          >
            Use
          </Button>
        </SettingsRow>
      )}
    </SettingsSection>
  );
}
