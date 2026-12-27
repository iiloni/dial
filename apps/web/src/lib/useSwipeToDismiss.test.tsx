import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import { type MotionValue, motionValue } from 'motion/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { haptics } from '@/lib/haptics';
import { MAX_DRAG, touchOwnedElsewhere, useSwipeToDismiss } from './useSwipeToDismiss';

vi.mock('@/lib/haptics', () => ({ haptics: { threshold: vi.fn() } }));

afterEach(() => vi.clearAllMocks());

function setup({
  y = 0,
  enabled = true,
  children,
}: {
  y?: number | string;
  enabled?: boolean;
  children?: ReactNode;
} = {}) {
  const dragY: MotionValue<number | string> = motionValue<number | string>(y);
  const onDismiss = vi.fn();
  function Surface() {
    const ref = useSwipeToDismiss({ dragY, onDismiss, enabled });
    return (
      <div ref={ref} data-testid="surface">
        <div data-testid="scroller" style={{ overflowY: 'auto' }}>
          <p data-testid="row">Row</p>
          {children}
        </div>
      </div>
    );
  }
  const view = render(<Surface />);
  return { ...view, dragY, onDismiss, row: screen.getByTestId('row') };
}

const touches = (down: number, across = 0) => ({
  touches: [{ clientX: 100 + across, clientY: 200 + down }],
});

/** Touches `target`, moves through `path` in px, or [px down, px across], and lifts. */
function pull(target: HTMLElement, path: (number | [number, number])[], lift = true) {
  fireEvent.touchStart(target, touches(0));
  for (const step of path)
    fireEvent.touchMove(target, Array.isArray(step) ? touches(...step) : touches(step));
  if (lift) fireEvent.touchEnd(target, { touches: [] });
}

/** A pull whose events carry their own times: `steps` are [ms since the touch, travel in px]. */
function pullTimed(target: HTMLElement, steps: [number, number][], liftedAt: number) {
  const send = (event: Event, at: number) => {
    Object.defineProperty(event, 'timeStamp', { value: 1000 + at });
    fireEvent(target, event);
  };
  send(createEvent.touchStart(target, touches(0)), 0);
  for (const [at, down] of steps) send(createEvent.touchMove(target, touches(down)), at);
  send(createEvent.touchEnd(target, { touches: [] }), liftedAt);
}

describe('a pull down', () => {
  it('moves the surface, up to a limit, and closes it once', () => {
    const { row, dragY, onDismiss } = setup();
    pull(row, [40, 500], false);
    expect(dragY.get()).toBe(MAX_DRAG);
    expect(onDismiss).not.toHaveBeenCalled();
    fireEvent.touchEnd(row, { touches: [] });
    expect(onDismiss).toHaveBeenCalledOnce();
    // While the page changes, another one must not go back twice.
    pull(row, [40, 150]);
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  // The last move of each is as fast as a flick: only the time before letting go differs.
  it.each([
    ['springs back from a short pull that pauses', 60, 110, 0],
    ['closes on a short flick', 60, 16, 1],
    ['closes on a long pull that pauses', 150, 110, 1],
  ])('%s', (_, distance, pause, closed) => {
    const { row, onDismiss } = setup();
    const steps: [number, number][] = [
      [16, distance - 24],
      [32, distance - 12],
      [48, distance],
    ];
    pullTimed(row, steps, 48 + pause);
    expect(onDismiss).toHaveBeenCalledTimes(closed);
    expect(haptics.threshold).toHaveBeenCalledTimes(closed);
  });

  it('stays open when the finger comes back, or the touch is taken away', () => {
    const { row, onDismiss } = setup();
    pull(row, [150, 40, 40]);
    pull(row, [150], false);
    fireEvent.touchCancel(row, { touches: [] });
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('goes on from where the surface is on its way back', () => {
    const { row, dragY } = setup({ y: 60 });
    pull(row, [28], false);
    expect(dragY.get()).toBe(60 + 20 * 0.75);
  });

  it('finishes what is typed', () => {
    const { row } = setup({ children: <input aria-label="Name" /> });
    screen.getByLabelText('Name').focus();
    pull(row, [40], false);
    expect(screen.getByLabelText('Name')).not.toHaveFocus();
  });
});

describe('what is no pull', () => {
  it.each<[string, (number | [number, number])[]]>([
    ['up', [-40, -150]],
    [
      'sideways, and down after',
      [
        [20, 60],
        [150, 80],
      ],
    ],
    ['up first, and down after', [-20, 150]],
  ])('a finger that goes %s', (_, path) => {
    const { row, dragY, onDismiss } = setup();
    pull(row, path);
    expect(dragY.get()).toBe(0);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('a scroll, also once it reaches the top', () => {
    const { row, onDismiss } = setup();
    const scroller = screen.getByTestId('scroller');
    scroller.scrollTop = 50;
    fireEvent.touchStart(row, touches(0));
    fireEvent.touchMove(row, touches(30));
    scroller.scrollTop = 0;
    fireEvent.touchMove(row, touches(200));
    fireEvent.touchEnd(row, { touches: [] });
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('a touch while the surface slides in, or while it can’t be pulled', () => {
    const sliding = setup({ y: '40%' });
    pull(sliding.row, [150]);
    expect(sliding.dragY.get()).toBe('40%');
    expect(sliding.onDismiss).not.toHaveBeenCalled();
    sliding.unmount();
    const off = setup({ enabled: false });
    pull(off.row, [150]);
    expect(off.onDismiss).not.toHaveBeenCalled();
  });
});

describe('touchOwnedElsewhere', () => {
  function owned(target: ReactNode, beside?: ReactNode) {
    let result: boolean | undefined;
    render(
      <>
        <div role="dialog" data-testid="surface">
          {target}
        </div>
        {beside}
      </>,
    );
    const listen = (event: Event) => {
      result = touchOwnedElsewhere(event as TouchEvent);
    };
    screen.getByTestId('surface').addEventListener('touchstart', listen);
    fireEvent.touchStart(screen.getByTestId('target'));
    return result;
  }

  it.each([
    ['a field', <input key="input" data-testid="target" />, true],
    ['a slider', <div key="drag" data-testid="target" style={{ touchAction: 'none' }} />, true],
    [
      'a stepper',
      <div key="hold" data-no-pull="">
        <button type="button" data-testid="target" />
      </div>,
      true,
    ],
    ['text', <p key="text" data-testid="target" />, false],
    ['a button', <button key="button" type="button" data-testid="target" />, false],
  ])('on %s', (_, target, expected) => {
    expect(owned(target)).toBe(expected);
  });

  it.each([
    ['a sheet', <div key="sheet" role="dialog" />],
    ['a question', <div key="question" role="alertdialog" />],
    ['a menu', <div key="menu" role="menu" />],
    ['the picker of Settings', <nav key="picker" data-blocks-pull="" />],
  ])('with %s open over the surface', (_, overlay) => {
    expect(owned(<p data-testid="target" />, overlay)).toBe(true);
  });
});
