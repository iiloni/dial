import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Rating } from './Rating';

it('says what the number beside the star is', () => {
  const { container } = render(<Rating rating={4} />);
  expect(container).toHaveTextContent('Rated 4 of 5');
});
