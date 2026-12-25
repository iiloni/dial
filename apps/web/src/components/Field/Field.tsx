import { type ReactNode, useId } from 'react';

/** The ids that tie a field's input to its name and to what is said under it. */
export type FieldIds = {
  id: string;
  'aria-describedby': string | undefined;
  'aria-invalid': true | undefined;
};

/**
 * One thing to fill in, in a form: its name, the control, and a line under it that helps or says
 * what is wrong. A control that is not a single input, such as a `Stepper`, names itself and takes
 * no ids.
 */
export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: ReactNode;
  error?: string;
  children: ReactNode | ((ids: FieldIds) => ReactNode);
}) {
  const id = useId();
  const line = error ?? hint;
  const named = typeof children === 'function';
  const Label = named ? 'label' : 'p';
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Label
        className="font-medium text-sm"
        {...(named ? { htmlFor: id } : { 'aria-hidden': true })}
      >
        {label}
      </Label>
      {named
        ? children({
            id,
            'aria-describedby': line ? `${id}-line` : undefined,
            'aria-invalid': error ? true : undefined,
          })
        : children}
      {line && (
        <p
          id={`${id}-line`}
          {...(error && { role: 'alert' })}
          className={error ? 'text-destructive text-sm' : 'text-muted-foreground text-sm'}
        >
          {line}
        </p>
      )}
    </div>
  );
}
