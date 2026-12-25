import { deviceTimeZone } from '@dial/shared';
import { SettingsRow, SettingsSection } from '@/components/SettingsSection/SettingsSection';
import { Button } from '@/components/ui/button';
import { setBarTimeZone, useBar } from '@/lib/bars';
import { haptics } from '@/lib/haptics';

/** The Bar page of Settings: the zone its dates are read in, and the device's own if another. */
export function BarSettings() {
  const { bar } = useBar();
  if (!bar) return null;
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
