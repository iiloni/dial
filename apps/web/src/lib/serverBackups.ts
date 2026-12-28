import {
  API_PROTOCOL_HEADER,
  API_PROTOCOL_VERSION,
  type BackupItem,
  type BackupOverview,
  type BackupSchedule,
  backupAccessSchema,
  backupItemSchema,
  backupOverviewSchema,
  backupStartedSchema,
  errorResponseSchema,
} from '@dial/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { adminRequest } from './admin';
import { getAuthToken } from './auth';
import { CompatibilityError, ensureCompatible, observeSignedOut } from './compatibility';
import { ServerRequestError } from './serverRequest';
import { getServerUrl } from './serverUrl';

/**
 * The server's backups, for its admins (ADR 0007). These are plain requests rather than
 * queued writes: a backup or a restore is something to do now, with the server answering.
 */
const url = (path: string) => `${getServerUrl()}/api/admin/backups${path}`;
const send = (path: string, method = 'GET', body?: unknown) =>
  adminRequest(`/backups${path}`, { method, body });

function uploadFailure({ status, responseText }: XMLHttpRequest) {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(responseText);
  } catch {
    // Not from the API: a proxy's error page.
  }
  const error = errorResponseSchema.safeParse(parsed);
  return new ServerRequestError(
    status,
    error.success
      ? error.data.error
      : status === 413
        ? 'The proxy in front of the server does not take a file this large.'
        : 'The server did not answer as expected.',
  );
}

const name = (backup: string) => `/${encodeURIComponent(backup)}`;

export const serverBackups = {
  overview: async () => backupOverviewSchema.parse(await send('')),
  create: async () => backupStartedSchema.parse(await send('', 'POST', {})),
  saveSchedule: (schedule: BackupSchedule) => send('/schedule', 'PUT', schedule),
  remove: (backup: string) => send(name(backup), 'DELETE'),
  restore: async (backup: string) =>
    backupStartedSchema.parse(await send(`${name(backup)}/restore`, 'POST')),
  /**
   * Saves a backup through a plain link, so the browser streams it to disk whatever its
   * size. The link carries a short-lived ticket in place of the bearer token.
   */
  download: async (backup: string) => {
    const { access } = backupAccessSchema.parse(await send(`${name(backup)}/access`));
    const link = document.createElement('a');
    link.href = url(`${name(backup)}/download?access=${encodeURIComponent(access)}`);
    link.download = backup;
    link.click();
  },
  /** Sends an archive to the server, which checks it and adds it to the list. */
  upload: async (file: Blob, onProgress: (sent: number, total: number) => void) => {
    try {
      await ensureCompatible();
    } catch (error) {
      throw error instanceof CompatibilityError
        ? new ServerRequestError(426, error.message)
        : new ServerRequestError(0, 'Could not reach the Dial server.');
    }
    return new Promise<BackupItem>((resolve, reject) => {
      // XMLHttpRequest rather than fetch, which cannot report how much has been sent.
      const request = new XMLHttpRequest();
      request.open('POST', url('/upload'));
      const sent = {
        Authorization: `Bearer ${getAuthToken() ?? ''}`,
        'Content-Type': 'application/octet-stream',
        [API_PROTOCOL_HEADER]: String(API_PROTOCOL_VERSION),
      };
      for (const [key, value] of Object.entries(sent)) request.setRequestHeader(key, value);
      request.upload.onprogress = (event) => onProgress(event.loaded, event.total);
      request.onerror = () => reject(new ServerRequestError(0, 'The upload was interrupted.'));
      request.onload = async () => {
        if (request.status === 401) {
          const mark = request.getResponseHeader(API_PROTOCOL_HEADER);
          const headers = new Headers(mark === null ? undefined : { [API_PROTOCOL_HEADER]: mark });
          try {
            await observeSignedOut(new Response(null, { status: 401, headers }), new Headers(sent));
          } catch {
            reject(new ServerRequestError(0, 'Could not reach the Dial server.'));
            return;
          }
        }
        if (request.status < 200 || request.status >= 300) {
          reject(uploadFailure(request));
          return;
        }
        try {
          resolve(backupItemSchema.parse(JSON.parse(request.responseText)));
        } catch {
          reject(new ServerRequestError(request.status, 'The server did not answer as expected.'));
        }
      };
      request.send(file);
    });
  },
};

export type ServerBackupsState =
  | { status: 'loading' }
  /** The server could not be reached, or did not answer as expected. */
  | { status: 'unavailable' }
  /** The server is replacing its data and answers nothing else until it is done. */
  | { status: 'restoring' }
  | { status: 'ready'; overview: BackupOverview };

const POLL_MS = 1500;

/**
 * The backups page's view of the server. It polls while a backup or restore runs, and while
 * the server is refusing requests during a restore. `onAccessDenied` runs when this account
 * is no longer an admin, as after a restore from before it was one. A session that ended goes
 * to the sign-in page by itself (`adminRequest`).
 */
export function useServerBackups(onAccessDenied: () => void) {
  const [state, setState] = useState<ServerBackupsState>({ status: 'loading' });
  const timer = useRef<number | undefined>(undefined);
  const mounted = useRef(true);
  const restoring = useRef(false);

  const refresh = useCallback(async () => {
    window.clearTimeout(timer.current);
    let next: ServerBackupsState;
    let again = false;
    try {
      const overview = await serverBackups.overview();
      next = { status: 'ready', overview };
      again = overview.running !== null;
      restoring.current = false;
    } catch (error) {
      const status = error instanceof ServerRequestError ? error.status : 0;
      if (error instanceof ServerRequestError && error.accessDenied) {
        if (mounted.current) onAccessDenied();
        return;
      }
      // The server turns everyone away during a restore. A connection that drops on the way
      // does not mean that it has ended.
      if (status === 503) restoring.current = true;
      again = restoring.current;
      next = { status: restoring.current ? 'restoring' : 'unavailable' };
    }
    if (!mounted.current) return;
    setState(next);
    if (again) timer.current = window.setTimeout(() => void refresh(), POLL_MS);
  }, [onAccessDenied]);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    return () => {
      mounted.current = false;
      window.clearTimeout(timer.current);
    };
  }, [refresh]);

  /** Shows a restore as under way at once, before the next poll finds the server busy. */
  const expectRestore = useCallback(() => {
    restoring.current = true;
    setState({ status: 'restoring' });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void refresh(), POLL_MS);
  }, [refresh]);

  return { state, refresh, expectRestore };
}
