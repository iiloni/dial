import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { EachOpening } from './EachOpening';

type Sheet = { name: string };

function Form({ name, open }: { name: string; open: boolean }) {
  const [count, setCount] = useState(1);
  return (
    <button type="button" data-open={open} onClick={() => setCount(count + 1)}>
      {name} {count}
    </button>
  );
}

const sheets = (sheet: Sheet | null) => (
  <EachOpening sheet={sheet}>{({ name }, open) => <Form name={name} open={open} />}</EachOpening>
);
const form = () => screen.getByRole('button');

/** Opens a form, changes what it holds and closes it. */
function closeAfterUse() {
  const view = render(sheets(null));
  view.rerender(sheets({ name: 'First' }));
  fireEvent.click(form());
  expect(form()).toHaveTextContent('First 2');
  view.rerender(sheets(null));
  return view;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it('keeps a closed form while it slides away, and then drops it', () => {
  closeAfterUse();
  expect(form()).toHaveTextContent('First 2');
  expect(form()).toHaveAttribute('data-open', 'false');
  act(() => vi.advanceTimersByTime(1000));
  expect(screen.queryByRole('button')).toBeNull();
});

it.each([0, 999, 1000, 2000])('starts afresh when it opens again %i ms after closing', (ms) => {
  const view = closeAfterUse();
  act(() => vi.advanceTimersByTime(ms));
  view.rerender(sheets({ name: 'Second' }));
  expect(form()).toHaveTextContent('Second 1');
  expect(form()).toHaveAttribute('data-open', 'true');
  // Nothing left over from the first closing takes it away.
  act(() => vi.advanceTimersByTime(2000));
  expect(form()).toHaveTextContent('Second 1');
});

it('starts afresh when it opens again in the same render that drops the closed form', () => {
  const view = closeAfterUse();
  act(() => {
    vi.advanceTimersByTime(1000);
    view.rerender(sheets({ name: 'Second' }));
  });
  expect(form()).toHaveTextContent('Second 1');
  expect(form()).toHaveAttribute('data-open', 'true');
});
