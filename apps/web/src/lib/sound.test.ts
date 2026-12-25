import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  native: false,
  ringer: vi.fn(async () => ({ silent: false })),
}));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => mocks.native },
  registerPlugin: () => ({ get: mocks.ringer }),
}));

/** An audio parameter that records what was scheduled on it. */
class Param {
  value = 0;
  events: [string, number, number][] = [];
  setValueAtTime(value: number, time: number) {
    this.events.push(['set', value, time]);
  }
  linearRampToValueAtTime(value: number, time: number) {
    this.events.push(['linear', value, time]);
  }
  exponentialRampToValueAtTime(value: number, time: number) {
    this.events.push(['exponential', value, time]);
  }
}

class Node {
  connected: unknown[] = [];
  connect<T>(node: T) {
    this.connected.push(node);
    return node;
  }
  disconnect = vi.fn();
}

class Oscillator extends Node {
  type = '';
  frequency = new Param();
  onended: (() => void) | null = null;
  started: number | null = null;
  stopped: number | null = null;
  start(time: number) {
    this.started = time;
  }
  stop(time: number) {
    this.stopped = time;
  }
}

/** A buffer of noise played once: the knock. */
class Source extends Oscillator {
  buffer: unknown = null;
}

class Gain extends Node {
  gain = new Param();
}

class Filter extends Node {
  type = '';
  frequency = new Param();
  Q = new Param();
}

let contexts: FakeContext[] = [];
let resume: () => Promise<void>;

class FakeContext {
  state: 'running' | 'suspended' | 'closed' = 'suspended';
  currentTime = 1;
  sampleRate = 48_000;
  destination = new Node();
  oscillators: Oscillator[] = [];
  sources: Source[] = [];
  gains: Gain[] = [];
  filters: Filter[] = [];
  options: unknown;
  constructor(options: unknown) {
    this.options = options;
    contexts.push(this);
  }
  private listeners = new Set<() => void>();
  addEventListener(_type: string, listener: () => void) {
    this.listeners.add(listener);
  }
  removeEventListener(_type: string, listener: () => void) {
    this.listeners.delete(listener);
  }
  resume = vi.fn(async () => {
    await resume();
    this.state = 'running';
    for (const listener of this.listeners) listener();
  });
  suspend = vi.fn(async () => {
    this.state = 'suspended';
  });
  createOscillator() {
    const node = new Oscillator();
    this.oscillators.push(node);
    return node;
  }
  createBuffer(_channels: number, length: number) {
    const samples = new Float32Array(length);
    return { getChannelData: () => samples };
  }
  createBufferSource() {
    const node = new Source();
    this.sources.push(node);
    return node;
  }
  createGain() {
    const node = new Gain();
    this.gains.push(node);
    return node;
  }
  createBiquadFilter() {
    const node = new Filter();
    this.filters.push(node);
    return node;
  }
}

async function load({ native = false, Context = FakeContext as unknown } = {}) {
  mocks.native = native;
  vi.resetModules();
  vi.stubGlobal('AudioContext', Context);
  return import('./sound');
}

/** Where a tone's pitch starts and where it slides to, if it slides. */
const pitch = (oscillator: Oscillator | undefined) =>
  oscillator?.frequency.events.map(([, value]) => value) ?? [];

/** Lets the queued promises of a play settle. */
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  contexts = [];
  resume = async () => {};
  mocks.ringer.mockReset();
  mocks.ringer.mockResolvedValue({ silent: false });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The loudest a gain is ever set to. */
const peak = (gain: Gain) => Math.max(...gain.gain.events.map(([, value]) => value));
/** Each tone's fundamental: a tone has three harmonics, the fundamental first. */
const fundamentals = (context: FakeContext) => context.oscillators.filter((_, i) => i % 3 === 0);
const only = () => {
  expect(contexts).toHaveLength(1);
  return contexts[0] as FakeContext;
};

it('makes no audio at all while the user has sound off', async () => {
  const { playSound } = await load();
  playSound('start', false);
  await settle();
  expect(contexts).toEqual([]);
});

it('gives each cue a soft sound of its own, all from one context', async () => {
  const { playSound } = await load();
  const heard: number[][] = [];
  for (const cue of ['start', 'split', 'pause', 'reached'] as const) {
    const before = contexts[0] ? fundamentals(contexts[0]).length : 0;
    playSound(cue, true);
    await settle();
    heard.push(fundamentals(only()).slice(before).flatMap(pitch));
  }
  expect(new Set(heard.map(String)).size).toBe(4);
  const [start = [], , pause = [], reached] = heard;
  // Up as it starts and down as it stops; two notes for the one that nobody tapped for.
  expect(start.at(-1)).toBeGreaterThan(start[0] as number);
  expect(pause.at(-1)).toBeLessThan(pause[0] as number);
  expect(reached).toHaveLength(2);
  expect(Math.max(...only().gains.map(peak))).toBeLessThan(0.1);
});

it('lets go of what has rung, and of the audio once idle', async () => {
  const { playSound } = await load();
  playSound('pause', true);
  await settle();
  const context = only();
  for (const source of [...context.oscillators, ...context.sources]) source.onended?.();
  for (const node of [
    ...context.oscillators,
    ...context.sources,
    ...context.gains,
    ...context.filters,
  ])
    expect(node.disconnect).toHaveBeenCalled();
  expect(context.suspend).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(3000);
  expect(context.suspend).toHaveBeenCalled();
  playSound('start', true);
  await settle();
  expect(context.resume).toHaveBeenCalledTimes(2);
});

it('keeps the audio from the start of a shot until its cue at 25 s, which has no tap', async () => {
  const { playSound } = await load();
  playSound('start', true);
  await vi.advanceTimersByTimeAsync(8000);
  playSound('split', true);
  await vi.advanceTimersByTimeAsync(17_000);
  expect(only().suspend).not.toHaveBeenCalled();
  resume = () => Promise.reject(new Error('Needs a tap'));
  playSound('reached', true);
  await settle();
  expect(fundamentals(only())).toHaveLength(4);
});

it('plays a cue asked for as the finger lands once it lifts, which lets audio start', async () => {
  const { playSound, allowSound } = await load();
  resume = () => Promise.reject(new Error('Needs a gesture'));
  playSound('start', true);
  await vi.advanceTimersByTimeAsync(90);
  expect(only().oscillators).toEqual([]);
  resume = async () => {};
  allowSound();
  await settle();
  expect(fundamentals(only())).toHaveLength(1);
});

it('drops a sound that could only start long after its tap', async () => {
  const { playSound } = await load();
  resume = () => new Promise((resolve) => setTimeout(resolve, 1000));
  playSound('start', true);
  await vi.advanceTimersByTimeAsync(1000);
  expect(only().oscillators).toEqual([]);
});

it('stays quiet, and never throws, where audio is missing or refused', async () => {
  let { playSound } = await load({ Context: null });
  expect(() => playSound('start', true)).not.toThrow();
  ({ playSound } = await load({
    Context: class {
      constructor() {
        throw new Error('Not allowed');
      }
    },
  }));
  expect(() => playSound('start', true)).not.toThrow();
});

it('asks the Android app, and stays quiet on silent or vibrate', async () => {
  const { playSound } = await load({ native: true });
  mocks.ringer.mockResolvedValueOnce({ silent: true });
  playSound('start', true);
  await settle();
  expect(only().oscillators).toEqual([]);
  // An app without the plugin yet plays.
  mocks.ringer.mockRejectedValueOnce(new Error('Unimplemented'));
  playSound('start', true);
  await settle();
  expect(fundamentals(only())).toHaveLength(1);
});
