import type { ReactNode, RefObject } from 'react';
import { BottomSheet } from '@/components/BottomSheet/BottomSheet';

/** A management form or picker: a sheet on a phone, a centred dialog on a desktop. */
export function ManagementSurface({
  open,
  title,
  footer,
  children,
  onClose,
  initialFocusRef,
}: {
  open: boolean;
  title: string;
  /** Buttons that stay in reach while the content scrolls. */
  footer?: ReactNode;
  children: ReactNode;
  onClose: () => void;
  /** The field the surface opens on, so typing can start at once. */
  initialFocusRef?: RefObject<HTMLElement | null>;
}) {
  return (
    <BottomSheet
      open={open}
      title={title}
      footer={footer}
      initialFocusRef={initialFocusRef}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
    >
      {children}
    </BottomSheet>
  );
}
