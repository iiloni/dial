import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { ConfirmDialog } from './ConfirmDialog';

function Example({ onConfirm }: { onConfirm: () => void }) {
  const [open, setOpen] = useState(true);
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={setOpen}
      title="Delete this brew?"
      description="Its grams go back to the bag."
      confirm="Delete brew"
      destructive
      onConfirm={onConfirm}
    />
  );
}

it('starts on the safe choice, which changes nothing', async () => {
  const onConfirm = vi.fn();
  render(<Example onConfirm={onConfirm} />);
  const dialog = screen.getByRole('alertdialog', { name: 'Delete this brew?' });
  expect(dialog).toHaveAccessibleDescription('Its grams go back to the bag.');
  const cancel = screen.getByRole('button', { name: 'Cancel' });
  await waitFor(() => expect(cancel).toHaveFocus());
  fireEvent.click(cancel);
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(onConfirm).not.toHaveBeenCalled();
});

it('does what its button says, once', async () => {
  const onConfirm = vi.fn();
  render(<Example onConfirm={onConfirm} />);
  fireEvent.click(screen.getByRole('button', { name: 'Delete brew' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(onConfirm).toHaveBeenCalledOnce();
});
