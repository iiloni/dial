import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SearchList } from './SearchList';

const options = [
  { value: 'UTC', label: 'UTC', detail: 'GMT' },
  { value: 'America/New_York', label: 'America/New York', detail: 'GMT-5' },
  { value: 'America/Sao_Paulo', label: 'America/São Paulo', detail: 'GMT-3' },
];

function show() {
  const onChange = vi.fn();
  render(<SearchList noun="time zones" options={options} value="UTC" onChange={onChange} />);
  return { onChange, search: screen.getByRole('searchbox', { name: 'Search time zones' }) };
}
const listed = () => screen.queryAllByRole('button').map((each) => each.textContent);

it('marks the chosen one and picks another', () => {
  const { onChange } = show();
  expect(screen.getByRole('button', { name: /^UTC/ })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: /New York/ }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith('America/New_York');
});

it('finds by the label or the detail, without accents or slashes, and Enter takes the first', () => {
  const { onChange, search } = show();
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.change(search, { target: { value: 'america sao' } });
  expect(listed()).toEqual(['America/São PauloGMT-3']);
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(onChange).toHaveBeenCalledExactlyOnceWith('America/Sao_Paulo');
  fireEvent.change(search, { target: { value: 'gmt-5' } });
  expect(listed()).toEqual(['America/New YorkGMT-5']);
  fireEvent.change(search, { target: { value: 'nowhere' } });
  expect(screen.getByText('Nothing matches.')).toBeInTheDocument();
});
