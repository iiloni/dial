import type { ScaleDirection } from '../lists';
import { fix6, roundTo } from './rounding';

/** The four `scale…` fields of a grinder. */
export type GrinderScale = {
  scaleMin: number;
  scaleMax: number;
  scaleStep: number;
  scaleDirection: ScaleDirection;
};

/** The nearest setting the grinder has (docs/algorithms.md, "Snapping to a grinder"). */
export function snap(value: number, { scaleMin, scaleMax, scaleStep }: GrinderScale) {
  const last = Math.floor(fix6((scaleMax - scaleMin) / scaleStep));
  const step = roundTo((value - scaleMin) / scaleStep, 0);
  return roundTo(scaleMin + Math.min(Math.max(step, 0), last) * scaleStep, 2);
}

export type GrindWay = 'finer' | 'coarser';

/** Which way and how many steps it is from one setting to another, or null when it is the same. */
export function turnBetween(from: number, to: number, grinder: GrinderScale) {
  if (to === from) return null;
  const finer = to > from === (grinder.scaleDirection === 'higher_is_finer');
  const steps = Math.max(1, roundTo(Math.abs(to - from) / grinder.scaleStep, 0));
  return { way: finer ? ('finer' as const) : ('coarser' as const), steps };
}

/** The setting `steps` finer or coarser, or null when the scale has none further that way. */
export function turnGrind(from: number, way: GrindWay, steps: number, grinder: GrinderScale) {
  const up = (way === 'finer') === (grinder.scaleDirection === 'higher_is_finer');
  const to = snap(from + (up ? steps : -steps) * grinder.scaleStep, grinder);
  return (up ? to > from : to < from) ? to : null;
}
