import { API_PROTOCOL_HEADER, API_PROTOCOL_VERSION } from '@dial/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./serverUrl', () => ({ getServerUrl: () => 'https://dial.example' }));
const auth = vi.hoisted(() => ({ token: 'token', endExpiredSession: vi.fn() }));
vi.mock('./auth', () => ({
  getAuthToken: () => auth.token,
  endExpiredSession: auth.endExpiredSession,
}));

const SHAPE = 'https://dial.example/api/shapes/bags';
const mark = { [API_PROTOCOL_HEADER]: String(API_PROTOCOL_VERSION) };
const range = { min: API_PROTOCOL_VERSION, max: API_PROTOCOL_VERSION };
const proxys = () => new Response('<html><h1>401</h1></html>', { status: 401 });
const servers = () => Response.json({ error: 'Unauthorized' }, { status: 401, headers: mark });
const standing = () => Response.json({ user: { id: 'ann' }, session: {} }, { headers: mark });
const ended = () => Response.json(null, { headers: mark });
const held = () => new Promise<Response>(() => {});

/** What answers each kind of request. */
let session: () => Response | Promise<Response>;
let data: (path: string) => Response | Promise<Response>;
let check: () => Response | Promise<Response>;
const fetcher = vi.fn(async (input: string | URL | Request, _init?: RequestInit) => {
  const { pathname } = new URL(input instanceof Request ? input.url : input);
  if (pathname === '/api/compatibility') return check();
  if (pathname === '/api/auth/get-session') return session();
  return data(pathname);
});
const questions = () =>
  fetcher.mock.calls.filter(([input]) => String(input).endsWith('/get-session'));

/** The same answer for a backup's upload, which does not go through `fetch`. */
class FakeUpload {
  status = 0;
  responseText = '';
  headers = new Headers();
  upload = {};
  onload = () => {};
  open() {}
  setRequestHeader() {}
  getResponseHeader(name: string) {
    return this.headers.get(name);
  }
  async send() {
    const response = await data('/api/backups');
    this.status = response.status;
    this.responseText = await response.text();
    this.headers = response.headers;
    this.onload();
  }
}

