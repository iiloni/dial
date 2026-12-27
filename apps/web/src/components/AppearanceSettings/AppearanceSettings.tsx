import { Monitor, Moon, Sun } from 'lucide-react';
import { AppIconPicker } from '@/components/AppIconPicker/AppIconPicker';
import { SegmentedChoice } from '@/components/SegmentedChoice/SegmentedChoice';
import { SettingsRow, SettingsSection } from '@/components/SettingsSection/SettingsSection';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { type ClockPreference, useClockPreference } from '@/lib/clock';
import { haptics } from '@/lib/haptics';
import { canVibrate, useHapticsPreference } from '@/lib/hapticsSetting';
import { useMedia } from '@/lib/media';
import { shortcutsHelp } from '@/lib/shortcuts';
import { playSound } from '@/lib/sound';
import { type ThemePreference, useThemePreference } from '@/lib/theme';
import { updateUserSettings, useUserSettings } from '@/lib/userSettings';

const THEMES = [
  { value: 'system', label: 'System', icon: Monitor },
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
] as const satisfies ReadonlyArray<{ value: ThemePreference; label: string; icon: unknown }>;

const CLOCKS = [
  { value: 'auto', label: 'Automatic' },
  { value: '12', label: '12 hour' },
  { value: '24', label: '24 hour' },
] as const satisfies ReadonlyArray<{ value: ClockPreference; label: string }>;

/** How the app looks, sounds and feels. */
export function AppearanceSettings() {
  const [theme, setTheme] = useThemePreference();
  const [clock, setClock] = useClockPreference();
  // What a computer has. A phone's page has no use for the row, and `?` works wherever there are keys.
  const hasMouse = useMedia('(any-hover: hover) and (any-pointer: fine)');
  return (
    <div className="flex flex-col gap-6">
      <SettingsSection title="Theme" description="Only on this device.">
        <SegmentedChoice flush legend="Theme" options={THEMES} value={theme} onChange={setTheme} />
      </SettingsSection>
      <AppIconPicker />
      <SettingsSection title="Feedback">
        <Sound />
        {canVibrate() && <Haptics />}
      </SettingsSection>
      <SettingsSection
        title="Time format"
        description="Only on this device. Automatic writes times as this device's language does."
      >
        <SegmentedChoice
          flush
          legend="Time format"
          options={CLOCKS}
          value={clock}
          onChange={setClock}
          // "Automatic" is one word: its text grows only as far as a third of a phone has room.
          className="*:data-segment:text-[calc(min(0.875rem*var(--text-zoom),1.25rem)/var(--text-zoom))]"
        />
      </SettingsSection>
      {hasMouse && (
        <SettingsSection title="Keyboard">
          <SettingsRow label="Shortcuts" description="Or press ? on any page">
            <Button
              variant="outline"
              aria-label="Show keyboard shortcuts"
              onClick={() => shortcutsHelp.set(true)}
            >
              Show
            </Button>
          </SettingsRow>
        </SettingsSection>
      )}
    </div>
  );
}

function Sound() {
  const { sound, isAwaited } = useUserSettings();
  return (
    <SettingsRow roomy label="Sound" description="From the brew timer, on all your devices.">
      <Switch
        aria-label="Sound"
        checked={sound}
        disabled={isAwaited}
        onCheckedChange={(on) => {
          haptics.toggle();
          updateUserSettings({ sound: on });
          // What was just turned on. The click also lets the browser start its audio.
          playSound('start', on);
        }}
      />
    </SettingsRow>
  );
}

function Haptics() {
  const [on, setOn] = useHapticsPreference();
  return (
    <SettingsRow roomy label="Haptics" description="Vibrations, only on this device.">
      <Switch
        aria-label="Haptics"
        checked={on}
        onCheckedChange={(next) => {
          setOn(next);
          // Felt when turned on, and quiet when turned off.
          haptics.toggle();
        }}
      />
    </SettingsRow>
  );
}
