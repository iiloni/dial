import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { TASTE_LABELS, TasteMark } from './TasteMark';

const TASTES = Object.keys(TASTE_LABELS) as (keyof typeof TASTE_LABELS)[];

it('gives every taste its name and a shape no other has', () => {
  const drawn = TASTES.map((taste) => {
    const { unmount } = render(<TasteMark taste={taste} />);
    const mark = screen.getByRole('img', { name: TASTE_LABELS[taste] });
    const shape = `${mark.getAttribute('fill')} ${mark.innerHTML}`;
    unmount();
    return shape;
  });
  expect(new Set(drawn).size).toBe(TASTES.length);
});

it('draws one ground from frozen hollow and dashed, apart from Watery', () => {
  render(<TasteMark taste="balanced" frozen />);
  const mark = screen.getByRole('img', { name: 'Balanced, ground from frozen' });
  expect(mark).toHaveAttribute('fill', 'none');
  expect(mark).toHaveAttribute('stroke-dasharray');
  expect(mark).toHaveClass('text-fresh-frozen');
  render(<TasteMark taste="watery" />);
  expect(screen.getByRole('img', { name: 'Watery' })).not.toHaveAttribute('stroke-dasharray');
});

it('has a mark for a brew not tasted, and no name where the word stands beside it', () => {
  render(<TasteMark taste={null} />);
  expect(screen.getByRole('img', { name: 'Not tasted' })).toBeInTheDocument();
  render(<TasteMark taste="sour" decorative />);
  expect(screen.queryByRole('img', { name: 'Sour / Sharp' })).toBeNull();
});
