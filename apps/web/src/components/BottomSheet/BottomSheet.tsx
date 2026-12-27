import { X } from 'lucide-react';
import {
  AnimatePresence,
  motion,
  useDragControls,
  useMotionValue,
  useReducedMotion,
} from 'motion/react';
import { Dialog } from 'radix-ui';
import { Fragment, type ReactNode, type RefObject, useCallback, useRef } from 'react';
import { IconButton } from '@/components/IconButton/IconButton';
import { ScrollBox } from '@/components/ui/scroll-area';
import { useBackHandler } from '@/lib/backButton';
import { useDesktop } from '@/lib/media';
import { springs } from '@/lib/motion';
import { leaveOwnEscape } from '@/lib/ownEscape';
import { useSwipeToDismiss } from '@/lib/useSwipeToDismiss';
import { cn } from '@/lib/utils';

type SheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
};

export const SHEET_TITLE =
  'wrap-break-word min-w-0 flex-1 text-balance font-display font-semibold text-xl leading-tight tracking-[-0.01em] outline-none';

/**
 * Something short over the page: Catch's glass sheet, with a centred dialog on desktop and
 * dragging confined to the grip. What scrolls is the content, between a title and a `footer` that
 * stay: put the buttons that finish the sheet there, so a short screen keeps them in reach.
 */
export function BottomSheet({
  title,
  footer,
  initialFocusRef,
  children,
  ...sheet
}: SheetProps & {
  title: string;
  footer?: ReactNode;
  initialFocusRef?: RefObject<HTMLElement | null>;
}) {
  useBackHandler(sheet.open, () => sheet.onOpenChange(false));
  return (
    <SheetFrame {...sheet} initialFocusRef={initialFocusRef}>
      <div className="flex shrink-0 items-center justify-between gap-1 pt-3 pr-3 pb-3 pl-5">
        <Dialog.Title className={SHEET_TITLE}>{title}</Dialog.Title>
        <Dialog.Close asChild>
          <IconButton label="Close">
            <X />
          </IconButton>
        </Dialog.Close>
      </div>
      <ScrollBox className="[--scrollbar-inset:0.25rem]" viewportClassName="px-5">
        {children}
      </ScrollBox>
      {footer && <div className="shrink-0 px-5 pt-3">{footer}</div>}
    </SheetFrame>
  );
}

/**
 * The sheet alone, for content that brings its own title and Close, as an open bag's view does
 * (`DetailView`). Everything else wants `BottomSheet`, which also closes on Android's Back.
 */
