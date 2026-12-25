import { DEFAULT_USER_SETTINGS } from '@dial/shared';

/**
 * Whether the user wants sounds: the one place that says so. Until their settings are read on the
 * device it is what they start with; the setting's own screen reads it from their row here.
 */
export const soundOn = (): boolean => DEFAULT_USER_SETTINGS.sound;
