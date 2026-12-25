import { Capacitor, registerPlugin } from '@capacitor/core';

/** What the brew timer just did, each with its own sound. Bounce's `lib/sound.ts`, with Dial's. */
export type Cue = 'start' | 'split' | 'pause' | 'reached';

/** A pitch's path as it rings: seconds after the strike, and the multiple of its pitch by then. */
type Sweep = readonly (readonly [number, number])[];

/** A tone that sweeps in pitch, or a knock of band-passed noise: a mallet on wood. */
type Voice =
  | { kind: 'tone'; at: number; pitch: number; gain: number; decay: number; sweep: Sweep }
  | { kind: 'knock'; at: number; gain: number; decay: number };

interface Sound {
  /** Brightness above this is taken off. */
  cutoff: number;
  voices: Voice[];
}

const C5 = 523;
const G5 = 784;
const E5 = 659;

/** A tone's harmonics: each one's multiple of the pitch, and its share of the peak and the decay. */
const PARTIALS = [
  [1, 1, 1],
  [2, 0.1, 0.4],
  [3, 0.03, 0.2],
] as const;

const RISE: Sweep = [
  [0, 1],
  [0.06, 1.12],
];
const LEVEL: Sweep = [[0, 1]];
const FALL: Sweep = [
  [0, 1],
  [0.12, 0.67],
];

/** Where the knock's noise rings: a woody band, rather than a bright tick. */
const KNOCK_HZ = 1800;
const KNOCK_Q = 1.5;

const tone = (
  at: number,
  pitch: number,
  gain: number,
  decay: number,
  sweep: Sweep = LEVEL,
): Voice => ({ kind: 'tone', at, pitch, gain, decay, sweep });
const knock = (at: number, gain: number): Voice => ({ kind: 'knock', at, gain, decay: 0.018 });

/** Soft: peak gains stay under a tenth of full scale. */
const CUES: Record<Cue, Sound> = {
  start: { cutoff: 6000, voices: [tone(0, C5, 0.08, 0.2, RISE), knock(0, 0.08)] },
  // The lightest: a tick over a running shot.
  split: { cutoff: 6000, voices: [tone(0, G5, 0.05, 0.12), knock(0, 0.06)] },
  // The start's tone, falling a fifth.
  pause: { cutoff: 3500, voices: [tone(0, C5, 0.08, 0.24, FALL), knock(0, 0.06)] },
  // The only one nobody tapped for, so two clear notes and no knock.
  reached: { cutoff: 6000, voices: [tone(0, E5, 0.08, 0.35), tone(0.16, G5, 0.09, 0.5)] },
};

/** A sound that could not start this soon after its tap would land on something else. */
const LATE_MS = 250;
/** The device's audio output is let go this long after the last sound. */
const IDLE_MS = 3000;
/** Long enough for a shot to reach its cue: nobody taps then, and iOS starts audio only for a tap. */
const START_IDLE_MS = 30_000;

// A local plugin in the Android project (RingerModePlugin.java). The WebView plays at media
// volume, which a phone's silent and vibrate modes leave on.
const RingerMode = registerPlugin<{ get(): Promise<{ silent: boolean }> }>('RingerMode');

const native = Capacitor.isNativePlatform();

let context: AudioContext | null = null;
let noise: { of: AudioContext; buffer: AudioBuffer } | null = null;
let idle: ReturnType<typeof setTimeout> | undefined;
/** Until when the audio is kept, by `performance.now()`. */
let keptUntil = 0;

function audio(): AudioContext | null {
  if (context && context.state !== 'closed') return context;
  const Context =
    globalThis.AudioContext ??
    (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Context) return null;
  // Safari mixes an ambient session with other audio and keeps it quiet in silent mode.
  const session = (navigator as { audioSession?: { type: string } }).audioSession;
  if (session) session.type = 'ambient';
  context = new Context({ latencyHint: 'interactive' });
  return context;
}

/** Whether the phone is on silent or vibrate, where the platform says. */
async function silenced() {
  if (!native) return false;
  return RingerMode.get().then(
    ({ silent }) => silent,
    () => false,
  );
}

