import type { AccountSession } from '@dial/shared';
import { useEffect, useRef, useState } from 'react';
import { FormError } from '@/components/FormParts/FormParts';
import { SettingsRow, SettingsSection } from '@/components/SettingsSection/SettingsSection';
import { Button } from '@/components/ui/button';
import { accountApi, SESSION_ENDED } from '@/lib/account';
import { formatMoment } from '@/lib/admin';
import { useHour12 } from '@/lib/clock';
import { deviceName } from '@/lib/deviceName';
import { haptics } from '@/lib/haptics';
import { ServerRequestError } from '@/lib/serverRequest';

type Load =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; sessions: AccountSession[] };

/** What went wrong, for a request the server may have answered. */
function messageFor(failure: unknown) {
  if (!(failure instanceof ServerRequestError) || failure.status === 0)
    return 'Could not reach the Dial server. Check your connection and try again.';
  return failure.status === 401 ? SESSION_ENDED : failure.message;
}

/** Where the account is signed in, this device first, and signing the others out. */
export function AccountSessions() {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  /** The session being ended, or all the others. */
  const [ending, setEnding] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = useRef<HTMLUListElement>(null);
  useHour12();

  useEffect(() => {
    if (load.status !== 'loading') return;
    const abort = new AbortController();
    accountApi.sessions(abort.signal).then(
      (sessions) => {
        if (!abort.signal.aborted) setLoad({ status: 'ready', sessions });
      },
      (failure) => {
        if (!abort.signal.aborted) setLoad({ status: 'error', message: messageFor(failure) });
      },
    );
    return () => abort.abort();
  }, [load.status]);

  async function end(which: string, request: () => Promise<unknown>) {
    if (ending) return;
    setEnding(which);
    setError(null);
    try {
      await request();
      haptics.success();
      setLoad((now) =>
        now.status === 'ready'
          ? {
              ...now,
              sessions: now.sessions.filter(
                ({ id, current }) => current || (which !== 'others' && id !== which),
              ),
            }
          : now,
      );
      // Its button is gone with the row.
      list.current?.focus({ preventScroll: true });
    } catch (failure) {
      setError(messageFor(failure));
    } finally {
      setEnding(null);
    }
  }

  const sessions =
    load.status === 'ready'
      ? [...load.sessions].sort((a, b) => Number(b.current) - Number(a.current))
      : [];
  const others = sessions.filter(({ current }) => !current).length;
  return (
    <div className="flex flex-col gap-2">
      <SettingsSection
        title="Sessions"
        description="A device you sign out here can no longer sync. It keeps the copy it has until you sign out on it."
      >
        {load.status === 'loading' && (
          <p role="status" className="px-4 py-5 text-muted-foreground text-sm">
            Loading sessions…
          </p>
        )}
        {load.status === 'error' && (
          <SettingsRow roomy label="Could not load your sessions" description={load.message}>
            <Button variant="secondary" onClick={() => setLoad({ status: 'loading' })}>
              Retry
            </Button>
          </SettingsRow>
        )}
        {load.status === 'ready' && (
          <ul
            ref={list}
            tabIndex={-1}
            aria-label="Sessions"
            className="flex flex-col divide-y divide-foreground/[0.06] outline-none"
          >
            {sessions.map((session) => {
              const name = deviceName(session.userAgent);
              const since = formatMoment(session.createdAt);
              return (
                <li key={session.id} aria-label={session.current ? 'This device' : name}>
                  <SettingsRow roomy label={name} description={`Signed in ${since}`}>
                    {session.current ? (
                      <span className="shrink-0 text-muted-foreground text-sm">This device</span>
                    ) : (
                      <Button
                        variant="outline"
                        aria-label={`Sign out ${name}, signed in ${since}`}
                        disabled={ending !== null}
                        onClick={() =>
                          void end(session.id, () => accountApi.endSession(session.id))
                        }
                      >
                        Sign out
                      </Button>
                    )}
                  </SettingsRow>
                </li>
              );
            })}
          </ul>
        )}
        {others > 1 && (
          <div className="px-1 py-1">
            <Button
              variant="ghost"
              disabled={ending !== null}
              onClick={() => void end('others', accountApi.endOtherSessions)}
            >
              Sign out all other devices
            </Button>
          </div>
        )}
      </SettingsSection>
      <div className="px-4 empty:hidden">
        <FormError error={error} />
      </div>
    </div>
  );
}
