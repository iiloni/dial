import { z } from 'zod';

/**
 * The fixed lists of docs/data-model.md. The values are stored, so none is renamed or removed
 * without a migration, and a list that people pick from is in the order they see it.
 */

export const archetypeSchema = z.enum(['espresso', 'pour_over', 'immersion', 'stovetop', 'custom']);
export type Archetype = z.infer<typeof archetypeSchema>;

export const temperatureModeSchema = z.enum(['hot', 'iced']);
export type TemperatureMode = z.infer<typeof temperatureModeSchema>;

export const drinkStyleSchema = z.enum([
  'straight_espresso',
  'americano',
  'cortado',
  'flat_white',
  'cappuccino',
  'latte',
  'filter_black',
  'cold_brew',
  'custom',
]);
export type DrinkStyle = z.infer<typeof drinkStyleSchema>;

export const tasteBucketSchema = z.enum([
  'sour',
  'balanced',
  'bitter',
  'both_sour_bitter',
  'watery',
  'syrupy',
]);
export type TasteBucket = z.infer<typeof tasteBucketSchema>;

export const roastLevelSchema = z.enum(['light', 'medium_light', 'medium', 'medium_dark', 'dark']);
export type RoastLevel = z.infer<typeof roastLevelSchema>;

export const processSchema = z.enum([
  'washed',
  'natural',
  'honey',
  'anaerobic',
  'wet_hulled',
  'other',
]);
export type Process = z.infer<typeof processSchema>;

export const caffeineClassSchema = z.enum(['arabica', 'robusta', 'half_caf', 'decaf', 'custom']);
export type CaffeineClass = z.infer<typeof caffeineClassSchema>;

export const caffeineSourceSchema = z.enum(['brew', 'preset', 'custom']);
export type CaffeineSource = z.infer<typeof caffeineSourceSchema>;

export const bagStatusSchema = z.enum(['resting', 'active', 'frozen', 'finished']);
export type BagStatus = z.infer<typeof bagStatusSchema>;

export const scaleDirectionSchema = z.enum(['lower_is_finer', 'higher_is_finer']);
export type ScaleDirection = z.infer<typeof scaleDirectionSchema>;

export const burrEventTypeSchema = z.enum(['swap_burrs', 'adjust_zero']);
export type BurrEventType = z.infer<typeof burrEventTypeSchema>;

/** How a user runs the app: `userSettings.mode`. */
export const modeSchema = z.enum(['guided', 'streamlined']);
export type Mode = z.infer<typeof modeSchema>;

export const tempUnitSchema = z.enum(['c', 'f']);
export type TempUnit = z.infer<typeof tempUnitSchema>;
