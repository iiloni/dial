import { haptics } from './haptics';
import { type Cue, playSound } from './sound';
import { soundOn } from './soundSetting';

const HAPTICS: Record<Cue, () => void> = {
  start: haptics.toggle,
  split: haptics.selection,
  pause: haptics.toggle,
  reached: haptics.success,
};

/** The haptic and the sound of one of the brew timer's cues (docs/spec.md, "Brew timer"). */
export function feel(cue: Cue) {
  HAPTICS[cue]();
  playSound(cue, soundOn());
}
