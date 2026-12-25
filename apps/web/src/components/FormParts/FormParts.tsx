import { Button } from '@/components/ui/button';

/** Why a form was not sent, or what the server had against it. */
export function FormError({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className="text-destructive text-sm">
      {error}
    </p>
  ) : null;
}

/** The two buttons of a form in a sheet, for the sheet's `footer`, where they stay in reach. */
export function FormActions({
  form,
  label,
  pending = false,
  destructive = false,
  onCancel,
}: {
  /** The id of the form that `label` sends. */
  form: string;
  label: string;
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
        {pending ? 'One moment…' : label}
      </Button>
    </div>
  );
}
