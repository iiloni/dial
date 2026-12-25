import { act, fireEvent, render, screen } from '@testing-library/react';
import { type ComponentProps, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Stepper } from './Stepper';

function Example({
  initial,
  seen = () => {},
  ...props
}: Partial<ComponentProps<typeof Stepper>> & {
  initial: number | null;
  seen?: (value: number) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <Stepper
      label="Dose"
      unit="g"
      step={0.1}
      value={value}
      onChange={(next) => {
        seen(next);
        setValue(next);
      }}
      {...props}
    />
  );
}

const field = () => screen.getByRole('spinbutton', { name: 'Dose, g' });
const more = () => screen.getByRole('button', { name: 'More dose' });
const less = () => screen.getByRole('button', { name: 'Less dose' });

afterEach(() => vi.useRealTimers());

describe('stepping', () => {
  it('moves one step for a tap, without floating-point noise', () => {
    const seen = vi.fn();
    render(<Example initial={18.2} seen={seen} />);
    fireEvent.click(more());
    expect(seen).toHaveBeenLastCalledWith(18.3);
    fireEvent.click(less());
    fireEvent.click(less());
    expect(seen).toHaveBeenLastCalledWith(18.1);
    expect(field()).toHaveValue('18.1');
    fireEvent.keyDown(field(), { key: 'ArrowUp' });
    expect(field()).toHaveValue('18.2');
  });

  it('takes steps of different sizes where told to', () => {
    render(
      <Example
        initial={1}
        digits={2}
        trim
        next={(from, by) => from + by * (from > 1 ? 1 : 0.25)}
      />,
    );
    fireEvent.click(less());
    expect(field()).toHaveValue('0.75');
    fireEvent.click(more());
    fireEvent.click(more());
    expect(field()).toHaveValue('1.25');
    fireEvent.click(more());
    expect(field()).toHaveValue('2.25');
  });

  it('leaves out zero decimals where asked', () => {
    render(<Example trim digits={1} step={5} initial={250} />);
    expect(field()).toHaveValue('250');
    fireEvent.change(field(), { target: { value: '180.5' } });
    fireEvent.blur(field());
    expect(field()).toHaveValue('180.5');
  });

  it('writes the sign of a difference, and takes one typed', () => {
    const seen = vi.fn();
    render(<Example signed trim digits={2} step={0.5} min={-9} initial={1} seen={seen} />);
    expect(field()).toHaveValue('+1');
    fireEvent.change(field(), { target: { value: '+1.5' } });
    fireEvent.blur(field());
    expect(seen).toHaveBeenLastCalledWith(1.5);
    fireEvent.change(field(), { target: { value: '-0.4' } });
    fireEvent.blur(field());
    expect(field()).toHaveValue('-0.4');
  });

  it('empties when it is erased only where it can be empty', () => {
    const onEmpty = vi.fn();
    const erase = () => {
      fireEvent.change(field(), { target: { value: '' } });
      fireEvent.blur(field());
    };
    const { unmount } = render(<Example initial={18} />);
    erase();
    expect(field()).toHaveValue('18.0');
    unmount();
    render(<Example initial={18} onEmpty={onEmpty} />);
    erase();
    expect(onEmpty).toHaveBeenCalledOnce();
  });

  it('stops at its limits and says so, without losing the focus', () => {
    const seen = vi.fn();
    render(<Example initial={0.9} max={1} seen={seen} />);
    more().focus();
    fireEvent.click(more());
    fireEvent.click(more());
    expect(seen).toHaveBeenCalledExactlyOnceWith(1);
    expect(more()).toHaveAttribute('aria-disabled', 'true');
    expect(more()).toHaveFocus();
  });

  it('starts an empty number where it is told', () => {
    render(<Example initial={null} start={18} />);
    expect(field()).toHaveValue('');
    fireEvent.click(more());
    expect(field()).toHaveValue('18.0');
  });

  it('repeats while held, and does not add a step for letting go', () => {
    vi.useFakeTimers();
    render(<Example initial={0} step={1} />);
    fireEvent.pointerDown(more(), { button: 0 });
    expect(field()).toHaveValue('0');
    act(() => vi.advanceTimersByTime(380 + 2 * 110));
    expect(field()).toHaveValue('3');
    fireEvent.pointerUp(more());
    fireEvent.click(more(), { detail: 1 });
    act(() => vi.advanceTimersByTime(1000));
    expect(field()).toHaveValue('3');
    fireEvent.click(more(), { detail: 1 });
    expect(field()).toHaveValue('4');
  });
});

describe('typing', () => {
  it('takes a number with a point or a comma when it is finished', () => {
    const seen = vi.fn();
    render(<Example initial={18} seen={seen} />);
    fireEvent.change(field(), { target: { value: '17,46' } });
    expect(seen).not.toHaveBeenCalled();
    fireEvent.blur(field());
    expect(seen).toHaveBeenCalledExactlyOnceWith(17.5);
    fireEvent.change(field(), { target: { value: '20.25' } });
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(field()).toHaveValue('20.3');
  });

  it('keeps a finer number where it is allowed, and one within the limits', () => {
    render(<Example initial={18} digits={2} max={30} />);
    fireEvent.change(field(), { target: { value: '17.46' } });
    fireEvent.blur(field());
    expect(field()).toHaveValue('17.46');
    fireEvent.change(field(), { target: { value: '300' } });
    fireEvent.blur(field());
    expect(field()).toHaveValue('30.00');
  });

  it.each([
    ['de', 1018.2, '1018,2'],
    // Arabic digits and a Swedish minus sign are not what a number keyboard types.
    ['ar-EG', 18.2, '18.2'],
    ['sv', -2.5, '\u22122,5'],
  ])('writes the number as %s does, and reads it back', (locale, value, written) => {
    const original = Number.prototype.toLocaleString;
    vi.spyOn(Number.prototype, 'toLocaleString').mockImplementation(function (
      this: number,
      _locale,
      options,
    ) {
      return original.call(this, locale, options);
    });
    const seen = vi.fn();
    render(<Example initial={value} min={-5} seen={seen} />);
    expect(field()).toHaveValue(written);
    fireEvent.change(field(), { target: { value: `${written}1` } });
    fireEvent.change(field(), { target: { value: written } });
    fireEvent.blur(field());
    expect(field()).toHaveValue(written);
    expect(seen).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('takes what was typed as it goes away', () => {
    const seen = vi.fn();
    const { unmount } = render(<Example initial={18} seen={seen} />);
    fireEvent.change(field(), { target: { value: '18.4' } });
    unmount();
    expect(seen).toHaveBeenLastCalledWith(18.4);
  });

  it('goes back to what it was for anything else', () => {
    const seen = vi.fn();
    render(<Example initial={18} seen={seen} />);
    for (const typed of ['', 'lots', '1.2.3']) {
      fireEvent.change(field(), { target: { value: typed } });
      fireEvent.blur(field());
      expect(field()).toHaveValue('18.0');
    }
    fireEvent.change(field(), { target: { value: '5' } });
    fireEvent.keyDown(field(), { key: 'Escape' });
    expect(field()).toHaveValue('18.0');
    expect(seen).not.toHaveBeenCalled();
  });

  it('steps from the number being typed', () => {
    render(<Example initial={18} />);
    fireEvent.change(field(), { target: { value: '20' } });
    fireEvent.click(more());
    expect(field()).toHaveValue('20.1');
  });
});
