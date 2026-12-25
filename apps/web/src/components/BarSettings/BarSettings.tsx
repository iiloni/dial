import { deviceTimeZone, TEMP_UNIT_LABELS, type TempUnit } from '@dial/shared';
import { useState } from 'react';
import { ManagementSurface } from '@/components/ManagementSurface/ManagementSurface';
import { SegmentedChoice } from '@/components/SegmentedChoice/SegmentedChoice';
import { SettingsRow, SettingsSection } from '@/components/SettingsSection/SettingsSection';
import { Button } from '@/components/ui/button';
import { setBarTimeZone, useBar } from '@/lib/bars';
import { haptics } from '@/lib/haptics';
import { MODES } from '@/lib/modes';
import { useAwaitingSync } from '@/lib/syncStatus';
import { updateUserSettings, useMode, useUserSettings } from '@/lib/userSettings';
import { CurrencyPicker, TimeZonePicker } from './pickers';

const UNITS = (['c', 'f'] as const satisfies readonly TempUnit[]).map((value) => ({
  value,
  label: TEMP_UNIT_LABELS[value],
}));

/** The Bar page of Settings: how Dial works, its units, and the zone its dates are read in. */
export function BarSettings() {
  const { bar, isLoading } = useBar();
  const settings = useUserSettings();
  const isBarAwaited = useAwaitingSync(isLoading, bar ? 1 : 0);
  if (settings.isAwaited || isBarAwaited) return null;
  return (
    <div className="flex flex-col gap-6">
      <ModeSetting />
      <SettingsSection title="Units">
        <SettingsRow label="Temperature">
          <SegmentedChoice
            legend="Temperature"
            options={UNITS}
            value={settings.tempUnit}
            onChange={(tempUnit) => updateUserSettings({ tempUnit })}
            className="w-32 shrink-0"
          />
        </SettingsRow>
        <Currency value={settings.currency} />
      </SettingsSection>
      <TimeZone bar={bar} />
    </div>
  );
}

function ModeSetting() {
  const mode = useMode();
  return (
    <SettingsSection
      title="Mode"
      description={`${MODES.find(({ value }) => value === mode)?.description} Switching only shows or hides things. Nothing is lost.`}
    >
      <SegmentedChoice
        flush
        legend="Mode"
        options={MODES}
        value={mode}
        onChange={(mode) => updateUserSettings({ mode })}
      />
    </SettingsSection>
  );
}

function Currency({ value }: { value: string }) {
  const [open, setOpen] = useState(false);
  return (
    <SettingsRow label="Currency" description="For new bags">
      <Button
        variant="outline"
        aria-label={`Change currency, ${value}`}
        onClick={() => setOpen(true)}
      >
        {value}
      </Button>
      <ManagementSurface open={open} title="Currency" onClose={() => setOpen(false)}>
        <CurrencyPicker
          value={value}
          onChange={(currency) => {
            setOpen(false);
            if (currency !== value) updateUserSettings({ currency });
          }}
        />
      </ManagementSurface>
    </SettingsRow>
  );
}

function TimeZone({ bar }: { bar: ReturnType<typeof useBar>['bar'] }) {
  const [open, setOpen] = useState(false);
  const here = deviceTimeZone();
  return (
    <SettingsSection
      title="Time zone"
      description="The age of a coffee and the caffeine of a day are counted in it."
    >
      {bar ? (
        <SettingsRow label={bar.timeZone}>
          <Button variant="outline" aria-label="Change time zone" onClick={() => setOpen(true)}>
            Change
          </Button>
          <ManagementSurface open={open} title="Time zone" onClose={() => setOpen(false)}>
            <TimeZonePicker
              value={bar.timeZone}
              onChange={(zone) => {
                setOpen(false);
                if (zone !== bar.timeZone) setBarTimeZone(bar.id, zone);
              }}
            />
          </ManagementSurface>
        </SettingsRow>
      ) : (
        <SettingsRow
          roomy
          label="Not on this device yet"
          description="It shows here once Dial has reached your server."
        />
      )}
      {bar && here !== null && here !== bar.timeZone && (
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
