// The built web app in a browser: what the development server cannot show, since it has no
// service worker and sends no content security policy. Run by `production-smoke.mjs`; set
// E2E_FIREFOX=1 to repeat it in Firefox.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request as forward } from 'node:http';
import { constants, createSecureServer } from 'node:http2';
import { tmpdir } from 'node:os';
import { join as joinPath } from 'node:path';
import { chromium, firefox } from '@playwright/test';
import { API_PROTOCOL_HEADER, API_PROTOCOL_VERSION } from '../packages/shared/src/protocol.ts';
import { interruption, requestLimit, until, within } from './production-waits.ts';

const PROTOCOL = { [API_PROTOCOL_HEADER]: String(API_PROTOCOL_VERSION) };

/** A certificate for localhost, and the fingerprint by which Chromium takes it. */
function selfSigned() {
  const directory = mkdtempSync(joinPath(tmpdir(), 'dial-smoke-'));
  try {
    const [keyFile, certFile] = ['key.pem', 'cert.pem'].map((name) => joinPath(directory, name));
    execFileSync(
      'openssl',
      [
        ...['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes'],
        ...['-days', '2', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost'],
        ...['-keyout', keyFile, '-out', certFile],
      ],
      { stdio: 'pipe' },
    );
    const cert = readFileSync(certFile);
    const publicKey = new X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' });
    return {
      key: readFileSync(keyFile),
      cert,
      fingerprint: createHash('sha256').update(publicKey).digest('base64'),
    };
  } finally {
    rmSync(directory, { recursive: true });
  }
}

/** What HTTP/1.1 says of its connection, and HTTP/2 refuses to send. */
const CONNECTION_HEADERS = ['connection', 'keep-alive', 'transfer-encoding'];

function withoutConnection(headers) {
  return Object.fromEntries(
    Object.entries(headers).filter(
      ([name]) => !name.startsWith(':') && !CONNECTION_HEADERS.includes(name),
    ),
  );
}

/**
 * Stands between the browser and the server, which it can cut off, whose answers it can lose and
 * which it can make look like a newer build. It speaks HTTP/2, as the proxy in front of a server
 * must: over HTTP/1.1 the shapes' long polls use up the browser's six connections. It is on
 * localhost, where browsers allow service workers.
 */
export async function startProxy(upstream, origin) {
  const proxy = {
    /** The server, which has another address after a restart. */
    upstream,
    /** 'up', 'no api' (the app's files still load) or 'down'. */
    connection: 'up',
    newBuild: false,
    newBuildId: null,
    protocol: null,
    /** Set to have the next request of this method reach the server and its answer lost. */
    lose: null,
    lost: 0,
  };
  const { fingerprint, ...certificate } = selfSigned();
  const sessions = new Set();
  const server = createSecureServer(certificate, (incoming, outgoing) => {
    const cutOff = () => outgoing.stream.close(constants.NGHTTP2_INTERNAL_ERROR);
    const path = incoming.url.split('?')[0];
    const isApi = path.startsWith('/api/');
    if (proxy.connection === 'down') return incoming.stream.session.destroy();
    // Only the request: the app's files are on the same connection.
    if (proxy.connection === 'no api' && isApi) return cutOff();
    if (proxy.protocol && isApi) {
      const blocked = path !== '/api/compatibility';
      outgoing.writeHead(blocked ? 426 : 200, { 'content-type': 'application/json' });
      outgoing.end(
        JSON.stringify(
          blocked
            ? { code: 'INCOMPATIBLE_PROTOCOL', error: 'Update', protocol: proxy.protocol }
            : proxy.protocol,
        ),
      );
      return;
    }
    const headers = {
      ...withoutConnection(incoming.headers),
      host: incoming.authority,
      'accept-encoding': 'identity',
    };
    if (headers.origin) headers.origin = origin;
    const sent = forward(
      new URL(incoming.url, proxy.upstream),
      { method: incoming.method, headers },
      async (answer) => {
        const chunks = [];
        const rewrite =
          proxy.newBuild && ['/', '/index.html', '/sw.js', '/build.json'].includes(path);
        const lose = proxy.lose === incoming.method && isApi;
        if (!rewrite && !lose) {
          outgoing.writeHead(answer.statusCode, withoutConnection(answer.headers));
          answer.pipe(outgoing);
          return;
        }
        if (lose) proxy.lose = null;
        for await (const chunk of answer) chunks.push(chunk);
        if (lose) {
          proxy.lost++;
          cutOff();
          return;
        }
        let body = Buffer.concat(chunks).toString();
        if (path === '/sw.js')
          body =
            body.replace(/("?revision"?:")[^"]*("[^}]*"?url"?:"index\.html")/, '$1new$2') +
            '\n//new';
        else if (path === '/build.json') {
          if (proxy.newBuildId) body = JSON.stringify({ id: proxy.newBuildId });
        } else body = body.replace('<title>Dial</title>', '<title>New Dial</title>');
        const { 'content-length': _length, ...rest } = withoutConnection(answer.headers);
        outgoing.writeHead(answer.statusCode, rest);
        outgoing.end(body);
      },
    );
    sent.on('error', cutOff);
    outgoing.on('close', () => sent.destroy());
    incoming.pipe(sent);
  });
  server.on('session', (session) => {
    sessions.add(session);
    session.on('close', () => sessions.delete(session));
  });
  await new Promise((listening) => server.listen(0, '127.0.0.1', listening));
  return Object.assign(proxy, {
    base: `https://localhost:${server.address().port}`,
    fingerprint,
    stop: () => {
      for (const session of sessions) session.destroy();
      server.close();
    },
  });
}

/** A collection as the server streams it to this account. */
async function shapeRows(upstream, shape, token) {
  const rows = new Map();
  let query = { offset: '-1' };
  for (;;) {
    const response = await fetch(`${upstream}/api/shapes/${shape}?${new URLSearchParams(query)}`, {
      headers: { ...PROTOCOL, Authorization: `Bearer ${token}` },
      signal: requestLimit(),
    });
    assert.equal(response.status, 200);
    for (const { key, value, headers } of await response.json()) {
      if (!key) continue;
      if (headers.operation === 'delete') rows.delete(key);
      else rows.set(key, { ...rows.get(key), ...value });
    }
    if (response.headers.has('electric-up-to-date')) return [...rows.values()];
    query = {
      offset: response.headers.get('electric-offset'),
      handle: response.headers.get('electric-handle'),
    };
  }
}

/** Whether the browser takes a request for this path to the server without asking the service worker. */
function goesPastWorker(page, path) {
  return until(`the browser's word on ${path}`, () =>
    page.evaluate(async (asked) => {
      await (await fetch(asked)).text();
      const [timing] = performance.getEntriesByName(new URL(asked, location.href).href).slice(-1);
      return timing && { past: timing.workerFinalSourceType === 'network' };
    }, path),
  ).then(({ past }) => past);
}

const NETWORK_CHANGED = 'net::ERR_NETWORK_CHANGED';

/** The requests that failed in this browser, the service worker's own included (in Chromium). */
function watchFailures(context) {
  const seen = new Map();
  const failures = {
    /** Files of the app that were lost because this machine's network changed. */
    lostToNetwork: 0,
    toString: () =>
      [...seen]
        .map(
          ([what, { times, last }]) => `  ${what}${times > 1 ? ` (${times} times)` : ''}, ${last}`,
        )
        .join('\n') || '  none',
  };
  const note = (request, problem) => {
    const by = request.serviceWorker() ? 'service worker' : 'page';
    const what = `${by}: ${request.method()} ${new URL(request.url()).pathname} ${problem}`;
    const times = (seen.get(what)?.times ?? 0) + 1;
    // Moved to the end, so that the latest is last.
    seen.delete(what);
    seen.set(what, { times, last: `last at ${new Date().toISOString()}` });
  };
  context.on('requestfailed', (request) => {
    const problem = request.failure()?.errorText ?? 'failed';
    note(request, problem);
    // The page asks for its data again by itself, but not for its files.
    const isFile = request.serviceWorker() || !['fetch', 'xhr'].includes(request.resourceType());
    if (problem === NETWORK_CHANGED && isFile) failures.lostToNetwork++;
  });
  context.on('response', (response) => {
    if (response.status() >= 400) note(response.request(), response.status());
  });
  return failures;
}

/** The worker of the page, which may itself not answer. */
const workerState = (page) =>
  within(
    'the page tells the state of its service worker',
    page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration) return 'not registered, or its installation failed';
      const states = ['installing', 'waiting', 'active']
        .filter((slot) => registration[slot])
        .map((slot) => `${slot}: ${registration[slot].state}`);
      const controls = navigator.serviceWorker.controller ? 'controls' : 'does not control';
      return `${states.join(', ') || 'registered without a worker'}; ${controls} the page`;
    }),
    5000,
  ).catch((error) => `unknown: ${error.message}`);