beforeEach(() => {
  vi.resetModules();
  auth.token = 'token';
  auth.endExpiredSession.mockReset();
  fetcher.mockClear();
  vi.stubGlobal('fetch', fetcher);
  vi.stubGlobal('XMLHttpRequest', FakeUpload);
  session = standing;
  data = proxys;
  check = () => Response.json(range, { headers: mark });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function app() {
  const { api } = await import('./api');
  const { adminApi } = await import('./admin');
  const { serverBackups } = await import('./serverBackups');
  const { serverRequest } = await import('./serverRequest');
  const { fetchServerVersion } = await import('./serverVersion');
  const { compatibleShapeFetch } = await import('./compatibility');
  const { getSyncStatus } = await import('./syncStatus');
  const requests = {
    'a synced table': () => {
      const stop = new AbortController();
      // One that waits for a sign-in does not settle by itself.
      setTimeout(() => stop.abort(new Error('Waits for a sign-in')), 200);
      const headers = { Authorization: 'Bearer token' };
      return compatibleShapeFetch(SHAPE, { headers, signal: stop.signal });
    },
    'a change': () => api.updateBar({ timeZone: 'Asia/Tokyo' }),
    'version discovery': () => fetchServerVersion(),
    'a backup that is uploaded': () => serverBackups.upload(new Blob(['a']), () => {}),
    'the account’s sessions': () => serverRequest('/account/sessions'),
    // One that goes to the sign-in page does not settle either.
    'an admin page': () =>
      Promise.race([
        adminApi.invites(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Leaves')), 200)),
      ]),
  };
  const fails = (kind: keyof typeof requests): Promise<unknown> =>
    requests[kind]().then(
      () => expect.unreachable(),
      (error: unknown) => error,
    );
  return { fails, compatibleShapeFetch, getSyncStatus };
}

const kinds = [
  'a synced table',
  'a change',
  'version discovery',
  'a backup that is uploaded',
  'the account’s sessions',
  'an admin page',
] as const;

it.each(kinds)('takes a proxy’s 401 to %s for a server out of reach', async (kind) => {
  const { fails, getSyncStatus } = await app();
  const error = await fails(kind);
  // As without a connection, which every caller tries again or says so.
  if (['a synced table', 'a change', 'version discovery'].includes(kind))
    expect(error).toBeInstanceOf(TypeError);
  else expect(error).toMatchObject({ status: 0, accessDenied: false });
  expect(getSyncStatus().signedOut).toBe(false);
  expect(auth.endExpiredSession).not.toHaveBeenCalled();
});

it.each(kinds)('ends the session at once over the server’s own 401 to %s', async (kind) => {
  data = servers;
  const { fails, getSyncStatus } = await app();
  await fails(kind);
  expect(getSyncStatus().signedOut).toBe(true);
  expect(auth.endExpiredSession).toHaveBeenCalledTimes(kind === 'an admin page' ? 1 : 0);
  expect(questions()).toHaveLength(0);
});

it.each(kinds)('finds an ended session behind a proxy’s own 401 page to %s', async (kind) => {
  session = ended;
  const { fails, getSyncStatus } = await app();
  await fails(kind);
  expect(getSyncStatus().signedOut).toBe(true);
  expect(auth.endExpiredSession).toHaveBeenCalledTimes(kind === 'an admin page' ? 1 : 0);
});

it.each([
  ['refuses the question too', proxys],
  ['answers it with a page', () => new Response('<html></html>')],
  ['is replaced by a server that is away', () => new Response(null, { status: 502 })],
  ['loses it', () => Promise.reject(new TypeError('Failed to fetch'))],
])('keeps the session when what gave the 401 %s', async (_, answer) => {
  session = answer;
  const { fails, getSyncStatus } = await app();
  expect(await fails('a change')).toBeInstanceOf(TypeError);
  expect(getSyncStatus().signedOut).toBe(false);
});

it('asks once for all that are refused together, and as this account alone', async () => {
  const { fails } = await app();
  await Promise.all([fails('a change'), fails('a synced table'), fails('the account’s sessions')]);
  expect(questions()).toHaveLength(1);
  const [[, init] = []] = questions();
  // Never as whichever account the browser's cookie is for.
  expect(init).toMatchObject({ credentials: 'omit', cache: 'no-store' });
  expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer token');
});

it('says nothing of a token that was replaced while the server was asked', async () => {
  session = () => {
    auth.token = 'new';
    return ended();
  };
  const { fails, getSyncStatus } = await app();
  await fails('a change');
  expect(getSyncStatus().signedOut).toBe(false);
});

it('waits for the answer no longer than the request itself may take', async () => {
  session = held;
  const { fails } = await app();
  expect(await fails('a synced table')).toMatchObject({ message: 'Waits for a sign-in' });
});

it('stays offline while a proxy refuses the tables but lets the check through', async () => {
  const { fails, compatibleShapeFetch, getSyncStatus } = await app();
  const { areShapesRefused } = await import('./compatibility');
  await fails('a synced table');
  expect(getSyncStatus().offline).toBe(true);
  expect(areShapesRefused()).toBe(true);
  // The next try asks the check first, which works.
  await fails('a synced table');
  expect(getSyncStatus().offline).toBe(true);
  data = () => new Response('[]', { headers: { ...mark, 'electric-handle': '1' } });
  expect((await compatibleShapeFetch(SHAPE)).status).toBe(200);
  expect(getSyncStatus()).toMatchObject({ offline: false, signedOut: false });
  expect(areShapesRefused()).toBe(false);
});

describe('once the server holds the request of a shape that was refused, as while nothing changes', () => {
  const lost = () => Promise.reject(new TypeError('Failed to fetch'));
  const OTHER = 'https://dial.example/api/shapes/coffees';

  /** Two shapes, the first of which a proxy has refused. */
  async function refused() {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { compatibleShapeFetch, getSyncStatus } = await app();
    const { areShapesRefused } = await import('./compatibility');
    const stop = new AbortController();
    const ask = (url = SHAPE) => {
      const answer = compatibleShapeFetch(url, { signal: stop.signal });
      answer.catch(() => {});
      return answer;
    };
    await expect(ask()).rejects.toBeInstanceOf(TypeError);
    expect(getSyncStatus().offline).toBe(true);
    expect(areShapesRefused()).toBe(true);
    return { ask, stop, getSyncStatus, areShapesRefused };
  }

  it('is no longer offline', async () => {
    const { ask, getSyncStatus } = await refused();
    data = held;
    void ask();
    await vi.advanceTimersByTimeAsync(1900);
    expect(getSyncStatus().offline).toBe(true);
    await vi.advanceTimersByTimeAsync(200);
    expect(getSyncStatus().offline).toBe(false);
  });

  it('stays offline until the last shape that was refused is let through', async () => {
    const { ask, getSyncStatus, areShapesRefused } = await refused();
    await expect(ask(OTHER)).rejects.toBeInstanceOf(TypeError);
    data = (path) => (path.endsWith('/bags') ? held() : proxys());
    void ask();
    await vi.advanceTimersByTimeAsync(3000);
    await expect(ask(OTHER)).rejects.toBeInstanceOf(TypeError);
    await vi.advanceTimersByTimeAsync(3000);
    expect(getSyncStatus().offline).toBe(true);
    expect(areShapesRefused()).toBe(true);
    data = held;
    void ask(OTHER);
    await vi.advanceTimersByTimeAsync(2100);
    expect(getSyncStatus().offline).toBe(false);
  });

  it('leaves it to a change that waits to say that the app is online', async () => {
    const { ask, getSyncStatus } = await refused();
    const { addPendingWrite } = await import('./syncStatus');
    const { onServerBack } = await import('./compatibility');
    const back = vi.fn();
    onServerBack(back);
    addPendingWrite('queued');
    data = held;
    void ask();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(getSyncStatus().offline).toBe(true);
    // Nor is this a return, which would have the outbox send that change.
    expect(back).not.toHaveBeenCalled();
  });

  it('stays offline without a connection', async () => {
    const { ask, getSyncStatus } = await refused();
    data = held;
    void ask();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(getSyncStatus().offline).toBe(true);
  });

  it('stays offline while the server is slow to say whether the session stands', async () => {
    const { ask, stop, getSyncStatus, areShapesRefused } = await refused();
    session = held;
    const again = ask();
    await vi.advanceTimersByTimeAsync(9000);
    expect(getSyncStatus().offline).toBe(true);
    expect(areShapesRefused()).toBe(true);
    stop.abort(new Error('Called off'));
    await expect(again).rejects.toThrow('Called off');
  });

  it('counts a shape that is let through while the server is asked about the session for another', async () => {
    const { ask, getSyncStatus } = await refused();
    data = (path) => (path.endsWith('/bags') ? held() : proxys());
    void ask();
    await vi.advanceTimersByTimeAsync(1900);
    let answerSession = () => {};
    session = () =>
      new Promise((resolve) => {
        answerSession = () => resolve(standing());
      });
    const other = ask(OTHER);
    await vi.advanceTimersByTimeAsync(200);
    answerSession();
    await expect(other).rejects.toBeInstanceOf(TypeError);
    expect(getSyncStatus().offline).toBe(true);
    data = held;
    void ask(OTHER);
    await vi.advanceTimersByTimeAsync(2100);
    expect(getSyncStatus().offline).toBe(false);
  });

  it('stays offline until an answer when a shape failed for another reason', async () => {
    const { ask, getSyncStatus } = await refused();
    data = lost;
    await expect(ask(OTHER)).rejects.toBeInstanceOf(TypeError);
    data = held;
    void ask();
    void ask(OTHER);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(getSyncStatus().offline).toBe(true);
  });

  it('stays offline until an answer when the same shape failed for another reason since', async () => {
    const { ask, getSyncStatus, areShapesRefused } = await refused();
    data = lost;
    await expect(ask()).rejects.toBeInstanceOf(TypeError);
    expect(areShapesRefused()).toBe(false);
    data = held;
    void ask();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(getSyncStatus().offline).toBe(true);
  });

  it('does not count the time that the check before the request takes', async () => {
    const { ask, getSyncStatus } = await refused();
    let answerCheck = () => {};
    check = () =>
      new Promise((resolve) => {
        answerCheck = () => resolve(Response.json(range, { headers: mark }));
      });
    data = held;
    void ask();
    await vi.advanceTimersByTimeAsync(9000);
    expect(getSyncStatus().offline).toBe(true);
    answerCheck();
    await vi.advanceTimersByTimeAsync(1900);
    expect(getSyncStatus().offline).toBe(true);
    await vi.advanceTimersByTimeAsync(200);
    expect(getSyncStatus().offline).toBe(false);
  });

  it('is no longer offline after a proxy that refused the check too', async () => {
    const { ask, getSyncStatus, areShapesRefused } = await refused();
    check = proxys;
    await expect(ask()).rejects.toBeInstanceOf(Error);
    expect(areShapesRefused()).toBe(true);
    check = () => Response.json(range, { headers: mark });
    data = held;
    void ask();
    await vi.advanceTimersByTimeAsync(1900);
    expect(getSyncStatus().offline).toBe(true);
    await vi.advanceTimersByTimeAsync(200);
    expect(getSyncStatus().offline).toBe(false);
  });

  it('still counts it as refused until the server has given its rows', async () => {
    const { ask, getSyncStatus, areShapesRefused } = await refused();
    let answer = () => {};
    data = () =>
      new Promise((resolve) => {
        answer = () =>
          resolve(new Response('[]', { headers: { ...mark, 'electric-handle': '1' } }));
      });
    const asked = ask();
    await vi.advanceTimersByTimeAsync(2100);
    expect(getSyncStatus().offline).toBe(false);
    expect(areShapesRefused()).toBe(true);
    answer();
    await asked;
    expect(areShapesRefused()).toBe(false);
  });

  it('stays offline behind a proxy that takes a while to refuse', async () => {
    const { ask, getSyncStatus } = await refused();
    data = () => new Promise((resolve) => setTimeout(() => resolve(proxys()), 1500));
    const first = ask();
    await vi.advanceTimersByTimeAsync(1500);
    await expect(first).rejects.toBeInstanceOf(TypeError);
    data = () => new Promise((resolve) => setTimeout(() => resolve(proxys()), 2900));
    for (let tries = 0; tries < 3; tries += 1) {
      const again = ask();
      await vi.advanceTimersByTimeAsync(2800);
      expect(getSyncStatus().offline).toBe(true);
      await vi.advanceTimersByTimeAsync(100);
      await expect(again).rejects.toBeInstanceOf(TypeError);
    }
    data = held;
    void ask();
    await vi.advanceTimersByTimeAsync(5900);
    expect(getSyncStatus().offline).toBe(false);
  });
});
