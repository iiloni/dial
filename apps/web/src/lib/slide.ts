import { spring } from 'motion/react';
import { curves, springs } from './motion';
import { hasOwnChange, isOwnChange } from './ownChange';
import { type Place, planSlide } from './slidePlan';

/**
 * Moves a list from how it was drawn to how it is now (`SlidingList`). It is measured only after a
 * change of the user's own, so what sync brings and a scroll cost nothing. The browser runs the
 * movement by itself, from keyframes taken from the spring, which stays smooth while React works.
 */

type Seen = Place & { element: HTMLElement; left: number; width: number };
type Running = { animation: Animation; values: number[]; delay: number };

const FRAME_MS = 1000 / 60;
/** No spring here takes longer. */
const LONGEST_MS = 1200;
/** What leaves clears out before the rest has closed over it, as in `Collapse`. */
const LEAVE_MS = 160;
/** What arrives waits until the others have mostly made room for it. */
const ARRIVE_MS = 120;
/** A sheet that closes over the list is out of the way by then. */
const SHEET_MS = 140;

const running = new Map<HTMLElement, Running[]>();

const isStill = () =>
  typeof Element.prototype.animate !== 'function' ||
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Everything else that scrolls with the list: it moves too when the page gets shorter at its end. */
function around(root: HTMLElement) {
  const found: HTMLElement[] = [];
  for (let at = root; at.parentElement; at = at.parentElement) {
    if (at === document.body || at.matches('[data-page-content]')) break;
    if (at !== root && /auto|scroll/.test(getComputedStyle(at).overflowY)) break;
    for (const sibling of at.parentElement.children)
      if (sibling !== at && sibling instanceof HTMLElement) found.push(sibling);
  }
  return found;
}

const names = new WeakMap<Element, string>();
let named = 0;
/** What is around a list has no key of its own. */
function nameOf(element: Element) {
  const name = names.get(element) ?? `around ${++named}`;
  names.set(element, name);
  return name;
}

function look(root: HTMLElement) {
  const places = new Map<string, Seen>();
  const add = (element: HTMLElement, key: string, parent: string | null) => {
    const { top, bottom, left, width } = element.getBoundingClientRect();
    // One that is not displayed has no place.
    if (top === bottom || places.has(key)) return;
    places.set(key, { key, parent, top, bottom, left, width, card: null, element });
  };
  for (const element of around(root)) add(element, nameOf(element), null);
  for (const element of root.querySelectorAll<HTMLElement>('[data-slide]'))
    add(
      element,
      element.dataset.slide ?? '',
      element.parentElement?.closest<HTMLElement>('[data-slide]')?.dataset.slide ?? null,
    );
  for (const card of root.querySelectorAll<HTMLElement>('[data-slide-card]')) {
    const place = places.get(card.closest<HTMLElement>('[data-slide]')?.dataset.slide ?? '');
    if (place) place.card = card.getBoundingClientRect().height;
  }
  return places;
}

/** The list as it is drawn, movement included, before React changes it. Null when nothing is to move. */
export const lookBefore = (root: HTMLElement | null) =>
  root && hasOwnChange() && !isStill() ? look(root) : null;

/** The spring's way from `from` to 0, one value for each frame. */
function springTo0(from: number, velocity: number) {
  const generator = spring({ keyframes: [from, 0], velocity, ...springs.smooth });
  const values = [from];
  for (let at = FRAME_MS; at < LONGEST_MS; at += FRAME_MS) {
    const { value, done } = generator.next(at);
    if (done) break;
    values.push(value);
  }
  values.push(0);
  return values;
}

/** How fast something still moves, in pixels a second. */
function velocityOf(element: HTMLElement) {
  const [{ animation, values, delay } = { animation: null, values: [], delay: 0 }] =
    running.get(element) ?? [];
  const at = Math.floor((Number(animation?.currentTime ?? 0) - delay) / FRAME_MS);
  if (at < 0) return 0;
  return (((values[at + 1] ?? 0) - (values[at] ?? 0)) / FRAME_MS) * 1000;
}

function stop(element: HTMLElement) {
  for (const { animation } of running.get(element) ?? []) animation.cancel();
  running.delete(element);
}

function run(
  element: HTMLElement,
  values: number[],
  frames: PropertyIndexedKeyframes,
  delay: number,
) {
  const animation = element.animate(frames, {
    duration: (values.length - 1) * FRAME_MS,
    delay,
    fill: 'backwards',
  });
  const one = { animation, values, delay };
  running.set(element, [...(running.get(element) ?? []), one]);
  const done = () => {
    const left = (running.get(element) ?? []).filter((each) => each !== one);
    if (left.length > 0) running.set(element, left);
    else running.delete(element);
    if (running.size > 0) return;
    release?.();
    release = null;
  };
  // Stopped for another that takes over.
  animation.finished.then(done, () => {});
}

const px = (values: number[]) => values.map((value) => `${value.toFixed(2)}px`);

