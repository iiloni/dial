import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { expect, it } from 'vitest';
import { PageTabs } from './PageTabs';

function Example() {
  const [value, setValue] = useState<'beans' | 'gear' | 'recipes'>('beans');
  return (
    <PageTabs
      label="Cellar"
      value={value}
      onChange={setValue}
      tabs={[
        { value: 'beans', label: 'Beans', panel: <p>No coffee yet</p> },
        { value: 'gear', label: 'Gear', panel: <p>No grinders yet</p> },
        { value: 'recipes', label: 'Recipes', panel: <p>No recipes yet</p> },
      ]}
    />
  );
}

it('shows the panel of the chosen tab, named by it', async () => {
  render(<Example />);
  expect(screen.getByRole('tablist', { name: 'Cellar' })).toBeInTheDocument();
  expect(screen.getByRole('tabpanel', { name: 'Beans' })).toHaveTextContent('No coffee yet');
  fireEvent.click(screen.getByRole('tab', { name: 'Gear' }));
  expect(screen.getByRole('tab', { name: 'Gear' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByRole('tabpanel', { name: 'Gear' })).toHaveTextContent('No grinders yet');
  await waitFor(() => expect(screen.queryByText('No coffee yet')).toBeNull());
});

it('is one stop for Tab, and moves by arrows, Home and End', () => {
  render(<Example />);
  const tab = (name: string) => screen.getByRole('tab', { name });
  expect(screen.getAllByRole('tab').filter((each) => each.tabIndex === 0)).toEqual([tab('Beans')]);
  tab('Beans').focus();
  fireEvent.keyDown(tab('Beans'), { key: 'ArrowLeft' });
  expect(tab('Recipes')).toHaveFocus();
  expect(tab('Recipes')).toHaveAttribute('aria-selected', 'true');
  fireEvent.keyDown(tab('Recipes'), { key: 'Home' });
  expect(tab('Beans')).toHaveFocus();
  fireEvent.keyDown(tab('Beans'), { key: 'ArrowRight' });
  expect(tab('Gear')).toHaveFocus();
});