/** What there is to know about a step that failed. */
export async function explain(error, { context, failures }) {
  const lines = [`Failed step: ${error.message}`];
  for (const page of context.pages()) {
    const worker = await workerState(page);
    const shown = await page
      .locator('body')
      .innerText({ timeout: 5000 })
      .catch((unread) => `unknown: ${unread.message}`);
    lines.push(`Page: ${page.url()}`, `Service worker: ${worker}`, `Shown: ${shown}`);
  }
  lines.push('Failed requests:', String(failures));
  return lines.join('\n');
}

/** A browser that does not close must neither hold up the run nor hide why it failed. */
export async function closeBrowser(browser) {
  await Promise.race([
    browser.close(),
    new Promise((resolve) => setTimeout(resolve, 15_000).unref()),
  ]).catch(() => {});
}

/** A browser with the account signed in, which reaches the server through the proxy. */
export async function openBrowser(browserType, proxy, { token, user }) {
  // Chromium lets no service worker in by `ignoreHTTPSErrors` alone; Firefox knows no such option.
  interruption.signal.throwIfAborted();
  const browser = await browserType.launch({
    // Playwright's own handler for Ctrl-C ends this process before the stack is removed.
    handleSIGINT: false,
    handleSIGTERM: false,
    ...(browserType === chromium && {
      args: [`--ignore-certificate-errors-spki-list=${proxy.fingerprint}`],
    }),
  });
  // Ends the waits that are Playwright's.
  interruption.signal.addEventListener('abort', () => void closeBrowser(browser), { once: true });
  const opening = browser.newContext({
    baseURL: proxy.base,
    // Another zone than the bar's UTC, which the page then offers to change.
    timezoneId: 'America/New_York',
    ignoreHTTPSErrors: true,
    storageState: {
      cookies: [],
      origins: [
        {
          origin: proxy.base,
          localStorage: [
            { name: 'dial-auth-token', value: token },
            { name: 'dial-user', value: JSON.stringify(user) },
          ],
        },
      ],
    },
  });
  const context = await within('the browser opens a context', opening);
  return { browser, context, failures: watchFailures(context) };
}

