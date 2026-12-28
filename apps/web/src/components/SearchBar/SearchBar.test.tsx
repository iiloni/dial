import { fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { expect, it } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { FilterButton, Narrowed } from './SearchBar';

function List({ on }: { on: string[] }) {
  const [filters, setFilters] = useState(on);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <TooltipProvider>
      <Narrowed
        shown="4 coffees"
        filters={filters.map((label) => ({
          key: label,
          label,
          remove: () => setFilters(filters.filter((each) => each !== label)),
        }))}
        onClear={filters.length > 0 ? () => setFilters([]) : undefined}
        clearedTo={button}
      >
        <FilterButton filters={filters.length} onPress={() => {}} buttonRef={button} />
      </Narrowed>
    </TooltipProvider>
  );
}
const button = (name: string) => screen.getByRole('button', { name });
const chips = () => screen.queryAllByRole('listitem').map((chip) => chip.textContent);
/** As the keyboard does, with the focus on it. */
const press = (name: string) => {
  button(name).focus();
  fireEvent.click(button(name));
};

it('takes one filter off at a time, and hands the focus to the next chip', () => {
  render(<List on={['Open', 'Frozen', 'Harbor']} />);
  press('Remove Frozen filter');
  expect(chips()).toEqual(['Open', 'Harbor']);
  expect(button('Remove Harbor filter')).toHaveFocus();
  press('Remove Harbor filter');
  expect(button('Remove Open filter')).toHaveFocus();
  press('Remove Open filter');
  expect(chips()).toEqual([]);
  expect(button('Filter')).toHaveFocus();
});

it('takes all of them off with Clear, which goes away itself', () => {
  render(<List on={['Open', 'Harbor']} />);
  press('Clear');
  expect(chips()).toEqual([]);
  expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  expect(button('Filter')).toHaveFocus();
});

it('leaves the focus alone when a chip is pressed without having it', () => {
  render(<List on={['Open', 'Harbor']} />);
  button('Filter, 2 on').focus();
  // Not prevented, the press would take it.
  expect(fireEvent.mouseDown(button('Remove Open filter'))).toBe(false);
  fireEvent.click(button('Remove Open filter'));
  expect(button('Filter, 1 on')).toHaveFocus();
});
