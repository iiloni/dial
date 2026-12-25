import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { Badge } from '@/components/Badge/Badge';
import { SectionCard } from '@/components/SectionCard/SectionCard';
import { ListRow } from './ListRow';

it('is one button where it opens something, named by what it shows', () => {
  const open = vi.fn();
  render(
    <SectionCard title="Bags" flush>
      <ListRow
        title="Chelbesa"
        subtitle="150 g"
        trailing={<Badge tone="peak">Peak · 12d</Badge>}
        onPress={open}
      />
      <ListRow title="Popayán" subtitle="Finished" />
    </SectionCard>,
  );
  expect(screen.getByRole('region', { name: 'Bags' })).toBeInTheDocument();
  const row = screen.getByRole('button', { name: /Chelbesa.*150 g.*Peak · 12d/ });
  fireEvent.click(row);
  expect(open).toHaveBeenCalledOnce();
  expect(screen.getAllByRole('button')).toHaveLength(1);
  expect(screen.getByText('Peak · 12d')).toHaveClass('text-fresh-peak', 'tabular-nums');
});
