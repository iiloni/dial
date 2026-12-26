import type { ReactNode } from 'react';
import { ButtonRow } from '@/components/FormParts/FormParts';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { haptics } from '@/lib/haptics';

/**
 * Asks before something that cannot be undone. What can be undone needs no question: do it, and
 * offer Undo in a toast. The confirm button says what it does, never "OK".
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirm,
  cancel = 'Cancel',
  destructive = false,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** What will be gone. */
  description?: ReactNode;
  confirm: string;
  cancel?: string;
  destructive?: boolean;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        role="alertdialog"
        showCloseButton={false}
        {...(!description && { 'aria-describedby': undefined })}
      >
        <DialogTitle>{title}</DialogTitle>
        {description && <DialogDescription>{description}</DialogDescription>}
        {/* The safe choice first, where the focus starts. */}
        <ButtonRow className="pt-2">
          <DialogClose asChild>
            <Button variant="secondary" className="rounded-xl">
              {cancel}
            </Button>
          </DialogClose>
          <Button
            variant={destructive ? 'destructive' : 'default'}
            className="rounded-xl"
            onClick={() => {
              if (destructive) haptics.warning();
              else haptics.toggle();
              onOpenChange(false);
              onConfirm();
            }}
          >
            {confirm}
          </Button>
        </ButtonRow>
      </DialogContent>
    </Dialog>
  );
}
