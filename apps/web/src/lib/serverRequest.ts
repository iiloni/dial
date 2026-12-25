import { errorResponseSchema } from '@dial/shared';
import { getAuthToken } from './auth';
import { CompatibilityError, compatibleFetch } from './compatibility';
import { getServerUrl } from './serverUrl';

/** A request that needs the server's answer now failed. `status` is 0 when it was not reached. */
export class ServerRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }

  /** The server no longer lets this session do that. */
  get accessDenied() {
    return this.status === 401 || this.status === 403;
  }
}

async function failure(response: Response) {
  let parsed: unknown = null;
  try {
    parsed = await response.json();
  } catch {
    // Not from the API: a proxy's error page.
  }
  const error = errorResponseSchema.safeParse(parsed);
  return new ServerRequestError(
    response.status,
    error.success ? error.data.error : 'The server did not answer as expected.',
  );
}

/** Gives up after a while, and before that when the caller does. */
export function withTimeout(signal?: AbortSignal, ms = 20_000) {
  const timeout = AbortSignal.timeout(ms);
  if (!signal) return timeout;
  // Older browsers lack `AbortSignal.any`; the caller's signal alone still cancels.
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : signal;
}

/**
 * A plain request to the server as this page's account, for what needs its answer now: accounts,
 * users and updates. Rows are written through the outbox instead (`lib/collections.ts`).
 */
export async function serverRequest(
  path: string,
  { method = 'GET', body, signal }: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<unknown> {
  let response: Response;
  try {
    response = await compatibleFetch(`${getServerUrl()}/api${path}`, {
      method,
      cache: 'no-store',
      signal: withTimeout(signal),
      // Only the token says whose request this is; the cookie can be another account's.
      credentials: 'omit',
      headers: {
        Authorization: `Bearer ${getAuthToken() ?? ''}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error instanceof CompatibilityError) throw new ServerRequestError(426, error.message);
    throw new ServerRequestError(0, 'Could not reach the Dial server.');
  }
  if (!response.ok) throw await failure(response);
  return response.json();
}
