import {
  CircleUser,
  Coffee,
  DatabaseBackup,
  Download,
  type LucideIcon,
  MoonStar,
  Palette,
  Trash2,
  Users,
} from 'lucide-react';
import { hasAdminRole } from './admin';
import { authClient } from './auth';
import { trimPath } from './dockState';

/**
 * Whether the server says this account is an admin: false until it answers. A failed
 * refetch keeps the session it last had, so an admin's pages stay listed through it.
 */
export function useAdminAccess() {
  const { data } = authClient.useSession();
  return hasAdminRole(data?.user);
}

/**
 * The pages of Settings, in the order they are listed. Each has a route file under
 * `routes/_app/settings/`.
 */
export const SETTINGS_PAGES = [
  { path: '/settings/bar', label: 'Bar', icon: Coffee, section: 'You' },
  { path: '/settings/caffeine', label: 'Caffeine', icon: MoonStar, section: 'You' },
  { path: '/settings/appearance', label: 'Appearance', icon: Palette, section: 'You' },
  { path: '/settings/trash', label: 'Trash', icon: Trash2, section: 'You' },
  { path: '/settings/account', label: 'Account', icon: CircleUser, section: 'You' },
  { path: '/settings/update', label: 'Update', icon: Download, section: 'You' },
  { path: '/settings/admin/users', label: 'Users', icon: Users, section: 'Admin' },
  { path: '/settings/admin/backups', label: 'Backups', icon: DatabaseBackup, section: 'Admin' },
] as const satisfies ReadonlyArray<{
  path: string;
  label: string;
  icon: LucideIcon;
  section: 'You' | 'Admin';
}>;

export type SettingsPage = (typeof SETTINGS_PAGES)[number];

/** Where Settings opens, and where a page this account cannot open sends it. */
export const DEFAULT_SETTINGS_PATH = SETTINGS_PAGES[0].path;
export type SettingsPath = SettingsPage['path'];

/** The pages under their section names; the admin's only for an admin. */
export function settingsSectionsFor(admin: boolean) {
  return (['You', 'Admin'] as const)
    .filter((section) => section !== 'Admin' || admin)
    .map((label) => ({ label, pages: SETTINGS_PAGES.filter((page) => page.section === label) }));
}

export function isSettingsPath(pathname: string) {
  return pathname === '/settings' || pathname.startsWith('/settings/');
}

export function settingsPageFor(pathname: string): SettingsPage | null {
  const path = trimPath(pathname);
  return SETTINGS_PAGES.find((page) => page.path === path) ?? null;
}
