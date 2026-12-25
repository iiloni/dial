import { roundTo } from './engine/rounding';
import type { TempUnit } from './lists';

// Temperatures are stored in °C, to 1 decimal, and shown in the user's unit. A whole °F becomes
// °C and back without changing, though the °C it is stored as is rounded.

export const TEMP_UNIT_LABELS: Record<TempUnit, string> = { c: '°C', f: '°F' };

/** A stored temperature in a unit, to 1 decimal in °C and whole in °F. */
export const fromCelsius = (celsius: number, unit: TempUnit) =>
  unit === 'c' ? roundTo(celsius, 1) : roundTo(celsius * 1.8 + 32, 0);

/** What to store for a temperature given in a unit. */
export const toCelsius = (value: number, unit: TempUnit) =>
  roundTo(unit === 'c' ? value : (value - 32) / 1.8, 1);
