import { type ErrorComponentProps, Link, useRouter } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useLaunchScreenReady } from '@/lib/launchScreen';

const ACTION =
  'inline-flex min-h-11 items-center rounded-md bg-primary px-5 font-medium text-primary-foreground text-sm';

function Message({ title, children }: { title: string; children: ReactNode }) {
  useLaunchScreenReady(true);
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 p-4 text-center">
      <h1 className="font-bold text-2xl">{title}</h1>
      {children}
    </main>
  );
}

export function RootError({ error }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <Message title="Something went wrong">
      <p className="max-w-md text-muted-foreground text-sm">
        {error instanceof Error ? error.message : String(error)}
      </p>
      {/* `reset` alone shows the same error again: the failed route has to load again. */}
      <button type="button" onClick={() => router.invalidate()} className={ACTION}>
        Try again
      </button>
    </Message>
  );
}

export function RootNotFound() {
  return (
    <Message title="Page not found">
      <p className="max-w-md text-muted-foreground text-sm">There is nothing at this address.</p>
      <Link to="/" className={ACTION}>
        Go to the start page
      </Link>
    </Message>
  );
}
