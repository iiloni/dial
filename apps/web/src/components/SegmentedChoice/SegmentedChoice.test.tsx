import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SegmentedChoice } from './SegmentedChoice';

const options = [
  { value: 7, label: '7 days' },
  { value: 30, label: '30 days' },
  { value: 90, label: '90 days' },
] as const;

describe('SegmentedChoice', () => {
  it('names its choices as one group and marks the chosen one', () => {
    render(<SegmentedChoice legend="Range" options={options} value={30} onChange={vi.fn()} />);
    expect(screen.getByRole('group', { name: 'Range' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '30 days' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '7 days' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('chooses another value, and leaves the chosen one alone', () => {
    const onChange = vi.fn();
    render(<SegmentedChoice legend="Range" options={options} value={30} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: '30 days' }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '90 days' }));
    expect(onChange).toHaveBeenCalledWith(90);
  });
});
