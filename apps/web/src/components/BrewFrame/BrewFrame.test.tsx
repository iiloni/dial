import { act, fireEvent, render, screen } from '@testing-library/react';
import { useMemo, useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { brewAction } from '@/lib/brewPage';
import { layoutMode } from '@/lib/layout';
import { BrewFrame } from './BrewFrame';

vi.mock('@/components/PageHeader/PageHeader', () => ({
  PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}));

const upright = { split: false, side: false, short: true };
afterEach(() => act(() => layoutMode.set({ ...upright, short: false })));

function Timer() {
  const [seconds, setSeconds] = useState(0);
  return (
    <button type="button" onClick={() => setSeconds(seconds + 1)}>
      {seconds} s
    </button>
  );
}

function Brew({ onPress }: { onPress: () => void }) {
  const action = useMemo(() => ({ label: 'Save', onPress }), [onPress]);
  return (
    <BrewFrame timer={<Timer />} action={action}>
      <input aria-label="Notes" />
    </BrewFrame>
  );
}

it('gives Save to the dock, or stands it under the timer, and keeps both running', () => {
  const save = vi.fn();
  act(() => layoutMode.set(upright));
  const { unmount } = render(<Brew onPress={save} />);
  expect(brewAction.get()?.label).toBe('Save');
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '0 s' }));
  const notes = screen.getByRole('textbox', { name: 'Notes' });
  fireEvent.change(notes, { target: { value: 'fast' } });

  // Unfolded, or turned on its side.
  act(() => layoutMode.set({ split: false, side: true, short: true }));
  expect(screen.getByRole('button', { name: '1 s' })).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Notes' })).toBe(notes);
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(save).toHaveBeenCalledOnce();

  unmount();
  expect(brewAction.get()).toBeNull();
});
