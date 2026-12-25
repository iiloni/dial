import { Capacitor } from '@capacitor/core';
import { z } from 'zod';
import { readPreference, usePersistentState } from './storage';

const HAPTICS_KEY = 'dial-haptics';
const hapticsSchema = z.boolean();

/** Whether this device may vibrate: its own choice, which does not sync. */
export const hapticsOn = () => readPreference(HAPTICS_KEY, hapticsSchema, true);
export const useHapticsPreference = () => usePersistentState(HAPTICS_KEY, hapticsSchema, true);

/**
 * Whether there is anything to turn off. Desktop browsers have `vibrate` too, and nothing that
 * moves; Safari has neither.
 */
export const canVibrate = () =>
  Capacitor.isNativePlatform() ||
  ('vibrate' in navigator && window.matchMedia('(pointer: coarse)').matches);
