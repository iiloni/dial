import { motionValue, useReducedMotion, useTransform } from 'motion/react';

/**
 * How far a pull that closes Settings has moved it (`Page`'s `onPull`). Its content, title and dock
 * share it, so the whole page moves without a transform around what is fixed. Bounce's.
 */
export const settingsDragY = motionValue(0);

export function useSettingsSwipeY() {
  const reducedMotion = useReducedMotion();
  return useTransform(() => (reducedMotion ? 0 : settingsDragY.get()));
}
