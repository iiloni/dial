import { API_PROTOCOL_HEADER, API_PROTOCOL_VERSION } from '@dial/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./serverUrl', () => ({ getServerUrl: () => 'https://dial.example' }));
const auth = vi.hoisted(() => ({ token: null as string | null }));
vi.mock('./auth', () => ({ getAuthToken: () => auth.token }));
const fetcher = vi.fn();
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
const compatible = { min: API_PROTOCOL_VERSION, max: API_PROTOCOL_VERSION };
const newer = { min: API_PROTOCOL_VERSION + 1, max: API_PROTOCOL_VERSION + 1 };
const bar = 'https://dial.example/api/bar';
const shape = 'https://dial.example/api/shapes/bars';
/** The server's own 401. `unauthorized.test.ts` has those of a proxy. */
const refused = () =>
  new Response('{}', {
    status: 401,
    headers: { [API_PROTOCOL_HEADER]: String(API_PROTOCOL_VERSION) },
  });
/** Electric's answer. */
const rows = (status = 200) =>
  new Response('[]', { status, headers: { 'electric-handle': 'handle' } });
beforeEach(() => {
  vi.resetModules();
  fetcher.mockReset();
  auth.token = null;
  vi.stubGlobal('fetch', fetcher);
});
afterEach(() => vi.unstubAllGlobals());