/** A zone's name as the app writes it. */
const zoneName = (zone) => zone.replaceAll('_', ' ');

/** The bar's zone on its settings page. The device's own is below it. */
export const showsZone = (page, zone) =>
  page
    .locator('section', { hasText: /^Time zone/ })
    .locator('p')
    .first()
    // With its offset, which changes with daylight saving.
    .filter({ hasText: new RegExp(`^${zoneName(zone)} \\(GMT[^)]*\\)$`) })
    .waitFor();

/**
 * The service worker is in charge of the page only once its cache is complete. Asked again and
 * again: `navigator.serviceWorker.ready` never settles when the installation fails.
 */
const worksOffline = (page) =>
  until('the service worker is installed and controls the page', () =>
    page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      return Boolean(registration?.active && navigator.serviceWorker.controller);
    }),
  );

const OPENINGS = 3;

/**
 * Opens the bar's settings and waits until they work offline. When another program changes this
 * machine's network, as Docker does for each stack, Chromium drops what it is downloading. One lost
 * file fails the worker's installation, which the page does not try again. So then, and only then,
 * the page is opened again, as a person would.
 */
export async function openUntilOffline(browsing, zone, prepare = () => {}) {
  const { context, failures } = browsing;
  for (let opening = 1; ; opening++) {
    const lostBefore = failures.lostToNetwork;
    const page = await within('the browser opens a page', context.newPage());
    prepare(page);
    try {
      await page.goto('/settings/bar');
      await showsZone(page, zone);
      await worksOffline(page);
      return page;
    } catch (error) {
      const lost = failures.lostToNetwork - lostBefore;
      if (interruption.signal.aborted || !lost || opening === OPENINGS) throw error;
      console.log(
        `The network of this machine changed while the app loaded: ${lost} of its files failed with ${NETWORK_CHANGED}. Opening the page again (${opening + 1} of ${OPENINGS}).\n${await explain(error, browsing)}`,
      );
      await within('the page closes', page.close());
    }
  }
}

