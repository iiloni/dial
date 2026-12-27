import { CloudAlert, CloudOff, CloudUpload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ConfirmDialog/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { endExpiredSession } from '@/lib/auth';
import { prepareToLeavePage, StayError } from '@/lib/leavePage';
import { type BlockedChange, type SyncStatus, useSyncStatus } from '@/lib/syncStatus';

/** Most changes arrive well within this, and nothing should blink for each of them. */
const SLOW_MS = 1000;

const changesAre = (count: number) => (count === 1 ? '1 change is' : `${count} changes are`);

const waitingBehind = (count: number) =>
  count < 1 ? '' : count === 1 ? ' 1 change waits behind it.' : ` ${count} changes wait behind it.`;

/** What discarding a change does here (`discardBlockedWrite`). */
const LOSES: Record<BlockedChange['kind'], string> = {
  made: 'It was never saved on your server, so it goes from this device too, with what you did since that needs it.',
  changed: 'This change is undone. What you changed after it stays.',
  deleted: 'What you deleted comes back, with anything you deleted since that it needs.',
};

/** Why changes do not reach the server, or null when they do. */
function problemOf({
  pending,
  offline,
  signedOut,
  incompatibility,
  sharedTab,
  blocked,
}: SyncStatus) {
  const kept = pending > 0 ? ` ${changesAre(pending)} kept on this device until then.` : '';
  if (signedOut)
    return {
      icon: CloudAlert,
      title: 'Signed out',
      body: `Sign in again to keep this device in sync.${kept}`,
    };
  if (incompatibility === 'client-too-old')
    return {
      icon: CloudAlert,
      title: 'Update the app to sync',
      body: `Your server needs a newer version of Dial.${kept}`,
    };
  if (incompatibility === 'server-too-old')
    return {
      icon: CloudAlert,
      title: 'Update the server to sync',
      body: `This version of Dial needs a newer server.${kept}`,
    };
  if (blocked && !offline)
    return {
      icon: CloudAlert,
      title: 'Blocked',
      body: `Something between this device and your server, such as a firewall, refuses ${blocked.title}. It is kept on this device and tried again.${waitingBehind(pending - 1)}`,
      // Not in the cases above, where nothing is sent.
      discards: blocked,
    };
  if (!offline) return null;
  return {
    icon: CloudOff,
    title: sharedTab ? 'Offline · use the other tab' : 'Offline',
    body: sharedTab
      ? `Dial is open in another tab, and only that one can save changes offline.${kept}`
      : `Dial syncs again once it reaches your server.${kept}`,
  };
}

/**
 * In the header while changes are not reaching the server, and nowhere when they are. It says why,
 * in words where the header has room for them and by an icon and a count where it has not; a press
 * tells more. An expired session waits here rather than leaving for the sign-in page by itself,
 * which would drop an open draft.
 */
export function SyncIndicator() {
  const status = useSyncStatus();
  const { pending, signedOut, blocked } = status;
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  /** The change the question is about, which stays there while the question closes. */
  const [asked, setAsked] = useState<BlockedChange | null>(null);
  const [asking, setAsking] = useState(false);
  /** By its id: the next one may be blocked before the rest of them is sent. */
  const [discarding, setDiscarding] = useState<string | null>(null);
  const blockedId = blocked?.id;
  // It got through, or is gone. The question must not come back with the next change.
  // biome-ignore lint/correctness/useExhaustiveDependencies: resets whenever the change does.
  useEffect(() => setAsking(false), [blockedId]);
  async function discard() {
    if (!asked) return;
    setDiscarding(asked.id);
    try {
      const { discardBlockedWrite } = await import('@/lib/collections');
      await discardBlockedWrite(asked.id);
    } catch (reason) {
      console.warn('A blocked change could not be discarded.', reason);
      toast.error('The change could not be discarded', { description: 'Try again in a moment.' });
    } finally {
      setDiscarding((id) => (id === asked.id ? null : id));
    }
  }
  const problem = problemOf(status);
  const saving = !problem && pending > 0;
  const slow = useLasting(saving, SLOW_MS);
  const {
    icon: Icon,
    title,
    body,
  } = problem ?? {
    icon: CloudUpload,
    title: 'Saving…',
    body: `${changesAre(pending)} on the way to your server.`,
  };
  const words = problem && pending > 0 ? `${title} · ${pending} unsaved` : title;
  return (
    // No box of its own, so the toolbar has no gap for it while there is nothing to say.
    <span data-sync-indicator={problem || saving ? '' : undefined} className="contents">
      {/* Always there: a screen reader only announces what changes in a region it knows. */}
      <span role="status" className="sr-only">
        {problem && words}
      </span>
      {(problem || slow) && (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger
            ref={trigger}
            aria-label={words}
            className="fade-in-0 relative flex h-11 min-w-11 shrink-0 animate-in items-center justify-center gap-1.5 rounded-full outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring @min-[26.7rlh]:px-3 data-[state=open]:bg-accent"
          >
            <Icon className="size-5 shrink-0" aria-hidden />
            {pending > 0 && (
              <span
                aria-hidden
                className="absolute top-0.5 right-0 flex min-h-4 min-w-4 @min-[26.7rlh]:hidden items-center justify-center rounded-full bg-foreground px-1 font-semibold text-[0.625rem] text-background tabular-nums leading-none"
              >
                {pending > 99 ? '99+' : pending}
              </span>
            )}
            <span className="@min-[26.7rlh]:block hidden max-w-64 truncate text-sm tabular-nums">
              {words}
            </span>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            collisionPadding={12}
            aria-label={title}
            className="flex max-h-(--radix-popover-content-available-height) w-[min(calc(18rem*var(--text-zoom)),calc(100vw-1.5rem))] flex-col gap-2 overflow-y-auto p-4 [&>*]:shrink-0"
          >
            <p className="font-semibold">{title}</p>
            <p className="text-muted-foreground text-sm">{body}</p>
            {signedOut && <SignInAgain />}
            {problem?.discards && (
              <Button
                variant="outline"
                className="mt-1 self-end rounded-full"
                disabled={discarding === problem.discards.id}
                onClick={() => {
                  // Which the question gives the focus back to: this button is gone by then.
                  trigger.current?.focus();
                  setOpen(false);
                  setAsked(problem.discards);
                  setAsking(true);
                }}
              >
                Discard change…
              </Button>
            )}
          </PopoverContent>
        </Popover>
      )}
      <ConfirmDialog
        open={asking && blocked?.id === asked?.id}
        onOpenChange={setAsking}
        title={`Discard ${asked?.title}?`}
        description={
          asked &&
          `${LOSES[asked.kind]} This can't be undone.${pending > 1 ? ' The other changes are then sent.' : ''}`
        }
        confirm="Discard"
        cancel="Keep it"
        destructive
        onConfirm={() => void discard()}
      />
    </span>
  );
}

/** Leaves for the sign-in page once nothing would be lost by it, and says what holds it. */
function SignInAgain() {
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A page restored from the back/forward cache comes back with the button still disabled.
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) setLeaving(false);
    };
    window.addEventListener('pageshow', restored);
    return () => window.removeEventListener('pageshow', restored);
  }, []);
  async function signInAgain() {
    setLeaving(true);
    setError(null);
    try {
      await prepareToLeavePage();
      await endExpiredSession();
    } catch (reason) {
      setLeaving(false);
      setError(
        reason instanceof StayError
          ? reason.message
          : 'Changes are still being saved on this device. Try again in a moment.',
      );
    }
  }
  return (
    <>
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <Button className="mt-1 self-end" disabled={leaving} onClick={() => void signInAgain()}>
        Sign in again
      </Button>
    </>
  );
}

/** Whether `on` has held for a while without a break. */
function useLasting(on: boolean, ms: number) {
  const [lasting, setLasting] = useState(false);
  useEffect(() => {
    if (!on) return;
    const timer = window.setTimeout(() => setLasting(true), ms);
    return () => {
      window.clearTimeout(timer);
      setLasting(false);
    };
  }, [on, ms]);
  return on && lasting;
}
