import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { ChipsField } from './ChipsField';

const changed = vi.fn();
function Notes({ start = [], max = 20 }: { start?: string[]; max?: number }) {
  const [values, setValues] = useState(start);
  return (
    <ChipsField
      label="Tasting notes"
      values={values}
      onChange={(next) => {
        changed(next);
        setValues(next);
      }}
      known={['Jasmine', 'Peach']}
      max={max}
      maxLength={10}
    />
  );
}
const field = () => screen.getByRole('textbox', { name: 'Tasting notes' });
const type = (value: string) => fireEvent.change(field(), { target: { value } });
const chips = () => screen.queryAllByRole('listitem').map(({ textContent }) => textContent);

it('makes a chip at a comma, at Enter and on leaving, each text once', () => {
  render(<Notes />);
  type('Plum, plum , Cocoa,');
  expect(chips()).toEqual(['Plum', 'Cocoa']);
  type('Lime');
  // Enter makes the chip, and does not send the form.
  expect(fireEvent.keyDown(field(), { key: 'Enter' })).toBe(false);
  type('Fig');
  fireEvent.blur(field());
  expect(chips()).toEqual(['Plum', 'Cocoa', 'Lime', 'Fig']);
  type('Far too long a note');
  fireEvent.blur(field());
  expect(chips().at(-1)).toBe('Far too lo');
});

it('takes what the bar knows with a tap, and removes with a tap or Backspace', () => {
  render(<Notes start={['Plum', 'Cocoa']} />);
  type('pea');
  fireEvent.click(screen.getByRole('button', { name: 'Peach' }));
  expect(chips()).toEqual(['Plum', 'Cocoa', 'Peach']);
  fireEvent.click(screen.getByRole('button', { name: 'Remove Plum' }));
  expect(field()).toHaveFocus();
  fireEvent.keyDown(field(), { key: 'Backspace' });
  expect(chips()).toEqual(['Cocoa']);
});

it('has no field once it is full', () => {
  render(<Notes start={['Plum', 'Cocoa']} max={2} />);
  expect(screen.queryByRole('textbox')).toBeNull();
});
