import { type TxidResponse, txidResponseSchema } from '@dial/shared';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  startTestServer,
  type TestAccount,
  type TestServer,
  testPostgres,
} from '../testing/server';

const FROZEN = '2026-11-01T08:00:00.000Z';
const THAWED = '2026-11-20T08:00:00.000Z';
const SCALE = { scaleMin: 0, scaleMax: 40, scaleStep: 1 };

// What a change is answered with that the server has already, as when the first answer was lost.
// Run inside the worktree stack. Each suite migrates and drops its own empty database.
describe.skipIf(!testPostgres)('a change that is sent again', { timeout: 60_000 }, () => {
  let server: TestServer;
  let sql: TestServer['sql'];
  let ada: TestAccount;
  let bagId: string;
  let brewerId: string;
  let grinderId: string;
  let coffeeId: string;

  async function send(method: string, path: string, body?: object, as = ada) {
    const response = await server.request(path, { method, body, as });
    expect(response.ok, await response.clone().text()).toBe(true);
    return txidResponseSchema.strict().parse(await response.json());
  }
  const post = (path: string, body: object, as = ada) => send('POST', path, body, as);
  async function add(path: string, values: object) {
    const id = uuidv7();
    expect(await post(path, { id, ...values })).toEqual({ txid: expect.any(Number) });
    return id;
  }
  /** Sends it twice, and expects the second answer to name the transaction of the first. */
  async function expectNamed(send: () => Promise<TxidResponse>) {
    const { txid } = await send();
    expect(txid).toEqual(expect.any(Number));
    expect(await send()).toEqual({ txid: null, appliedTxid: txid });
    return txid;
  }

  beforeAll(async () => {
    server = await startTestServer('replays');
    sql = server.sql;
    ada = await server.account('Europe/Berlin');
  }, 60_000);
  afterAll(async () => server?.stop());
  beforeEach(async () => {
    coffeeId = await add('coffees', { name: 'Kenya' });
    bagId = await add('bags', { coffeeId, initialWeightGrams: 250, currency: 'EUR' });
    brewerId = await add('brewers', { name: 'Machine', archetype: 'espresso' });
    grinderId = await add('grinders', { name: 'Niche', ...SCALE });
  });

  const brew = () => ({ id: uuidv7(), bagId, brewerId, brewedAt: FROZEN, doseGrams: 18 });

  it('names the transaction that made the row, for each that a device makes', async () => {
    const creates: [path: string, body: object][] = [
      ['grinders', { name: 'Encore', ...SCALE, isDefault: true }],
      ['burr-zero-events', { grinderId, eventType: 'swap_burrs', occurredAt: FROZEN }],
      ['brewers', { name: 'V60', archetype: 'pour_over', isDefaultForArchetype: true }],
      ['coffees', { name: 'Brazil' }],
      ['bags', { coffeeId, initialWeightGrams: 500, currency: 'EUR' }],
      ['brews', brew()],
      [
        'caffeine-entries',
        { source: 'custom', label: 'Tea', caffeineMg: 47, consumedAt: FROZEN, servings: 1 },
      ],
      ['freeze-intervals', { bagId, frozenAt: FROZEN, weightGrams: 50 }],
    ];
    for (const [path, values] of creates) {
      const body = { id: uuidv7(), ...values };
      await expectNamed(() => post(path, body));
    }
  });

  it('knows a freeze that emptied the counter, and a thaw that emptied its portion', async () => {
    const all = { id: uuidv7(), bagId, frozenAt: FROZEN };
    await expectNamed(() => post('freeze-intervals', all));
    const part = { id: uuidv7(), splitFrom: all.id, thawedAt: THAWED, weightGrams: 500 };
    const txid = await expectNamed(() => post('freeze-intervals', part));
    // Also once the portion it came from is gone.
    await send('DELETE', `freeze-intervals/${all.id}`);
    expect(await post('freeze-intervals', part)).toEqual({ txid: null, appliedTxid: txid });
  });

  it('names nothing where there was nothing to freeze or thaw', async () => {
    const jar = { id: uuidv7(), bagId, frozenAt: FROZEN };
    await post('freeze-intervals', jar);
    await post('freeze-intervals', { ...jar, id: uuidv7() }).then((answer) =>
      expect(answer).toEqual({ txid: null }),
    );
    await send('PATCH', `freeze-intervals/${jar.id}`, { frozenAt: FROZEN, thawedAt: THAWED });
    for (const splitFrom of [jar.id, uuidv7()]) {
      const part = { id: uuidv7(), splitFrom, thawedAt: THAWED, weightGrams: 5 };
      expect(await post('freeze-intervals', part)).toEqual({ txid: null });
    }
  });

  it('names the last transaction that wrote the row, when another device changed it since', async () => {
    const body = brew();
    await post('brews', body);
    const edited = await send('PATCH', `brews/${body.id}`, { notes: 'Plum' });
    expect(await post('brews', body)).toEqual({ txid: null, appliedTxid: edited.txid });
    // One that changes the bag alone is not the brew's.
    await send('PATCH', `bags/${bagId}`, { remainingWeightGrams: 50 });
    expect(await post('brews', body)).toEqual({ txid: null, appliedTxid: edited.txid });
    // One that takes something out of the brew is.
    const other = { ...brew(), grinderId };
    await post('brews', other);
    await send('PATCH', `brews/${other.id}`, { deleted: true });
    const removed = await send('DELETE', `grinders/${grinderId}`);
    expect(await post('brews', other)).toEqual({ txid: null, appliedTxid: removed.txid });
  });

  it('still names it once Postgres has frozen the row', async () => {
    const body = brew();
    const { txid } = await post('brews', body);
    await sql`VACUUM (FREEZE) brew_logs`;
    expect(await post('brews', body)).toEqual({ txid: null, appliedTxid: txid });
  });

  it('answers a delete that finds nothing with a transaction newer than the one before', async () => {
    const eventId = await add('burr-zero-events', {
      grinderId,
      eventType: 'swap_burrs',
      occurredAt: FROZEN,
    });
    const jar = await add('freeze-intervals', { bagId, frozenAt: FROZEN });
    for (const path of [
      `burr-zero-events/${eventId}`,
      `freeze-intervals/${jar}`,
      `bags/${bagId}`,
      `coffees/${coffeeId}`,
      `brewers/${brewerId}`,
      `grinders/${grinderId}`,
    ]) {
      const { txid } = await send('DELETE', path);
      const again = await send('DELETE', path);
      expect(again, path).toEqual({ txid: null, appliedTxid: expect.any(Number) });
      expect(again.appliedTxid, path).toBeGreaterThan(txid!);
    }
  });

  it('says nothing of a drink that is another member’s', async () => {
    const bob = await server.account('Europe/Berlin');
    await sql`UPDATE bar_members SET bar_id=${ada.barId} WHERE user_id=${bob.id}`;
    const tea = {
      id: uuidv7(),
      source: 'custom',
      label: 'Tea',
      caffeineMg: 47,
      consumedAt: FROZEN,
      servings: 1,
    };
    await expectNamed(() => post('caffeine-entries', tea));
    expect(await post('caffeine-entries', tea, bob)).toEqual({ txid: null });
  });
});
