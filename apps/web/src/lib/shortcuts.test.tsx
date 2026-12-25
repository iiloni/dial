import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useShortcut } from './shortcuts';

function Example({ action, enabled }: { action: () => void; enabled?: boolean }) {
  useShortcut('b', action, enabled);
  return <input aria-label="Notes" />;
}

it('acts on its key, however it is typed', () => {
  const action = vi.fn();
  render(<Example action={action} />);
  fireEvent.keyDown(document.body, { key: 'b' });
  fireEvent.keyDown(document.body, { key: 'B' });
  fireEvent.keyDown(document.body, { key: 'c' });
  expect(action).toHaveBeenCalledTimes(2);
});

it('leaves typing, the browser’s own shortcuts and open dialogs alone', () => {
  const action = vi.fn();
  const { rerender } = render(<Example action={action} />);
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'b' });
  fireEvent.keyDown(document.body, { key: 'b', ctrlKey: true });
  fireEvent.keyDown(document.body, { key: 'b', metaKey: true });
  fireEvent.keyDown(document.body, { key: 'b', repeat: true });
  rerender(
    <>
      <Example action={action} />
      <div role="dialog" />
    </>,
  );
  fireEvent.keyDown(document.body, { key: 'b' });
  rerender(<Example action={action} enabled={false} />);
  fireEvent.keyDown(document.body, { key: 'b' });
  expect(action).not.toHaveBeenCalled();
});