async function check(browserType, { upstream, origin, join }) {
  const signedUp = await join(`offline-${browserType.name()}`);
  const { user } = await signedUp.json();
  const token = signedUp.headers.get('set-auth-token');
  /** The bar's zone as the server has it. */
  const onServer = async () => {
    const [bar] = await shapeRows(upstream, 'bars', token);
    return bar.time_zone;
  };
  /** Moves it back, as another device does, so that the page offers its own zone again. */
  const moveElsewhere = async (timeZone) => {
    const response = await fetch(`${upstream}/api/bar`, {
      method: 'PATCH',
      headers: {
        ...PROTOCOL,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ timeZone }),
      signal: requestLimit(),
    });
    assert.equal(response.status, 200);
  };
  const proxy = await startProxy(upstream, origin);
  const browsing = await openBrowser(browserType, proxy, { token, user });
  const { browser, context } = browsing;
  const violations = [];
  const watch = (page) =>
    page.on('console', (message) => {
      const text = message.text();
      // Zod tries whether it may compile its schemas and does without; only Firefox says so.
      if (/content.security.policy/i.test(text) && !/JavaScript eval/.test(text))
        violations.push(text);
    });
  const open = async () => {
    const page = await within('the browser opens a page', context.newPage());
    watch(page);
    await page.goto('/settings/bar');
    return page;
  };
  const HERE = 'America/New_York';
  const useHere = async (page) => {
    await page.getByRole('button', { name: `Use ${zoneName(HERE)}` }).click();
    await showsZone(page, HERE);
  };
  const syncStatus = (page) => page.locator('[data-sync-indicator]').getByRole('status');
  const says = (page, text) => syncStatus(page).getByText(text, { exact: true }).waitFor();
  const synced = (page) =>
    until('nothing is left to send', async () => (await syncStatus(page).count()) === 0);
  let page;
  const title = () => within('the page tells its title', page.title());
  try {
    page = await openUntilOffline(browsing, 'UTC', watch);
    // A request that the worker gets can keep an update from taking over. Firefox has no routes, and
    // did not show that fault. The app's own files must still come from the worker.
    if (browserType === chromium) {
      for (const path of [
        '/api/compatibility?check=1',
        '/api/shapes/none?offset=-1',
        '/build.json?check=1',
      ])
        assert.ok(await goesPastWorker(page, path), `${path} goes past the worker`);
      assert.ok(!(await goesPastWorker(page, '/index.html')), 'the worker has the app');
    }
    await useHere(page);
    await until('a write reaches the server', async () => (await onServer()) === HERE);
    await synced(page);
    await moveElsewhere('Asia/Tokyo');
    await showsZone(page, 'Asia/Tokyo');
    const files = await within(
      'the page lists its stored files',
      page.evaluate(async () => {
        const found = [];
        for await (const name of (await navigator.storage.getDirectory()).keys()) found.push(name);
        return found;
      }),
    );
    assert.ok(files.includes(`dial-${user.id}.sqlite`), `a device database: ${files}`);
    // Streamed rows are shown before they are stored.
    await page.waitForTimeout(3000);

    // The server goes away: the app opens from its cache, with its rows, and takes changes.
    proxy.connection = 'down';
    await page.reload();
    await showsZone(page, 'Asia/Tokyo');
    await useHere(page);
    await says(page, 'Offline · 1 unsaved');
    // As a closed and reopened app, not only a reloaded page.
    await within('the page closes', page.close());
    page = await open();
    await showsZone(page, HERE);
    await says(page, 'Offline · 1 unsaved');

    // It comes back, and loses the answer to the write, which is sent again.
    proxy.lose = 'PATCH';
    proxy.connection = 'up';
    await until('the queue reaches the server', async () => (await onServer()) === HERE);
    await synced(page);
    assert.equal(proxy.lost, 1);
    await showsZone(page, HERE);

    // A new build: the page stays on the old one until asked, then keeps what is queued.
    await moveElsewhere('Asia/Seoul');
    await showsZone(page, 'Asia/Seoul');
    proxy.connection = 'no api';
    proxy.newBuild = true;
    proxy.newBuildId = '00000000-0000-4000-8000-000000000002';
    await useHere(page);
    await page.reload();
    await page.getByRole('dialog', { name: 'App update available' }).waitFor();
    assert.equal(await title(), 'Dial');
    // A page that syncs sends requests at any moment. One must not start the old service worker
    // again while the new one takes over.
    await within(
      'the old page starts its requests',
      page.evaluate(() => {
        window.oldPage = true;
        setInterval(() => void fetch('/api/health?check=1').catch(() => {}), 2);
      }),
    );
    proxy.newBuildId = null;
    await Promise.all([
      page.waitForEvent('load'),
      page.getByRole('button', { name: 'Reload to update' }).click(),
    ]);
    await showsZone(page, HERE);
    assert.equal(await title(), 'New Dial');
    const oldPage = page.evaluate(() => window.oldPage);
    assert.equal(await within('the page tells whether it is new', oldPage), undefined);
    assert.equal(await onServer(), 'Asia/Seoul');
    proxy.connection = 'up';
    await until('a write made before the update', async () => (await onServer()) === HERE);
    await synced(page);

    // A server this build cannot speak to: nothing is sent, shown as such and lost.
    await moveElsewhere('Asia/Tokyo');
    await showsZone(page, 'Asia/Tokyo');
    await page.waitForTimeout(3000);
    proxy.protocol = { min: API_PROTOCOL_VERSION + 1, max: API_PROTOCOL_VERSION + 1 };
    await page.reload();
    // The prompt says so first, and hides the page from assistive technology until put off.
    const keepWorkingOffline = async () => {
      const required = page.getByRole('dialog', { name: 'Update required to sync' });
      await required.getByRole('button', { name: 'Keep working offline' }).click();
      await required.waitFor({ state: 'detached' });
    };
    await keepWorkingOffline();
    await says(page, 'Update the app to sync');
    await useHere(page);
    await page.waitForTimeout(1500);
    await page.reload();
    await keepWorkingOffline();
    await showsZone(page, HERE);
    await says(page, 'Update the app to sync · 1 unsaved');
    assert.equal(await onServer(), 'Asia/Tokyo');
    proxy.protocol = null;
    await page.reload();
    await until(
      'a write made before the server was updated',
      async () => (await onServer()) === HERE,
    );
    await synced(page);
    assert.deepEqual(violations, []);
    console.log(
      `PASS: offline start, writes and updates in ${browserType.name()} ${browser.version()}.`,
    );
  } catch (error) {
    interruption.signal.throwIfAborted();
    console.error(await explain(error, browsing));
    console.error('Content security policy violations:', violations);
    throw error;
  } finally {
    await closeBrowser(browser);
    proxy.stop();
  }
}

export async function checkOffline(server) {
  await check(chromium, server);
  if (process.env.E2E_FIREFOX === '1') await check(firefox, server);
}
