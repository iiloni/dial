import { X } from 'lucide-react';
import type { ComponentProps } from 'react';
import { IconButton } from '@/components/IconButton/IconButton';
import { Stepper } from '@/components/Stepper/Stepper';
import { haptics } from '@/lib/haptics';

/** A `Stepper` for a number that can also be left empty: erasing it empties it, and so does a button. */
export function OptionalStepper({
  onChange,
  ...stepper
}: Omit<ComponentProps<typeof Stepper>, 'onChange' | 'onEmpty' | 'className'> & {
  onChange: (value: number | null) => void;
}) {
  return (
    <div className="flex items-center gap-1">
      <Stepper
        {...stepper}
        onChange={onChange}
        onEmpty={() => onChange(null)}
        className="min-w-0 flex-1"
      />
      {stepper.value !== null && (
        <IconButton
          type="button"
          label={`Clear ${stepper.label.toLowerCase()}`}
          className="shrink-0 text-muted-foreground"
          onClick={() => {
            haptics.selection();
            onChange(null);
          }}
        >
          <X />
        </IconButton>
      )}
    </div>
  );
}
