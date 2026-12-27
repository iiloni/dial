import {
  API_PROTOCOL_HEADER,
  type CreateBag,
  type CreateBrew,
  type CreateBrewer,
  type CreateBurrZeroEvent,
  type CreateCaffeineEntry,
  type CreateCoffee,
  type CreateFreezeInterval,
  type CreateGrinder,
  healthSchema,
  type TxidResponse,
  txidResponseSchema,
  type UpdateBag,
  type UpdateBar,
  type UpdateBrew,
  type UpdateBrewer,
  type UpdateBurrZeroEvent,
  type UpdateCaffeineEntry,
  type UpdateCoffee,
  type UpdateFreezeInterval,
  type UpdateGrinder,
  type UpdateUserSettings,
} from '@dial/shared';
import { z } from 'zod';
import { getAuthToken } from './auth';
import { compatibleFetch } from './compatibility';
import { getServerUrl } from './serverUrl';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /**
     * Whether the Dial server itself turned the request down. A proxy or a captive portal in
     * front of it, or a server without the route, says nothing about the request.
     */
    readonly refused = false,
    /** Whether the Dial server gave the answer, also when it is no word on the request. */
    readonly isServers = refused,
  ) {
    super(message);
  }
}

/** Something other than the server answered a write, such as a proxy's sign-in page. */
export class UnexpectedAnswer extends Error {
  constructor(readonly isServers = false) {
    super('Unexpected answer to a write');
  }
}

const refusal = z.object({ error: z.unknown().refine((error) => error !== undefined) });

/** Whether Dial itself gave this answer. A gateway can answer JSON with an error too, but not with this. */
const isServers = (response: Response) => response.headers.has(API_PROTOCOL_HEADER);

/** Whether it is Dial's, and a word on the request. */
function isRefusal(response: Response, body: string) {
  if (!isServers(response)) return false;
  try {
    return refusal.safeParse(JSON.parse(body)).success;
  } catch {
    return false;
  }
}

/** A connection that hangs would otherwise hold up every write queued behind it. */
const WRITE_TIMEOUT_MS = 30_000;

/** Sends a write. All of them are safe to send again (docs/sync.md). */
async function write(method: string, path: string, body?: object): Promise<TxidResponse> {
  const token = getAuthToken();
  const response = await compatibleFetch(`${getServerUrl()}/api${path}`, {
    method,
    // Only the token says whose request this is; the cookie can be another account's.
    credentials: 'omit',
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new ApiError(response.status, text, isRefusal(response, text), isServers(response));
  }
  // That is no word on the write, so it is an error to retry rather than a Zod one, which would
  // drop it.
  const answer = txidResponseSchema.safeParse(await response.json().catch(() => null));
  if (!answer.success) throw new UnexpectedAnswer(isServers(response));
  return answer.data;
}

export const api = {
  health: async (signal?: AbortSignal) => {
    const response = await fetch('/api/health', { cache: 'no-store', signal });
    if (!response.ok) throw new Error(`The server answered ${response.status}`);
    return healthSchema.parse(await response.json());
  },
  updateBar: (body: UpdateBar) => write('PATCH', '/bar', body),
  updateUserSettings: (body: UpdateUserSettings) => write('PATCH', '/user-settings', body),
  createGrinder: (body: CreateGrinder) => write('POST', '/grinders', body),
  updateGrinder: (id: string, body: UpdateGrinder) => write('PATCH', `/grinders/${id}`, body),
  deleteGrinder: (id: string) => write('DELETE', `/grinders/${id}`),
  createBurrZeroEvent: (body: CreateBurrZeroEvent) => write('POST', '/burr-zero-events', body),
  updateBurrZeroEvent: (id: string, body: UpdateBurrZeroEvent) =>
    write('PATCH', `/burr-zero-events/${id}`, body),
  deleteBurrZeroEvent: (id: string) => write('DELETE', `/burr-zero-events/${id}`),
  createBrewer: (body: CreateBrewer) => write('POST', '/brewers', body),
  updateBrewer: (id: string, body: UpdateBrewer) => write('PATCH', `/brewers/${id}`, body),
  deleteBrewer: (id: string) => write('DELETE', `/brewers/${id}`),
  createCoffee: (body: CreateCoffee) => write('POST', '/coffees', body),
  updateCoffee: (id: string, body: UpdateCoffee) => write('PATCH', `/coffees/${id}`, body),
  deleteCoffee: (id: string) => write('DELETE', `/coffees/${id}`),
  createBag: (body: CreateBag) => write('POST', '/bags', body),
  updateBag: (id: string, body: UpdateBag) => write('PATCH', `/bags/${id}`, body),
  deleteBag: (id: string) => write('DELETE', `/bags/${id}`),
  createFreezeInterval: (body: CreateFreezeInterval) => write('POST', '/freeze-intervals', body),
  updateFreezeInterval: (id: string, body: UpdateFreezeInterval) =>
    write('PATCH', `/freeze-intervals/${id}`, body),
  deleteFreezeInterval: (id: string) => write('DELETE', `/freeze-intervals/${id}`),
  createBrew: (body: CreateBrew) => write('POST', '/brews', body),
  updateBrew: (id: string, body: UpdateBrew) => write('PATCH', `/brews/${id}`, body),
  createCaffeineEntry: (body: CreateCaffeineEntry) => write('POST', '/caffeine-entries', body),
  updateCaffeineEntry: (id: string, body: UpdateCaffeineEntry) =>
    write('PATCH', `/caffeine-entries/${id}`, body),
};