/** A short buffer of white noise, made once for each audio context. */
function noiseOf(audio: AudioContext) {
  if (noise?.of !== audio) {
    const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * 0.05), audio.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i += 1) samples[i] = Math.random() * 2 - 1;
    noise = { of: audio, buffer };
  }
  return noise.buffer;
}

function strike(audio: AudioContext, { cutoff, voices }: Sound) {
  const start = audio.currentTime + 0.005;
  const filter = audio.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = cutoff;
  filter.connect(audio.destination);
  let ringing = 0;
  function ring(source: AudioScheduledSourceNode, nodes: AudioNode[], at: number, end: number) {
    ringing += 1;
    source.onended = () => {
      for (const node of [source, ...nodes]) node.disconnect();
      ringing -= 1;
      if (ringing === 0) filter.disconnect();
    };
    source.start(at);
    source.stop(end + 0.02);
  }
  for (const voice of voices) {
    const at = start + voice.at;
    const end = at + voice.decay;
    if (voice.kind === 'knock') {
      const source = audio.createBufferSource();
      source.buffer = noiseOf(audio);
      const band = audio.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = KNOCK_HZ;
      band.Q.value = KNOCK_Q;
      const envelope = audio.createGain();
      envelope.gain.setValueAtTime(voice.gain, at);
      envelope.gain.exponentialRampToValueAtTime(0.0001, end);
      source.connect(band).connect(envelope).connect(filter);
      ring(source, [band, envelope], at, end);
      continue;
    }
    for (const [ratio, share, decayShare] of PARTIALS) {
      const pitch = voice.pitch * ratio;
      const fades = at + voice.decay * decayShare;
      const oscillator = audio.createOscillator();
      oscillator.type = 'sine';
      const [[, from = 1] = [], ...path] = voice.sweep;
      oscillator.frequency.setValueAtTime(pitch * from, at);
      for (const [after, multiple] of path)
        oscillator.frequency.exponentialRampToValueAtTime(pitch * multiple, at + after);
      const envelope = audio.createGain();
      // A few milliseconds of attack, so the tone has no click of its own: the knock is the strike.
      envelope.gain.setValueAtTime(0.0001, at);
      envelope.gain.linearRampToValueAtTime(voice.gain * share, at + 0.003);
      envelope.gain.exponentialRampToValueAtTime(0.0001, fades);
      oscillator.connect(envelope).connect(filter);
      ring(oscillator, [envelope], at, fades);
    }
  }
}

/** Lets go of the audio `after` this long, or later if a cue before this one asked for more. */
function letGoSoon(audio: AudioContext, after: number) {
  clearTimeout(idle);
  keptUntil = Math.max(keptUntil, performance.now() + after);
  idle = setTimeout(() => {
    if (audio.state === 'running') void audio.suspend().catch(() => {});
  }, keptUntil - performance.now());
}

/** Resolves once the audio runs, whoever got it to. */
function running(audio: AudioContext) {
  if (audio.state === 'running') return Promise.resolve();
  return new Promise<void>((resolve) => {
    const check = () => {
      if (audio.state !== 'running') return;
      audio.removeEventListener('statechange', check);
      resolve();
    };
    audio.addEventListener('statechange', check);
    void audio.resume().then(check, () => {});
  });
}

/**
 * Plays a cue's short, synthesized sound, unless `enabled` is false: the user's Sound setting.
 * Nothing here throws or waits: a browser without audio, or one that refuses it, is simply quiet.
 */
export function playSound(cue: Cue, enabled: boolean) {
  if (!enabled) return;
  try {
    const target = audio();
    if (!target) return;
    const asked = performance.now();
    letGoSoon(target, cue === 'start' ? START_IDLE_MS : IDLE_MS);
    void Promise.all([running(target), silenced()])
      .then(([, silent]) => {
        if (silent || performance.now() - asked > LATE_MS) return;
        strike(target, CUES[cue]);
      })
      .catch(() => {});
  } catch {
    // Feedback is polish: audio that fails must not stop what the tap did.
  }
}

/**
 * Lets a sound that a touch asked for begin. Browsers start audio as a finger lifts, not as it
 * lands, and the timer acts as it lands. Call it from the `click` or `pointerup` of that press.
 */
export function allowSound() {
  if (context && context.state !== 'running' && context.state !== 'closed')
    void context.resume().catch(() => {});
}
