import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { useRef, useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { Stepper } from '@/components/Stepper/Stepper';
import { TooltipProvider } from '@/components/ui/tooltip';
import { BottomSheet } from './BottomSheet';

// The sheet leaves the page once its exit animation ends. In real time that is most of the second
// `waitFor` allows, and more than it on a slow runner.
MotionGlobalConfig.skipAnimations = true;

beforeEach(() => {
  // jsdom has no media queries: every device is a phone without reduced motion.
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

function Example() {
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  return (
    <TooltipProvider>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <BottomSheet open={open} onOpenChange={setOpen} title="Rename" initialFocusRef={field}>
        <input ref={field} aria-label="Name" />
      </BottomSheet>
    </TooltipProvider>
  );
}

it('opens on its field, and gives focus back to what opened it', async () => {
  render(<Example />);
  const opener = screen.getByRole('button', { name: 'Open' });
  opener.focus();
  fireEvent.click(opener);
  expect(await screen.findByRole('dialog', { name: 'Rename' })).toBeInTheDocument();
  await waitFor(() => expect(screen.getByLabelText('Name')).toHaveFocus());

  fireEvent.keyDown(screen.getByLabelText('Name'), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  await waitFor(() => expect(opener).toHaveFocus());
});

it('closes from its button', async () => {
  render(<Example />);
  fireEvent.click(screen.getByRole('button', { name: 'Open' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

it('closes for a press beside it, and not for one inside', async () => {
  render(<Example />);
  fireEvent.click(screen.getByRole('button', { name: 'Open' }));
  const sheet = await screen.findByRole('dialog', { name: 'Rename' });
  // Radix listens from the next task on, so the press that opened a sheet does not close it.
  await new Promise((resolve) => setTimeout(resolve));
  fireEvent.pointerDown(screen.getByLabelText('Name'));
  fireEvent.click(screen.getByLabelText('Name'));
  expect(sheet).toBeInTheDocument();
  const backdrop = document.querySelector('.bg-black\\/30') as HTMLElement;
  fireEvent.pointerDown(backdrop);
  fireEvent.click(backdrop);
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

it('stays open for a press on a toast over it', async () => {
  render(
    <>
      <Example />
      <div data-sonner-toaster="">
        <button type="button">Undo</button>
      </div>
    </>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Open' }));
  const sheet = await screen.findByRole('dialog', { name: 'Rename' });
  await new Promise((resolve) => setTimeout(resolve));
  const undo = screen.getByRole('button', { name: 'Undo', hidden: true });
  fireEvent.pointerDown(undo);
  fireEvent.click(undo);
  await new Promise((resolve) => setTimeout(resolve));
  expect(sheet).toBeInTheDocument();
  expect(sheet).toHaveAttribute('data-state', 'open');
});

it('leaves Escape to a number being typed, and closes on the next', async () => {
  function WithNumber() {
    const [open, setOpen] = useState(true);
    const [dose, setDose] = useState(18);
    return (
      <TooltipProvider>
        <BottomSheet open={open} onOpenChange={setOpen} title="Dose">
          <Stepper label="Dose" step={0.1} value={dose} onChange={setDose} />
        </BottomSheet>
      </TooltipProvider>
    );
  }
  render(<WithNumber />);
  const field = await screen.findByRole('spinbutton', { name: 'Dose' });
  field.focus();
  fireEvent.change(field, { target: { value: '5' } });
  fireEvent.keyDown(field, { key: 'Escape' });
  expect(field).toHaveValue('18.0');
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  fireEvent.keyDown(field, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});
