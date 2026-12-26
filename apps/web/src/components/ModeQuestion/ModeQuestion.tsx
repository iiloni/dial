import { App } from '@capacitor/app';
import type { Mode } from '@dial/shared';
import { useRouterState } from '@tanstack/react-router';
import { ListChecks, type LucideIcon, SlidersHorizontal } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { Dialog } from 'radix-ui';
import { BrandLockup } from '@/components/BrandLockup/BrandLockup';
import { useBackHandler } from '@/lib/backButton';
import { useUnfinishedBrew } from '@/lib/brewDraft';
import { isBrewPath } from '@/lib/brewPath';
import { haptics } from '@/lib/haptics';
import { MODES } from '@/lib/modes';
import { curves } from '@/lib/motion';
import { tasteQuestion } from '@/lib/tasteQuestion';
import { updateUserSettings, useModeUnchosen } from '@/lib/userSettings';

const ICONS: Record<Mode, LucideIcon> = { guided: ListChecks, streamlined: SlidersHorizontal };

/**
 * The first thing a new account is asked, over whatever page is open (docs/spec.md, "First run").
 * One tap answers it and nothing else closes it. It can come late, to a device that was offline
 * when it opened: it then waits for a brew that is on its way, and for how it tasted.
 */
export function ModeQuestion() {
  const unchosen = useModeUnchosen();
  const isBrewing = useRouterState({ select: ({ location }) => isBrewPath(location.pathname) });
  const unfinished = useUnfinishedBrew();
  const isTasting = tasteQuestion.use() !== null;
  const open = unchosen && !(isBrewing && unfinished) && !isTasting;
  // Leaves the app, as from a main page. What the question covers is not Back's to close.
  useBackHandler(open, () => void App.minimizeApp());
  return (
    <Dialog.Root open={open}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Content
              asChild
              forceMount
              aria-describedby={undefined}
              onEscapeKeyDown={(event) => event.preventDefault()}
              onOpenAutoFocus={(event) => {
                // The question is read out, and neither answer looks chosen.
                event.preventDefault();
                if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
              }}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                document.getElementById('main-content')?.focus({ preventScroll: true });
              }}
            >
              <motion.div
                data-mode-question=""
                className="fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-background outline-none"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={curves.fade}
              >
                <Question />
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}

function Question() {
  return (
    <div className="@container mx-auto flex min-h-full w-full max-w-2xl flex-col items-center justify-center gap-6 pt-[max(1.5rem,var(--safe-top))] pr-[max(1rem,var(--safe-right))] pb-[max(1.5rem,var(--safe-bottom))] pl-[max(1rem,var(--safe-left))] short:gap-4 short:pt-[max(1rem,var(--safe-top))] short:pb-[max(1rem,var(--safe-bottom))]">
      <BrandLockup iconSize={36} />
      <Dialog.Title className="wrap-break-word max-w-full text-balance text-center font-bold font-display text-3xl leading-tight tracking-[-0.02em] short:text-2xl">
        How do you want to use Dial?
      </Dialog.Title>
      <div className="grid w-full max-w-md gap-3 @min-[22.7rlh]:max-w-none @min-[22.7rlh]:grid-cols-2">
        {MODES.map(({ value, label, description }) => {
          const Icon = ICONS[value];
          return (
            <button
              key={value}
              type="button"
              onClick={() => {
                haptics.selection();
                updateUserSettings({ mode: value });
              }}
              className="flex min-w-0 items-start gap-4 rounded-3xl border bg-card p-5 text-left text-card-foreground outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:ring-[3px] focus-visible:ring-ring/60 active:bg-foreground/[0.06] @max-[10.7rlh]:flex-col @min-[22.7rlh]:flex-col short:p-4"
            >
              <Icon className="mt-0.5 size-6 shrink-0 text-brand" aria-hidden />
              <span className="flex min-w-0 flex-col gap-1">
                <span className="wrap-break-word font-display font-semibold text-xl leading-tight">
                  {label}
                </span>
                <span className="text-muted-foreground">{description}</span>
              </span>
            </button>
          );
        })}
      </div>
      <p className="text-center text-muted-foreground text-sm">
        You can change this in Settings at any time.
      </p>
    </div>
  );
}
