import { Monitor, Moon, Sun } from 'lucide-react';
import { SegmentedChoice } from '@/components/SegmentedChoice/SegmentedChoice';
import { SettingsSection } from '@/components/SettingsSection/SettingsSection';
import { type ThemePreference, useThemePreference } from '@/lib/theme';

const THEMES = [
  { value: 'system', label: 'System', icon: Monitor },
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
] as const satisfies ReadonlyArray<{ value: ThemePreference; label: string; icon: unknown }>;

/** How the app looks on this device. */
export function AppearanceSettings() {
  const [theme, setTheme] = useThemePreference();
  return (
    <div className="flex flex-col gap-6">
      <SettingsSection title="Theme" description="Only on this device.">
        <SegmentedChoice flush legend="Theme" options={THEMES} value={theme} onChange={setTheme} />
      </SettingsSection>
    </div>
  );
}
