import type { ReactNode } from 'react';
import { BottomSheet } from '@/components/BottomSheet/BottomSheet';
import { Button } from '@/components/ui/button';
import { haptics } from '@/lib/haptics';

/**
 * The filters of a list, one `ChoicePills` for each: they narrow it as they are pressed, so the
 * button that closes the sheet says what is left.
 */
export function FilterSheet({
  open,
  onOpenChange,
  onClear,
  showing,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Left out while no filter is on. */
  onClear?: () => void;
  /** Such as "Show 12 coffees". */
  showing: string;
  children: ReactNode;
}) {
  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Filter"
      footer={
        <div className="grid auto-cols-fr grid-flow-col gap-2">
          <Button
            variant="secondary"
            className="h-12 rounded-xl"
            disabled={!onClear}
            onClick={() => {
              haptics.selection();
              onClear?.();
            }}
          >
            Clear
          </Button>
          <Button className="h-12 rounded-xl" onClick={() => onOpenChange(false)}>
            {showing}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5 pb-1">{children}</div>
    </BottomSheet>
  );
}