describe('client compatibility transport', () => {
  it('coalesces bootstrap checks and declares its protocol without losing auth headers', async () => {
    fetcher.mockImplementation(async (url: string) =>
      json(url.endsWith('/compatibility') ? compatible : {}),
    );
    const { compatibleFetch } = await import('./compatibility');
    await Promise.all([
      compatibleFetch(bar, { headers: { Authorization: 'Bearer token' } }),
      compatibleFetch('https://dial.example/api/admin/users'),
    ]);
    expect(
      fetcher.mock.calls.filter(([url]) => String(url).endsWith('/compatibility')),
    ).toHaveLength(1);
    const headers = fetcher.mock.calls.find(([url]) => url === bar)?.[1].headers as Headers;
    expect(headers.get(API_PROTOCOL_HEADER)).toBe(String(API_PROTOCOL_VERSION));
    expect(headers.get('Authorization')).toBe('Bearer token');
  });

  it('blocks a client that is too old before sending data', async () => {
    fetcher.mockResolvedValueOnce(json(newer));
    const { compatibleFetch, CompatibilityError } = await import('./compatibility');
    await expect(compatibleFetch(bar, { method: 'POST' })).rejects.toBeInstanceOf(
      CompatibilityError,
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
    const { getSyncStatus } = await import('./syncStatus');
    expect(getSyncStatus().incompatibility).toBe('client-too-old');
  });

  it('sends nothing to a proxy whose server is gone, and asks again the next time', async () => {
    fetcher.mockResolvedValueOnce(new Response('404 page not found', { status: 404 }));
    const { compatibleFetch, CompatibilityError } = await import('./compatibility');
    const { getSyncStatus } = await import('./syncStatus');
    const error = await compatibleFetch(bar, { method: 'POST' }).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(CompatibilityError);
    expect(getSyncStatus().incompatibility).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
    fetcher.mockResolvedValueOnce(json(compatible)).mockResolvedValueOnce(json({}));
    expect((await compatibleFetch(bar, { method: 'POST' })).status).toBe(200);
  });

  it.each([
    ['answers', async () => json(compatible), true],
    ['answers that it is newer', async () => json(newer), true],
    ['is behind a proxy without it', async () => new Response('404', { status: 404 }), false],
    ['is behind a sign-in page', async () => new Response('<h1>Sign in</h1>'), false],
    ['is out of reach', () => Promise.reject(new TypeError('Failed to fetch')), false],
  ] as const)('asks afresh whether the server is there, which %s', async (_, answer, there) => {
    fetcher.mockResolvedValueOnce(json(compatible)).mockImplementation(answer);
    const { checkCompatibility, compatibleFetch, isServerThere } = await import('./compatibility');
    await checkCompatibility();
    expect(await isServerThere()).toBe(there);
    expect(fetcher).toHaveBeenCalledTimes(2);
    if (there) return;
    // Nothing is sent before it answers again.
    await compatibleFetch(bar, { method: 'POST' }).catch(() => {});
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(String(fetcher.mock.lastCall?.[0])).toMatch(/\/compatibility$/);
  });

  it('detects an upgrade that races a successful bootstrap check', async () => {
    fetcher
      .mockResolvedValueOnce(json(compatible))
      .mockResolvedValueOnce(
        json({ code: 'INCOMPATIBLE_PROTOCOL', error: 'Update', protocol: newer }, 426),
      );
    const { compatibleFetch, CompatibilityError } = await import('./compatibility');
    await expect(compatibleFetch(bar)).rejects.toBeInstanceOf(CompatibilityError);
    const { getSyncStatus } = await import('./syncStatus');
    expect(getSyncStatus().incompatibility).toBe('client-too-old');
  });

  it('resumes once the server supports this client again', async () => {
    fetcher.mockResolvedValueOnce(json(newer));
    const { checkCompatibility, compatibleFetch } = await import('./compatibility');
    const { getSyncStatus } = await import('./syncStatus');
    await expect(compatibleFetch(bar)).rejects.toThrow('This app is older than the server');
    fetcher.mockResolvedValueOnce(json(compatible)).mockResolvedValueOnce(json({}));
    await checkCompatibility(true);
    expect(getSyncStatus().incompatibility).toBeNull();
    expect((await compatibleFetch(bar)).status).toBe(200);
  });

  it('reports a refused session, but not one this device has since replaced', async () => {
    const { compatibleFetch } = await import('./compatibility');
    const { getSyncStatus } = await import('./syncStatus');
    auth.token = 'new';
    fetcher.mockResolvedValueOnce(json(compatible)).mockImplementation(async () => refused());
    await compatibleFetch(bar, { headers: { Authorization: 'Bearer old' } });
    expect(getSyncStatus().signedOut).toBe(false);
    await compatibleFetch(bar, { headers: { Authorization: 'Bearer new' } });
    expect(getSyncStatus().signedOut).toBe(true);
  });

  it.each(['storage', 'pageshow'])(
    'carries on once another tab has stored a new token (%s)',
    async (event) => {
      auth.token = 'old';
      fetcher.mockResolvedValueOnce(json(compatible)).mockResolvedValueOnce(refused());
      const { compatibleShapeFetch } = await import('./compatibility');
      const { getSyncStatus } = await import('./syncStatus');
      const pending = compatibleShapeFetch(shape, { headers: { Authorization: 'Bearer old' } });
      await vi.waitFor(() => expect(getSyncStatus().signedOut).toBe(true));
      // Something else changed, or the account was signed out.
      window.dispatchEvent(new Event(event));
      expect(getSyncStatus().signedOut).toBe(true);
      auth.token = null;
      window.dispatchEvent(new Event(event));
      expect(getSyncStatus().signedOut).toBe(true);
      auth.token = 'new';
      fetcher.mockResolvedValueOnce(rows());
      window.dispatchEvent(new Event(event));
      expect(getSyncStatus().signedOut).toBe(false);
      expect((await pending).status).toBe(200);
      const sent = fetcher.mock.calls.slice(1).map(([, init]) => init.headers.get('Authorization'));
      expect(sent).toEqual(['Bearer old', 'Bearer new']);
    },
  );

  it.each([
    ['a proxy’s 403', () => new Response('Forbidden', { status: 403 })],
    ['a route a server does not have', () => json({ error: 'Shape not found' }, 404)],
    ['a 400', () => json({}, 400)],
    ['a sign-in page', () => new Response('<html>Sign in</html>')],
    [
      'an answer cut off halfway',
      () => {
        const cut = rows();
        vi.spyOn(cut, 'text').mockRejectedValue(new TypeError('network error'));
        return cut;
      },
    ],
  ])('has Electric try again after %s, rather than end the stream', async (_, answer) => {
    const { FetchError } = await import('@electric-sql/client');
    fetcher.mockResolvedValueOnce(json(compatible)).mockResolvedValueOnce(answer());
    const { compatibleShapeFetch } = await import('./compatibility');
    const { getSyncStatus } = await import('./syncStatus');
    const error = await compatibleShapeFetch(shape).then(
      () => null,
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(Error);
    // Which it takes for final.
    expect(error).not.toBeInstanceOf(FetchError);
    // The server is not answering.
    expect(getSyncStatus().offline).toBe(true);
  });

  it('is offline while a shape gets no answer, until rows arrive again', async () => {
    fetcher
      .mockResolvedValueOnce(json(compatible))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(json(compatible))
      .mockResolvedValueOnce(rows());
    const { compatibleShapeFetch } = await import('./compatibility');
    const { getSyncStatus } = await import('./syncStatus');
    // With nothing pending, or with a write that waits for this stream before the rest are sent.
    await expect(compatibleShapeFetch(shape)).rejects.toThrow('Failed to fetch');
    expect(getSyncStatus().offline).toBe(true);
    await compatibleShapeFetch(shape);
    expect(getSyncStatus().offline).toBe(false);
  });

  describe('says that the server is back', () => {
    const other = 'https://dial.example/api/shapes/userSettings';
    type Answer = () => Promise<Response>;
    const noAnswer: Answer = () => Promise.reject(new TypeError('Failed to fetch'));

    /** What answers the check and each shape's requests from now on, and who hears of a return. */
    async function listen() {
      const { compatibleShapeFetch, onServerBack } = await import('./compatibility');
      const answers: Record<'check' | 'bars' | 'settings', Answer> = {
        check: async () => json(compatible),
        bars: async () => rows(),
        settings: async () => rows(),
      };
      fetcher.mockImplementation((url: string) => {
        if (url.endsWith('/compatibility')) return answers.check();
        return url === other ? answers.settings() : answers.bars();
      });
      const back = vi.fn();
      const stop = onServerBack(back);
      const ask = (url: string) => compatibleShapeFetch(url).catch(() => {});
      return { answers, back, stop, ask };
    }

    it('once it answers the check, though it holds the shapes’ requests', async () => {
      const { answers, back, stop, ask } = await listen();
      await ask(shape);
      expect(back).not.toHaveBeenCalled();
      Object.assign(answers, { check: noAnswer, bars: noAnswer, settings: noAnswer });
      for (let tries = 0; tries < 3; tries += 1) await Promise.all([ask(shape), ask(other)]);
      expect(back).not.toHaveBeenCalled();

      answers.check = async () => json(compatible);
      let answer = (_: Response) => {};
      answers.bars = () =>
        new Promise((resolve) => {
          answer = resolve;
        });
      const held = ask(shape);
      await vi.waitFor(() => expect(back).toHaveBeenCalledOnce());
      // Not again for each shape that gets through after that.
      answer(rows());
      await held;
      answers.settings = async () => rows();
      await ask(other);
      expect(back).toHaveBeenCalledOnce();

      stop();
      answers.check = noAnswer;
      answers.bars = noAnswer;
      await ask(shape);
      await ask(shape);
      answers.check = async () => json(compatible);
      await ask(shape);
      expect(back).toHaveBeenCalledOnce();
    });

    it.each([
      ['no answer', noAnswer],
      ['an error of the server', async () => json({ error: 'No database' }, 500)],
      ['an answer of a proxy', async () => new Response('Bad gateway', { status: 502 })],
      [
        'a restore, which says when to come back',
        async () => new Response('{}', { status: 503, headers: { 'retry-after': '3' } }),
      ],
    ])('once a shape gets through after %s, though the check worked', async (_, failure) => {
      const { answers, back, ask } = await listen();
      Object.assign(answers, { bars: failure, settings: failure });
      for (let tries = 0; tries < 3; tries += 1) await Promise.all([ask(shape), ask(other)]);
      expect(back).not.toHaveBeenCalled();
      answers.bars = async () => rows();
      answers.settings = async () => rows();
      await Promise.all([ask(shape), ask(other)]);
      await ask(shape);
      expect(back).toHaveBeenCalledOnce();
    });

    it('once its database is back, though it holds the shapes’ live requests', async () => {
      const { back } = await listen();
      const { shapeFetch } = await import('./shapeFetch');
      const live = `${shape}?cursor=7&handle=1&live=true&offset=0_1`;
      let isAway = true;
      const asked: string[] = [];
      fetcher.mockImplementation(async (input: string | URL, init?: RequestInit) => {
        const url = new URL(input);
        if (url.pathname.endsWith('/compatibility')) return json(compatible);
        if (isAway) return json({ error: 'No database' }, 500);
        asked.push(url.search);
        // An answer that the browser kept would look like a return.
        expect(init?.cache).toBe('no-store');
        return url.searchParams.has('live') ? new Promise<Response>(() => {}) : rows();
      });
      await shapeFetch(live);
      await shapeFetch(live);
      expect(back).not.toHaveBeenCalled();
      isAway = false;
      const answer = shapeFetch(live);
      await vi.waitFor(() => expect(back).toHaveBeenCalledOnce());
      // Electric's client takes no answer to a live request without it.
      expect((await answer).headers.get('electric-cursor')).toBe('7');
      // What follows is held again, or a shape would ask without end.
      void shapeFetch(live);
      await vi.waitFor(() => expect(asked).toHaveLength(2));
      expect(asked).toEqual(['?cursor=7&handle=1&offset=0_1', new URL(live).search]);
      expect(back).toHaveBeenCalledOnce();
    });

    it('at most every half minute over shapes, and then though nothing is answered', async () => {
      vi.useFakeTimers();
      try {
        const { answers, back, ask } = await listen();
        (await import('./syncStatus')).addPendingWrite('queued');
        const comeBack = async (url: string, name: 'bars' | 'settings') => {
          answers[name] = noAnswer;
          await ask(url);
          answers[name] = async () => rows();
          await ask(url);
        };
        await comeBack(shape, 'bars');
        expect(back).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(20_000);
        await comeBack(other, 'settings');
        expect(back).toHaveBeenCalledOnce();
        await ask(shape);
        // The server can hold its next request for longer than this.
        await vi.advanceTimersByTimeAsync(9900);
        expect(back).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(100);
        expect(back).toHaveBeenCalledTimes(2);
        await ask(other);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(back).toHaveBeenCalledTimes(2);
        // The check is answered only by a server that is really back.
        answers.check = noAnswer;
        answers.bars = noAnswer;
        await ask(shape);
        await ask(shape);
        answers.check = async () => json(compatible);
        await ask(shape);
        expect(back).toHaveBeenCalledTimes(3);
      } finally {
        vi.useRealTimers();
      }
    });

    it('not later over a shape once anything is away again, or a proxy refuses the change', async () => {
      vi.useFakeTimers();
      try {
        const { answers, back, ask } = await listen();
        const { checkCompatibility, noteWriteRefused } = await import('./compatibility');
        (await import('./syncStatus')).addPendingWrite('queued');
        const comeBack = async () => {
          answers.bars = noAnswer;
          await ask(shape);
          answers.bars = async () => rows();
          await ask(shape);
        };
        await comeBack();
        expect(back).toHaveBeenCalledOnce();

        // Another shape is, whose own return then tells.
        await comeBack();
        answers.settings = noAnswer;
        await ask(other);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(back).toHaveBeenCalledOnce();
        answers.settings = async () => rows();
        await ask(other);
        expect(back).toHaveBeenCalledTimes(2);

        // The server is.
        await comeBack();
        const works = answers.check;
        answers.check = noAnswer;
        await checkCompatibility(true).catch(() => {});
        await vi.advanceTimersByTimeAsync(60_000);
        expect(back).toHaveBeenCalledTimes(2);
        answers.check = works;
        await checkCompatibility(true);
        expect(back).toHaveBeenCalledTimes(3);

        await vi.advanceTimersByTimeAsync(60_000);
        await comeBack();
        expect(back).toHaveBeenCalledTimes(4);
        await comeBack();
        noteWriteRefused(true);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(back).toHaveBeenCalledTimes(4);
      } finally {
        vi.useRealTimers();
      }
    });

    it('once 30 seconds are over, though the shape that told of the last return is held since', async () => {
      vi.useFakeTimers();
      try {
        const { answers, back } = await listen();
        (await import('./syncStatus')).addPendingWrite('queued');
        const { shapeFetch } = await import('./shapeFetch');
        let isAway = true;
        fetcher.mockImplementation(async (input: string | URL) => {
          const url = new URL(input);
          if (url.pathname.endsWith('/compatibility')) return answers.check();
          if (isAway) return json({ error: 'No database' }, 500);
          return url.searchParams.has('live') ? new Promise<Response>(() => {}) : rows();
        });
        const ask = (url: string) => void shapeFetch(`${url}?live=true&cursor=7`);
        const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
        ask(shape);
        await pass(0);
        isAway = false;
        ask(shape);
        await pass(0);
        expect(back).toHaveBeenCalledOnce();
        // The database goes away again, and comes back.
        await pass(5000);
        isAway = true;
        ask(shape);
        ask(other);
        await pass(0);
        isAway = false;
        ask(shape);
        ask(other);
        await pass(24_900);
        expect(back).toHaveBeenCalledOnce();
        await pass(100);
        expect(back).toHaveBeenCalledTimes(2);
        await pass(60_000);
        expect(back).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it('at once after a proxy has stopped refusing the change, whatever got through meanwhile', async () => {
      const { answers, ask } = await listen();
      const { canTellOfReturn, noteWriteRefused } = await import('./compatibility');
      const path = new URL(shape).pathname;
      const fail = async () => {
        answers.bars = noAnswer;
        await ask(shape);
      };
      noteWriteRefused(true);
      await fail();
      answers.bars = async () => rows();
      await ask(shape);
      await fail();
      // One whose live requests alone fail still has its limit.
      noteWriteRefused(true);
      expect(canTellOfReturn(path)).toBe(false);
      noteWriteRefused(false);
      expect(canTellOfReturn(path)).toBe(true);
    });

    it('once, when a return of the check and one of a shape were both too soon', async () => {
      vi.useFakeTimers();
      try {
        const { answers, back, ask } = await listen();
        const { checkCompatibility } = await import('./compatibility');
        (await import('./syncStatus')).addPendingWrite('queued');
        const works = answers.check;
        const checkComesBack = async () => {
          answers.check = noAnswer;
          await checkCompatibility(true).catch(() => {});
          answers.check = works;
          await checkCompatibility(true);
        };
        const shapeComesBack = async () => {
          answers.bars = async () => json({ error: 'No database' }, 500);
          await ask(shape);
          answers.bars = async () => rows();
          await ask(shape);
        };
        await checkComesBack();
        await vi.advanceTimersByTimeAsync(2000);
        await shapeComesBack();
        expect(back).toHaveBeenCalledTimes(2);
        await checkComesBack();
        await shapeComesBack();
        expect(back).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(back).toHaveBeenCalledTimes(3);
      } finally {
        vi.useRealTimers();
      }
    });

    it('without asking over and over for a shape whose live requests alone fail', async () => {
      vi.useFakeTimers();
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      try {
        const { back } = await listen();
        (await import('./syncStatus')).addPendingWrite('queued');
        const { noteFirstTry } = await import('./compatibility');
        const { shapeFetch } = await import('./shapeFetch');
        const { retryingShape } = await import('./shapeRetry');
        const asked = { live: 0, now: 0 };
        fetcher.mockImplementation(async (input: string | URL) => {
          const url = new URL(input);
          if (url.pathname.endsWith('/compatibility')) return json(compatible);
          const isLive = url.searchParams.has('live');
          asked[isLive ? 'live' : 'now'] += 1;
          return isLive ? json({ error: 'Too many' }, 500) : rows();
        });
        const stopped = new AbortController();
        const stream = retryingShape(shapeFetch);
        // As Electric's client does, which asks again after each answer.
        const streaming = (async () => {
          for (;;) await stream(`${shape}?live=true`, { signal: stopped.signal });
        })().catch(() => {});
        await vi.advanceTimersByTimeAsync(50_000);
        expect(asked.now).toBe(2);
        expect(asked.live).toBeLessThan(25);
        expect(back).toHaveBeenCalledTimes(2);
        // The next change ends the limit.
        noteFirstTry();
        await vi.advanceTimersByTimeAsync(9000);
        stopped.abort();
        await streaming;
        expect(asked.now).toBe(3);
        expect(back).toHaveBeenCalledTimes(3);
      } finally {
        vi.useRealTimers();
        vi.restoreAllMocks();
      }
    });

    it('at once over a shape, though one had come back shortly before while nothing waited', async () => {
      const { answers, back, ask } = await listen();
      const comeBack = async () => {
        answers.bars = noAnswer;
        await ask(shape);
        answers.bars = async () => rows();
        await ask(shape);
      };
      await comeBack();
      expect(back).toHaveBeenCalledOnce();
      (await import('./syncStatus')).addPendingWrite('queued');
      await comeBack();
      expect(back).toHaveBeenCalledTimes(2);
      // That one had a change sent.
      await comeBack();
      expect(back).toHaveBeenCalledTimes(2);
    });

    it('at most every half minute over a check that fails now and then, but in the end', async () => {
      vi.useFakeTimers();
      try {
        const { answers, back } = await listen();
        const { checkCompatibility } = await import('./compatibility');
        const works = answers.check;
        /** Away in every other second, and there in the last if they are even. */
        const comeAndGo = async (seconds: number) => {
          for (let second = 0; second < seconds; second += 1) {
            answers.check = second % 2 === 0 ? noAnswer : works;
            await checkCompatibility(true).catch(() => {});
            await vi.advanceTimersByTimeAsync(1000);
          }
        };
        // Without a change that waits, nothing was sent.
        await comeAndGo(2);
        expect(back).toHaveBeenCalledOnce();
        (await import('./syncStatus')).addPendingWrite('queued');
        await comeAndGo(2);
        expect(back).toHaveBeenCalledTimes(2);
        await comeAndGo(20);
        expect(back).toHaveBeenCalledTimes(2);
        // The last return, which nothing else would tell of.
        await vi.advanceTimersByTimeAsync(30_000);
        expect(back).toHaveBeenCalledTimes(3);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(back).toHaveBeenCalledTimes(3);

        // One held back is not told of while the server is away again.
        await comeAndGo(4);
        expect(back).toHaveBeenCalledTimes(4);
        await comeAndGo(1);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(back).toHaveBeenCalledTimes(4);
        answers.check = works;
        await checkCompatibility(true);
        expect(back).toHaveBeenCalledTimes(5);
      } finally {
        vi.useRealTimers();
      }
    });

    it('by a shape that gets through when the check worked again too soon, and only once', async () => {
      vi.useFakeTimers();
      try {
        const { answers, back, ask } = await listen();
        const { checkCompatibility } = await import('./compatibility');
        (await import('./syncStatus')).addPendingWrite('queued');
        const works = answers.check;
        const checkComesBack = async () => {
          answers.check = noAnswer;
          await checkCompatibility(true).catch(() => {});
          answers.check = works;
          await checkCompatibility(true);
        };
        await checkComesBack();
        expect(back).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(10_000);
        answers.bars = noAnswer;
        await ask(shape);
        await checkComesBack();
        expect(back).toHaveBeenCalledOnce();
        answers.bars = async () => rows();
        await ask(shape);
        expect(back).toHaveBeenCalledTimes(2);
        // The check's return was the same one.
        await vi.advanceTimersByTimeAsync(60_000);
        expect(back).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it('again by a shape that had failed before a return of the check was told of late', async () => {
      vi.useFakeTimers();
      try {
        const { answers, back, ask } = await listen();
        const { checkCompatibility } = await import('./compatibility');
        (await import('./syncStatus')).addPendingWrite('queued');
        const works = answers.check;
        for (const answer of [noAnswer, works, noAnswer, works]) {
          answers.check = answer;
          await checkCompatibility(true).catch(() => {});
        }
        // The server answers, but its database is still away.
        answers.bars = async () => json({ error: 'No database' }, 500);
        await vi.advanceTimersByTimeAsync(28_000);
        await ask(shape);
        await vi.advanceTimersByTimeAsync(2000);
        expect(back).toHaveBeenCalledTimes(2);
        answers.bars = async () => rows();
        await ask(shape);
        expect(back).toHaveBeenCalledTimes(3);
      } finally {
        vi.useRealTimers();
      }
    });

    it('once, not again later, when the outbox got to another change while a return was held back', async () => {
      vi.useFakeTimers();
      try {
        const { answers, back } = await listen();
        const { addPendingWrite } = await import('./syncStatus');
        const { checkCompatibility, noteFirstTry } = await import('./compatibility');
        const comeBack = async () => {
          answers.check = noAnswer;
          await checkCompatibility(true).catch(() => {});
          answers.check = async () => json(compatible);
          await checkCompatibility(true);
        };
        addPendingWrite('first');
        addPendingWrite('second');
        await comeBack();
        await comeBack();
        expect(back).toHaveBeenCalledOnce();
        noteFirstTry();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(back).toHaveBeenCalledOnce();
        // Nor does it delay the next, and one too soon after that is held back again.
        await comeBack();
        expect(back).toHaveBeenCalledTimes(2);
        await comeBack();
        expect(back).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(30_000);
        expect(back).toHaveBeenCalledTimes(3);
      } finally {
        vi.useRealTimers();
      }
    });

    it('not later over a shape when the outbox got to another change, which ends its limit', async () => {
      vi.useFakeTimers();
      try {
        const { answers, back, ask } = await listen();
        (await import('./syncStatus')).addPendingWrite('queued');
        const { canTellOfReturn, noteFirstTry } = await import('./compatibility');
        const path = new URL(shape).pathname;
        const fail = async () => {
          answers.bars = noAnswer;
          await ask(shape);
        };
        const comeBack = async () => {
          await fail();
          answers.bars = async () => rows();
          await ask(shape);
        };
        expect(canTellOfReturn(path)).toBe(false);
        await comeBack();
        await comeBack();
        await fail();
        expect(canTellOfReturn(path)).toBe(false);
        answers.bars = async () => rows();
        await ask(shape);
        expect(back).toHaveBeenCalledOnce();
        noteFirstTry();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(back).toHaveBeenCalledOnce();
        await comeBack();
        expect(back).toHaveBeenCalledTimes(2);
        noteFirstTry();
        await fail();
        expect(canTellOfReturn(path)).toBe(true);
      } finally {
        vi.useRealTimers();
      }
    });

    it('never over a shape that syncs while another keeps failing', async () => {
      const { answers, back, ask } = await listen();
      answers.settings = noAnswer;
      for (let tries = 0; tries < 5; tries += 1) {
        await ask(other);
        await ask(shape);
      }
      expect(back).not.toHaveBeenCalled();
    });
  });

  it.each([
    ['gets no answer', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['is answered by a proxy', async () => new Response('Bad gateway', { status: 502 })],
  ])(
    'has the other streams try again before a held request is answered, once a server that %s is back',
    async (_, fail) => {
      vi.useFakeTimers();
      vi.spyOn(Math, 'random').mockReturnValue(1);
      try {
        let reachable = false;
        fetcher.mockImplementation((url: string) => {
          if (!reachable) return fail();
          // As the server holds a live request while there are no new rows.
          if (url.endsWith('/userSettings')) return new Promise(() => {});
          return Promise.resolve(url.endsWith('/compatibility') ? json(compatible) : rows());
        });
        const { compatibleShapeFetch } = await import('./compatibility');
        const { retryingShape } = await import('./shapeRetry');
        const bars = retryingShape(compatibleShapeFetch)(shape);
        // Bars are a second into a wait of eight.
        await vi.advanceTimersByTimeAsync(8000);
        void retryingShape(compatibleShapeFetch)('https://dial.example/api/shapes/userSettings');
        await vi.advanceTimersByTimeAsync(10);
        reachable = true;
        await vi.advanceTimersByTimeAsync(1010);
        expect((await bars).status).toBe(200);
      } finally {
        vi.useRealTimers();
        vi.restoreAllMocks();
      }
    },
  );

  it('leaves it to Electric when the check says when to come back', async () => {
    fetcher.mockImplementation(
      async () => new Response('{}', { status: 503, headers: { 'retry-after': '3' } }),
    );
    const { compatibleShapeFetch } = await import('./compatibility');
    const { getSyncStatus } = await import('./syncStatus');
    // Two streams share one check.
    for (const answer of await Promise.all([
      compatibleShapeFetch(shape),
      compatibleShapeFetch(shape),
    ])) {
      expect(answer.status).toBe(503);
      expect(answer.headers.get('retry-after')).toBe('3');
      expect(await answer.text()).toBe('');
    }
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(getSyncStatus().offline).toBe(true);
  });

  it('is not offline over a shape request that Electric called off', async () => {
    const controller = new AbortController();
    fetcher.mockResolvedValueOnce(json(compatible)).mockImplementationOnce(async () => {
      controller.abort();
      throw new DOMException('The operation was aborted.', 'AbortError');
    });
    const { compatibleShapeFetch } = await import('./compatibility');
    const { getSyncStatus } = await import('./syncStatus');
    await expect(compatibleShapeFetch(shape, { signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(getSyncStatus().offline).toBe(false);
  });

  it.each([409, 429, 500, 503])('leaves a %s to Electric', async (status) => {
    fetcher.mockResolvedValueOnce(json(compatible)).mockResolvedValueOnce(rows(status));
    const { compatibleShapeFetch } = await import('./compatibility');
    expect((await compatibleShapeFetch(shape)).status).toBe(status);
  });

  it('is no longer offline once rows arrive, unless a write or the device still is', async () => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    fetcher.mockResolvedValueOnce(json(compatible)).mockImplementation(async () => rows());
    const { compatibleShapeFetch } = await import('./compatibility');
    const { addPendingWrite, getSyncStatus, settlePendingWrite, updateSyncStatus } = await import(
      './syncStatus'
    );
    updateSyncStatus({ offline: true });
    const answer = await compatibleShapeFetch(shape);
    expect(getSyncStatus().offline).toBe(true);
    onLine.mockReturnValue(true);
    addPendingWrite('retried');
    await compatibleShapeFetch(shape);
    expect(getSyncStatus().offline).toBe(true);
    settlePendingWrite('retried');
    await compatibleShapeFetch(shape);
    expect(getSyncStatus().offline).toBe(false);
    expect(answer.headers.get('electric-handle')).toBe('handle');
    expect(await answer.json()).toEqual([]);
    onLine.mockRestore();
  });

  it('is not offline over a waiting write that is known to be blocked', async () => {
    fetcher.mockResolvedValueOnce(json(compatible)).mockImplementation(async () => rows());
    const { compatibleShapeFetch } = await import('./compatibility');
    const { addPendingWrite, getSyncStatus, updateSyncStatus } = await import('./syncStatus');
    addPendingWrite('blocked');
    const blocked = { id: 'blocked', title: 'the brew of House Espresso', kind: 'made' } as const;
    updateSyncStatus({ offline: true, blocked });
    await compatibleShapeFetch(shape);
    expect(getSyncStatus()).toMatchObject({ offline: false, blocked });
  });

  it('pauses a refused shape, keeps what is pending, and resumes after sign-in', async () => {
    fetcher.mockResolvedValueOnce(json(compatible)).mockResolvedValueOnce(refused());
    const { compatibleShapeFetch } = await import('./compatibility');
    const { addPendingWrite, getSyncStatus, updateSyncStatus } = await import('./syncStatus');
    addPendingWrite('queued');
    const pending = compatibleShapeFetch(shape);
    await vi.waitFor(() => expect(getSyncStatus().signedOut).toBe(true));
    expect(fetcher).toHaveBeenCalledTimes(2);
    fetcher.mockResolvedValueOnce(rows());
    updateSyncStatus({ signedOut: false });
    expect((await pending).status).toBe(200);
    expect(getSyncStatus().pending).toBe(1);
  });

  it('retries a shape refused for a replaced token with the current one', async () => {
    auth.token = 'old';
    fetcher.mockResolvedValueOnce(json(compatible)).mockImplementationOnce(async () => {
      auth.token = 'new';
      return refused();
    });
    fetcher.mockResolvedValueOnce(rows());
    const { compatibleShapeFetch } = await import('./compatibility');
    const { getSyncStatus } = await import('./syncStatus');
    const response = await compatibleShapeFetch(shape, {
      headers: { Authorization: 'Bearer old' },
    });
    expect(response.status).toBe(200);
    expect(getSyncStatus().signedOut).toBe(false);
    const sent = fetcher.mock.calls.slice(1).map(([, init]) => init.headers.get('Authorization'));
    expect(sent).toEqual(['Bearer old', 'Bearer new']);
  });

  it('reads a shape with the token alone, and never from the HTTP cache', async () => {
    fetcher.mockResolvedValueOnce(json(compatible)).mockResolvedValueOnce(rows());
    const { compatibleShapeFetch } = await import('./compatibility');
    await compatibleShapeFetch(shape, { credentials: 'include', cache: 'force-cache' });
    expect(fetcher).toHaveBeenLastCalledWith(
      shape,
      expect.objectContaining({ credentials: 'omit', cache: 'no-store' }),
    );
  });

  it('resumes a shape paused for a protocol once the server supports this client', async () => {
    fetcher.mockResolvedValueOnce(json(newer));
    const { compatibleShapeFetch, checkCompatibility } = await import('./compatibility');
    const { addPendingWrite, getSyncStatus } = await import('./syncStatus');
    addPendingWrite('queued');
    const pending = compatibleShapeFetch(shape);
    await vi.waitFor(() => expect(getSyncStatus().incompatibility).toBe('client-too-old'));
    expect(fetcher).toHaveBeenCalledTimes(1);
    fetcher.mockResolvedValueOnce(json(compatible)).mockResolvedValueOnce(rows());
    await checkCompatibility(true);
    expect((await pending).status).toBe(200);
    expect(getSyncStatus().pending).toBe(1);
  });

  it.each([
    ['sign-in', 'signedOut', refused()],
    ['an update', 'incompatibility', null],
  ] as const)('aborts a shape waiting for %s', async (_, field, refusal) => {
    fetcher.mockResolvedValueOnce(json(refusal ? compatible : newer));
    if (refusal) fetcher.mockResolvedValueOnce(refusal);
    const { compatibleShapeFetch } = await import('./compatibility');
    const { getSyncStatus } = await import('./syncStatus');
    const controller = new AbortController();
    const pending = compatibleShapeFetch(shape, { signal: controller.signal });
    const assertion = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(getSyncStatus()[field]).toBeTruthy());
    controller.abort();
    await assertion;
  });

  it.each([new Error('Offline'), json({ min: 2, max: 1 }), json({}, 503)])(
    'keeps unavailable or malformed bootstrap responses retryable',
    async (response) => {
      if (response instanceof Error) fetcher.mockRejectedValueOnce(response);
      else fetcher.mockResolvedValueOnce(response);
      const { ensureCompatible } = await import('./compatibility');
      await expect(ensureCompatible()).rejects.not.toHaveProperty('name', 'ZodError');
      fetcher.mockResolvedValueOnce(json(compatible));
      await expect(ensureCompatible()).resolves.toBeUndefined();
    },
  );
});
