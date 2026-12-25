import { type ReactNode, type RefObject, useId, useRef, useState } from 'react';
import { BottomSheet } from '@/components/BottomSheet/BottomSheet';
import { FormActions } from '@/components/FormParts/FormParts';
import { haptics } from '@/lib/haptics';

/** What every form in a sheet is given by what opens it. */
export type FormSheetProps = {
  open: boolean;
  onClose: () => void;
};

/**
 * The frame of a form about gear. `children` gets whether to show what is wrong, which it does once
 * somebody has tried to save.
 */
export function FormSheet({
  open,
  title,
  label,
  isValid,
  summary,
  initialFocusRef,
  onSubmit,
  onCancel,
  children,
}: {
  open: boolean;
  title: string;
  /** What the button says. Null while there is nothing to save yet. */
  label: string | null;
  isValid: boolean;
  /** What saving does, in sight over the buttons. */
  summary?: ReactNode;
  initialFocusRef?: RefObject<HTMLElement | null>;
  onSubmit: () => void;
  onCancel: () => void;
  children: (tried: boolean) => ReactNode;
}) {
  const form = useId();
  const body = useRef<HTMLFormElement>(null);
  const [tried, setTried] = useState(false);
  const sent = useRef(false);

  function submit() {
    // A second tap reaches the form while it slides away.
    if (label === null || sent.current) return;
    if (isValid) {
      sent.current = true;
      onSubmit();
      return;
    }
    haptics.warning();
    setTried(true);
    requestAnimationFrame(() =>
      body.current?.querySelector('[role="alert"]')?.scrollIntoView({ block: 'center' }),
    );
  }

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => !next && onCancel()}
      title={title}
      initialFocusRef={initialFocusRef}
      footer={
        label === null ? undefined : (
          <div className="flex flex-col gap-3">
            {summary && (
              <div aria-live="polite" className="text-sm tabular-nums">
                {summary}
              </div>
            )}
            <FormActions form={form} label={label} onCancel={onCancel} />
          </div>
        )
      }
    >
      <form
        ref={body}
        id={form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        className="flex flex-col gap-5 pb-1"
      >
        {children(tried)}
      </form>
    </BottomSheet>
  );
}