export function SheetFrame({
  open,
  onOpenChange,
  children,
  initialFocusRef,
  labelledBy,
  pull = false,
  behind = false,
  returnFocus,
  onClosed,
}: SheetProps & {
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** The element that names the sheet, where that is not a `Dialog.Title`. */
  labelledBy?: string;
  /** On a phone, a pull down from anywhere in it closes it, and not only one at the grip. */
  pull?: boolean;
  /**
   * Only drawn, in place, under a dialog that was open before it. As a dialog of its own it would
   * come after that one, and take its place in front, its touches, its focus and its Escape.
   */
  behind?: boolean;
  /** Moves the focus as the sheet closes, instead of back to what had it. */
  returnFocus?: () => void;
  /** Once it has slid away. */
  onClosed?: () => void;
}) {
  const opener = useRef<HTMLElement | null>(null);
  const content = useRef<HTMLDivElement>(null);
  const controls = useDragControls();
  const desktop = useDesktop();
  const reduced = useReducedMotion();
  const y = useMotionValue<number | string>(0);
  const pullRef = useSwipeToDismiss({
    dragY: y,
    onDismiss: () => onOpenChange(false),
    enabled: pull && open && !desktop && !behind,
  });
  const attach = useCallback(
    (element: HTMLDivElement | null) => {
      content.current = element;
      pullRef(element);
    },
    [pullRef],
  );
  const backdrop = (
    <motion.div
      className="fixed inset-0 z-50 bg-black/30"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: reduced ? 0 : 0.25 }}
    />
  );
  const panel = (
    <motion.div
      ref={attach}
      data-sheet=""
      className="glass-thick fixed right-[max(0.75rem,var(--safe-right))] bottom-(--sheet-bottom) left-[max(0.75rem,var(--safe-left))] z-50 mx-auto flex max-h-[min(85dvh,var(--sheet-room))] [--sheet-bottom:max(var(--safe-bottom),calc(var(--keyboard)+0.75rem))] [--sheet-room:calc(100dvh-var(--safe-top)-var(--sheet-bottom)-0.75rem)] max-w-md flex-col rounded-[28px] pb-4 outline-none short:max-h-(--sheet-room) md:top-1/2 md:bottom-auto md:-translate-y-1/2"
      initial={{ y: reduced ? 0 : desktop ? 16 : '110%', opacity: desktop ? 0 : 1 }}
      animate={{ y: 0, opacity: 1 }}
      exit={{ y: reduced ? 0 : desktop ? 16 : '110%', opacity: desktop ? 0 : 1 }}
      transition={reduced ? { duration: 0 } : springs.smooth}
      style={{ y }}
      drag={desktop ? false : 'y'}
      dragControls={controls}
      dragListener={false}
      dragConstraints={{ top: 0, bottom: 0 }}
      dragElastic={{ top: 0, bottom: 0.6 }}
      onDragEnd={(_, info) => {
        if (info.offset.y > 100 || info.velocity.y > 500) onOpenChange(false);
      }}
    >
      {labelledBy && !behind && (
        // Radix wants a title of its own to find.
        <Dialog.Title asChild>
          <span hidden />
        </Dialog.Title>
      )}
      <div
        aria-hidden
        className={cn('flex shrink-0 justify-center pt-2.5 pb-1 md:hidden', !pull && 'touch-none')}
        // A finger pulls the whole sheet, the grip too, where the sheet can be pulled.
        onPointerDown={(event) => {
          if (!pull || event.pointerType === 'mouse') controls.start(event);
        }}
      >
        <span className="h-1 w-9 rounded-full bg-foreground/20" />
      </div>
      {children}
    </motion.div>
  );
  if (behind)
    return (
      <AnimatePresence initial={false} onExitComplete={onClosed}>
        {open && (
          <Fragment key="behind">
            {backdrop}
            {panel}
          </Fragment>
        )}
      </AnimatePresence>
    );
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      {/* A sheet that is there from the start, after a reload or a fold, does not slide in. */}
      <AnimatePresence initial={false} onExitComplete={onClosed}>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount>
              {backdrop}
            </Dialog.Overlay>
            <Dialog.Content
              asChild
              forceMount
              aria-describedby={undefined}
              {...(labelledBy && { 'aria-labelledby': labelledBy })}
              onInteractOutside={(event) => {
                // An open view is rendered from outside the sheet (`DetailHost`), so Radix takes
                // what happens in it for something beside the sheet.
                const { target } = event.detail.originalEvent;
                if (!(target instanceof Element)) return;
                // A toast is over the sheet: its Undo leaves the sheet as it is.
                if (content.current?.contains(target) || target.closest('[data-sonner-toaster]'))
                  event.preventDefault();
              }}
              onEscapeKeyDown={leaveOwnEscape}
              onOpenAutoFocus={(event) => {
                const active = document.activeElement;
                opener.current =
                  active instanceof HTMLElement &&
                  active.matches('button, a') &&
                  !active.closest('[role=menu]')
                    ? active
                    : null;
                // Focusing the Close button would open its tooltip, which takes the first Escape.
                event.preventDefault();
                if (initialFocusRef?.current) initialFocusRef.current.focus();
                else if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
              }}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                if (returnFocus) returnFocus();
                else if (opener.current?.isConnected) opener.current.focus();
              }}
            >
              {panel}
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
