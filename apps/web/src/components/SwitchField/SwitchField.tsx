import { type ReactNode, useId } from 'react';
import { Switch } from '@/components/ui/switch';
import { haptics } from '@/lib/haptics';

/** Something on or off in a form, with a line that says what that means. */
export function SwitchField({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex min-h-11 items-center gap-3">
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="block font-medium text-sm">
          {label}
        </label>
        <p id={`${id}-hint`} className="text-muted-foreground text-sm tabular-nums">
          {hint}
        </p>
      </div>
      <Switch
        id={id}
        aria-describedby={`${id}-hint`}
        checked={checked}
        onCheckedChange={(next) => {
          haptics.toggle();
          onChange(next);
        }}
      />
    </div>
  );
}
