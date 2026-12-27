import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** Why a form was not sent, or what the server had against it. */
export function FormError({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className="text-destructive text-sm">
      {error}
    </p>
  ) : null;
}

/** One button, or two as wide as each other, under each other where a large font asks for it. */
export function ButtonRow({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn('flex flex-wrap gap-2 *:min-w-max *:flex-[1_1_40%]', className)}>
      {children}
    </div>
  );
}

/** The two buttons of a form in a sheet, for the sheet's `footer`, where they stay in reach. */
export function FormActions({
  form,
  label,
  busy = 'Saving…',
  pending = false,
  destructive = false,
  onCancel,
}: {
  /** The id of the form that `label` sends. */
  form: string;
  label: string;
  /** What `label` reads while `pending`. */
  busy?: string;
  pending?: boolean;
  destructive?: boolean;
  onCancel: () => void;
}) {
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Button type="button" variant="ghost" disabled={pending} onClick={onCancel}>
        Cancel
      </Button>
      <Button
        type="submit"
        form={form}
        variant={destructive ? 'destructive' : 'default'}
        disabled={pending}
      >
        {pending ? busy : label}
      </Button>
    </div>
  );
}