/**
 * Draws a card `higher` than it is, and lets it get to its height. A margin makes up for the
 * difference, so that nothing around it is laid out anew.
 */
function resize(card: HTMLElement, higher: number, delay: number) {
  const room = parseFloat(getComputedStyle(card).paddingBottom);
  const height = card.offsetHeight;
  // The spring goes a little past the end. A card has no room to give there, so its margin may not either.
  const values = springTo0(higher, 0).map((value) => (higher > 0 ? Math.max(-room, value) : value));
  run(
    card,
    values,
    {
      marginBottom: px(values.map((value) => -value)),
      // As room under its rows it follows them, also when a pane that closes makes them wider.
      ...(higher > 0
        ? { paddingBottom: px(values.map((value) => room + value)) }
        : { height: px(values.map((value) => height + value)) }),
    },
    delay,
  );
}

const [a, b, c, d] = curves.enter.ease;
const EASE = `cubic-bezier(${a}, ${b}, ${c}, ${d})`;

/** A still copy of what is gone, fading where it was. */
function leave(root: HTMLElement, { element, top, left, width }: Seen) {
  const copy = element.cloneNode(true) as HTMLElement;
  for (const each of [copy, ...copy.querySelectorAll('*')])
    for (const name of ['id', 'data-slide', 'data-slide-card', 'data-bag'])
      each.removeAttribute(name);
  copy.removeAttribute('style');
  const layer = document.createElement('div');
  layer.setAttribute('aria-hidden', 'true');
  layer.inert = true;
  layer.dataset.slideLeaving = '';
  layer.className = 'pointer-events-none absolute';
  const at = root.getBoundingClientRect();
  Object.assign(layer.style, {
    top: `${top - at.top}px`,
    left: `${left - at.left}px`,
    width: `${width}px`,
  });
  layer.append(copy);
  root.append(layer);
  const fade = layer.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: LEAVE_MS,
    easing: EASE,
    fill: 'forwards',
  });
  fade.onfinish = () => layer.remove();
}

/** Nothing moves on under a finger that has come down to tap it. */
function holdWhilePressed() {
  const listening = new AbortController();
  const options = { capture: true, passive: true, signal: listening.signal };
  const all = () => [...running.values()].flat();
  const goOn = () => {
    for (const { animation } of all()) if (animation.playState === 'paused') animation.play();
  };
  window.addEventListener(
    'pointerdown',
    ({ button }) => {
      // The menu of a right click can take its release.
      if (button === 0) for (const { animation } of all()) animation.pause();
    },
    options,
  );
  window.addEventListener('pointerup', goOn, options);
  window.addEventListener('pointercancel', goOn, options);
  // A mouse that was let go outside the window says so only as it comes back.
  window.addEventListener(
    'pointermove',
    ({ pointerType, buttons }) => pointerType === 'mouse' && buttons === 0 && goOn(),
    options,
  );
  return () => listening.abort();
}
let release: (() => void) | null = null;

/** Once React and its layout effects are done, and before the browser paints. */
export function slideFrom(root: HTMLElement, was: Map<string, Seen>) {
  if (!root.isConnected) return;
  const options = { isOwn: isOwnChange, height: window.innerHeight };
  const drawn = look(root);
  if (!planSlide(was, drawn, options)) return;
  // Measured as laid out: what still moves is where it `was`, and sets off from there.
  // Another list on the page goes on by itself.
  const speeds = new Map<HTMLElement, number>();
  const measured = new Set([...drawn.values()].map(({ element }) => element));
  for (const element of [...running.keys()]) {
    if (!measured.has(element) && !root.contains(element)) continue;
    speeds.set(element, velocityOf(element));
    stop(element);
  }
  const is = speeds.size > 0 ? look(root) : drawn;
  const plan = planSlide(was, is, options);
  if (!plan) return;
  const isCovered = [...document.querySelectorAll('[data-sheet]')].some(
    (sheet) => !sheet.contains(root),
  );
  const delay = isCovered ? SHEET_MS : 0;

  const leaving = plan.leaving.flatMap((key) => was.get(key) ?? []);
  const moves = [...plan.shifts].flatMap(([key, by]) => {
    const element = is.get(key)?.element;
    return element ? { element, values: springTo0(by, speeds.get(element) ?? 0) } : [];
  });
  for (const [key, higher] of plan.cards) {
    const place = is.get(key)?.element;
    const card = place?.matches('[data-slide-card]')
      ? place
      : place?.querySelector<HTMLElement>('[data-slide-card]');
    if (card) resize(card, higher, delay);
  }
  for (const { element, values } of moves)
    run(element, values, { translate: values.map((value) => `0 ${value.toFixed(2)}px`) }, delay);
  for (const key of plan.arriving)
    is.get(key)?.element.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: curves.enter.duration * 1000,
      delay: delay + ARRIVE_MS,
      easing: EASE,
      fill: 'backwards',
    });
  for (const place of leaving) leave(root, place);

  if (running.size > 0) release ??= holdWhilePressed();
}
