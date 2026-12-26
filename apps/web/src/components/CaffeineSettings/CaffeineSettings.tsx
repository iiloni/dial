import { SettingsRow, SettingsSection } from '@/components/SettingsSection/SettingsSection';
import { Stepper } from '@/components/Stepper/Stepper';
import { Input } from '@/components/ui/input';
import { useCanChangePresets } from '@/lib/caffeinePresets';
import { useSettledValue } from '@/lib/settledValue';
import { updateUserSettings, useUserSettings } from '@/lib/userSettings';
import { CaffeinePresets } from './CaffeinePresets';

/** The Caffeine page of Settings: what the caffeine of a day is counted with, and the presets. */
export function CaffeineSettings() {
  const settings = useUserSettings();
  const canChangePresets = useCanChangePresets();
  if (settings.isAwaited) return null;
  return (
    <div className="flex flex-col gap-6">
      <SettingsSection title="Your day">
        <NumberSetting
          label="Daily limit"
          description="The most you want in a day."
          unit="mg"
          step={10}
          max={2000}
          value={settings.caffeineDailyLimitMg}
          save={(caffeineDailyLimitMg) => updateUserSettings({ caffeineDailyLimitMg })}
        />
        <NumberSetting
          label="Half-life"
          description="How long your body takes to clear half of it. About 5 hours for most adults."
          unit="h"
          step={0.5}
          min={1}
          max={24}
          value={settings.caffeineHalfLifeHours}
          save={(caffeineHalfLifeHours) => updateUserSettings({ caffeineHalfLifeHours })}
        />
        <Bedtime value={settings.bedtime} />
        <NumberSetting
          label="Bedtime cutoff"
          description="The most still active when you go to bed."
          unit="mg"
          step={5}
          max={1000}
          value={settings.bedtimeCutoffMg}
          save={(bedtimeCutoffMg) => updateUserSettings({ bedtimeCutoffMg })}
        />
      </SettingsSection>
      {canChangePresets ? (
        <CaffeinePresets />
      ) : (
        <SettingsSection title="Presets">
          <SettingsRow
            roomy
            label="Not on this device yet"
            description="They show here once Dial has reached your server."
          />
        </SettingsSection>
      )}
    </div>
  );
}

function NumberSetting({
  label,
  description,
  value,
  save,
  ...stepper
}: {
  label: string;
  description: string;
  unit: string;
  step: number;
  min?: number;
  max: number;
  value: number;
  save: (value: number) => void;
}) {
  const [shown, change] = useSettledValue(value, save);
  return (
    <SettingsRow roomy label={label} description={description}>
      <Stepper
        {...stepper}
        label={label}
        value={shown}
        onChange={change}
        className="w-[calc(5.5rem+5.5rem*var(--text-zoom))] shrink-0"
      />
    </SettingsRow>
  );
}

function Bedtime({ value }: { value: string }) {
  const [shown, change] = useSettledValue(value, (bedtime) => updateUserSettings({ bedtime }));
  return (
    <SettingsRow roomy label="Bedtime">
      <Input
        type="time"
        aria-label="Bedtime"
        required
        value={shown}
        // Empty while it is cleared or half typed. There is always a bedtime, so that is not kept.
        onChange={(event) => event.target.value && change(event.target.value)}
        className="w-[calc(5.5rem+5.5rem*var(--text-zoom))] shrink-0 rounded-2xl text-center font-semibold tabular-nums md:text-base"
      />
    </SettingsRow>
  );
}
