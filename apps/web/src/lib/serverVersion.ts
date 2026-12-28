import { type VersionInfo, versionInfoSchema } from '@dial/shared';
import { useCallback, useEffect, useState } from 'react';
import { getAuthToken } from './auth';
import { checkCompatibility, observeSignedOut } from './compatibility';
import { ServerRequestError, withTimeout } from './serverRequest';
import { getServerUrl } from './serverUrl';
import { createStore } from './store';
import { checkForWebUpdates } from './webUpdates';

const known = createStore<VersionInfo | null>(null);
/** What the server last said it runs, or null while it has not. */
export const useKnownServerVersion = known.use;

/**
 * Asks the server what it runs. Answered to an app of any protocol, so not a `serverRequest`, which
 * one too old cannot make.
 */
export async function fetchServerVersion(signal?: AbortSignal) {
  const headers = new Headers({ Authorization: `Bearer ${getAuthToken() ?? ''}` });
  const limit = withTimeout(signal, 10_000);
  const response = await fetch(`${getServerUrl()}/api/updates`, {
    cache: 'no-store',
    credentials: 'omit',
    headers,
    signal: limit,
  });
  await observeSignedOut(response, headers, limit);
  if (!response.ok)
    throw new ServerRequestError(response.status, 'Could not read the server version.');
  const version = versionInfoSchema.parse(await response.json());
  known.set(version);
  return version;
}

/** Why the server's version is not known. */
export type VersionFailure = 'unreachable' | 'signed-out' | 'refused';

const failureOf = (error: unknown): VersionFailure =>
  !(error instanceof ServerRequestError)
    ? 'unreachable'
    : error.status === 401
      ? 'signed-out'
      : 'refused';

/**
 * The release the server runs, and a way to look for a new one. `server` is null until it has
 * answered. `lib/updates` looks by itself; this is for the page that shows the result.
 */
export function useServerVersion() {
  const server = useKnownServerVersion();
  const [checking, setChecking] = useState(false);
  const [failed, setFailed] = useState<VersionFailure | null>(null);

  const check = useCallback(async (signal?: AbortSignal) => {
    setChecking(true);
    try {
      await Promise.all([
        fetchServerVersion(signal),
        checkCompatibility(true),
        checkForWebUpdates(),
      ]);
      if (signal?.aborted) return;
      setFailed(null);
    } catch (error) {
      if (!signal?.aborted) setFailed(failureOf(error));
    } finally {
      if (!signal?.aborted) setChecking(false);
    }
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    void check(abort.signal);
    return () => abort.abort();
  }, [check]);

  return { server, checking, failed, check: () => check() };
}
