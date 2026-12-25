import { bagStatus, parseTimestamptz } from '@dial/shared';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  expectEditTouchesRow,
  expectTxid,
  startTestServer,
  type TestAccount,
  type TestServer,
  testPostgres,
} from '../testing/server';

const FROZEN = '2026-11-01T08:00:00.000Z';
const THAWED = '2026-11-20T08:00:00.000Z';
const thaw = { frozenAt: FROZEN, thawedAt: THAWED };
const refreeze = { frozenAt: FROZEN, thawedAt: null };

// Run inside the worktree stack. Each suite migrates and drops its own empty database.
describe.skipIf(!testPostgres)('the cellar against Postgres', { timeout: 60_000 }, () => {
  let server: TestServer;
  let sql: TestServer['sql'];
  let ada: TestAccount;
  let bob: TestAccount;

  const post = (as: TestAccount, path: string, body: unknown) => server.request(path, { body, as });
  const patch = (as: TestAccount, path: string, body: unknown) =>
    server.request(path, { method: 'PATCH', body, as });
  const remove = (as: TestAccount, path: string) => server.request(path, { method: 'DELETE', as });
  const row = async (as: TestAccount, table: string, id: string) =>
    (await sql`SELECT *, xmin::text FROM ${sql(table)} WHERE bar_id=${as.barId} AND id=${id}`)[0];

  async function coffee(as: TestAccount, values: object = {}) {
    const id = uuidv7();
    await expectTxid(post(as, 'coffees', { id, name: 'Kenya', ...values }), 201);
    return id;
  }
  async function bag(as: TestAccount, values: object = {}) {
    const id = uuidv7();
    const coffeeId = await coffee(as);
    const body = { id, coffeeId, initialWeightGrams: 250, currency: 'EUR', ...values };
    await expectTxid(post(as, 'bags', { openedDate: '2026-11-01', ...body }), 201);
    return id;
  }
  /** Freezes some of a bag of Ada's, or all of it. */
  async function portion(bagId: string, weightGrams?: number, id = uuidv7()) {
    await expectTxid(
      post(ada, 'freeze-intervals', { id, bagId, frozenAt: FROZEN, weightGrams }),
      201,
    );
    return id;
  }

  /** Where Ada's beans are: on the counter, and in each portion with its share once thawed. */
  async function beans(bagId: string) {
    const [stored] = await sql`SELECT * FROM bags WHERE bar_id=${ada.barId} AND id=${bagId}`;
    const portions = await sql`SELECT * FROM freeze_intervals
      WHERE bar_id=${ada.barId} AND bag_id=${bagId} ORDER BY id`;
    const open = portions.filter(({ thawed_at }) => thawed_at === null);
    const frozen = Number(open.reduce((sum, one) => sum + one.weight_grams, 0).toFixed(6));
    // Whatever was written, the stored status follows from the rest.
    expect(stored!.status).toBe(
      bagStatus(
        {
          remainingWeightGrams: stored!.remaining_weight_grams,
          openedDate: stored!.opened_date,
          finishedAt: stored!.finished_at,
        },
        frozen,
      ),
    );
    return {
      counter: stored!.remaining_weight_grams as number,
      frozen,
      total: Number((stored!.remaining_weight_grams + frozen).toFixed(6)),
      status: stored!.status as string,
      portions: portions.map((one) => [one.weight_grams, one.thaw_share]),
    };
  }

  beforeAll(async () => {
    server = await startTestServer('cellar');
    sql = server.sql;
    ada = await server.account('Europe/Berlin');
    bob = await server.account('America/New_York');
  }, 60_000);
  afterAll(async () => server?.stop());

  describe('coffees', () => {
    it('are added once and keep their lists', async () => {
      const body = {
        id: uuidv7(),
        name: 'Worka',
        origins: ['Ethiopia'],
        tastingNotes: ['Peach', 'peach', 'Tea 🍵'],
        caffeineClass: 'custom',
        customCaffeineFraction: 0.0123,
      };
      await expectTxid(post(ada, 'coffees', body), 201);
      expect(await row(ada, 'coffees', body.id)).toMatchObject({
        origins: ['Ethiopia'],
        varietals: [],
        tasting_notes: ['Peach', 'Tea 🍵'],
        custom_caffeine_fraction: 0.0123,
        roast_level: null,
      });
      expect(await expectTxid(post(ada, 'coffees', { ...body, name: 'Other' }))).toBeNull();
      expect((await row(ada, 'coffees', body.id))!.name).toBe('Worka');
    });

    it('are touched again when the same edit is sent again', async () => {
      const id = await coffee(ada);
      for (const body of [
        { name: 'Colombia' },
        { origins: ['Peru'], notes: 'Sweet' },
        { caffeineClass: 'decaf', customCaffeineFraction: null },
        { archived: true },
        { archived: false },
      ])
        await expectEditTouchesRow(
          () => patch(ada, `coffees/${id}`, body),
          () => row(ada, 'coffees', id),
        );
      expect((await patch(ada, `coffees/${uuidv7()}`, { name: 'A' })).status).toBe(404);
    });

    it('stay while they have a bag', async () => {
      const id = await bag(ada);
      const { coffee_id } = (await row(ada, 'bags', id))!;
      const refused = await remove(ada, `coffees/${coffee_id}`);
      expect(refused.status).toBe(409);
      expect(await refused.json()).toEqual({ error: 'That coffee still has bags' });
      await expectTxid(remove(ada, `bags/${id}`));
      expect(await expectTxid(remove(ada, `coffees/${coffee_id}`))).not.toBeNull();
      expect(await expectTxid(remove(ada, `coffees/${coffee_id}`))).toBeNull();
      const late = { id: uuidv7(), coffeeId: coffee_id, initialWeightGrams: 250, currency: 'EUR' };
      expect((await post(ada, 'bags', late)).status).toBe(404);
    });

    it('are either deleted or get their bag when both arrive at once', async () => {
      for (let round = 0; round < 10; round++) {
        const coffeeId = await coffee(ada);
        const id = uuidv7();
        const [added, removed] = await Promise.all([
          post(ada, 'bags', { id, coffeeId, initialWeightGrams: 250, currency: 'EUR' }),
          remove(ada, `coffees/${coffeeId}`),
        ]);
        expect([
          [201, 409],
          [404, 200],
        ]).toContainEqual([added.status, removed.status]);
        const left = await Promise.all([row(ada, 'coffees', coffeeId), row(ada, 'bags', id)]);
        expect(left.filter(Boolean)).toHaveLength(added.status === 201 ? 2 : 0);
      }
    });
  });

  describe('bags', () => {
    it('start with everything on the counter, unless the scale says otherwise', async () => {
      expect(await beans(await bag(ada))).toMatchObject({ counter: 250, status: 'active' });
      expect(await beans(await bag(ada, { openedDate: null }))).toMatchObject({
        status: 'resting',
      });
      const used = { remainingWeightGrams: 90.25, roastDate: '2026-10-20', priceCents: 1650 };
      const id = await bag(ada, used);
      expect(await beans(id)).toMatchObject({ counter: 90.3 });
      const stored = await row(ada, 'bags', id);
      expect(stored).toMatchObject({ price_cents: 1650, currency: 'EUR', finished_at: null });
      const again = {
        id,
        coffeeId: stored!.coffee_id,
        initialWeightGrams: 1000,
        currency: 'USD',
      };
      expect(await expectTxid(post(ada, 'bags', again))).toBeNull();
      expect(await row(ada, 'bags', id)).toEqual(stored);
    });

    it('are touched again when the same edit is sent again', async () => {
      const id = await bag(ada, { openedDate: null });
      await portion(id, 100);
      for (const [body, expected] of [
        [{ roastDate: '2026-10-20' }, { status: 'resting' }],
        [{ openedDate: '2026-11-02' }, { status: 'active' }],
        [{ remainingWeightGrams: 0 }, { counter: 0, status: 'frozen' }],
        [{ finished: true }, { counter: 0, frozen: 100, status: 'finished' }],
        [{ remainingWeightGrams: 40 }, { counter: 40, status: 'finished' }],
        [{ finished: false }, { counter: 40, frozen: 100, status: 'active' }],
        [{ priceCents: null, currency: 'USD' }, { counter: 40 }],
        [{ openedDate: null, notes: 'Unopened after all' }, { status: 'resting' }],
        // The initial weight leaves the counter alone.
        [{ initialWeightGrams: 300 }, { counter: 40, frozen: 100 }],
      ] as const) {
        await expectEditTouchesRow(
          () => patch(ada, `bags/${id}`, body),
          () => row(ada, 'bags', id),
        );
        expect(await beans(id), JSON.stringify(body)).toMatchObject(expected);
      }
    });

    it('go with their portions, and a repeat finds nothing', async () => {
      const id = await bag(ada);
      const frozen = await portion(id, 100);
      expect(await expectTxid(remove(ada, `bags/${id}`))).not.toBeNull();
      expect(await row(ada, 'freeze_intervals', frozen)).toBeUndefined();
      expect(await expectTxid(remove(ada, `bags/${id}`))).toBeNull();
      expect((await patch(ada, `bags/${id}`, { finished: true })).status).toBe(404);
      const late = { id: uuidv7(), bagId: id, frozenAt: FROZEN };
      expect((await post(ada, 'freeze-intervals', late)).status).toBe(404);
      expect((await patch(ada, `freeze-intervals/${frozen}`, thaw)).status).toBe(404);
      expect(await expectTxid(remove(ada, `freeze-intervals/${frozen}`))).toBeNull();
    });
  });

  describe('freezing and thawing', () => {
    /** Every write names its transaction on both the bag and the portion it changed. */
    async function expectBoth(txid: number | null, bagId: string, ...ids: string[]) {
      expect((await row(ada, 'bags', bagId))!.xmin).toBe(String(txid));
      for (const id of ids)
        expect((await row(ada, 'freeze_intervals', id))!.xmin).toBe(String(txid));
    }

    it('freezes some or all of the counter, once', async () => {
      const id = await bag(ada);
      const part = { id: uuidv7(), bagId: id, frozenAt: FROZEN, weightGrams: 100, note: 'Jar' };
      await expectBoth(await expectTxid(post(ada, 'freeze-intervals', part), 201), id, part.id);
      expect(await beans(id)).toMatchObject({ counter: 150, frozen: 100, status: 'active' });
      expect(await expectTxid(post(ada, 'freeze-intervals', part))).toBeNull();
      expect(await beans(id)).toMatchObject({ counter: 150, frozen: 100 });

      const rest = { id: uuidv7(), bagId: id, frozenAt: FROZEN };
      await expectTxid(post(ada, 'freeze-intervals', rest), 201);
      expect(await expectTxid(post(ada, 'freeze-intervals', rest))).toBeNull();
      const all = { counter: 0, frozen: 250, status: 'frozen' };
      expect(await beans(id)).toMatchObject(all);
      // Nothing is left to freeze, so there is no portion to make.
      const none = { id: uuidv7(), bagId: id, frozenAt: FROZEN, weightGrams: 5 };
      expect(await expectTxid(post(ada, 'freeze-intervals', none))).toBeNull();
      expect(await row(ada, 'freeze_intervals', none.id)).toBeUndefined();
      expect(await beans(id)).toMatchObject(all);
    });

    it('thaws a portion once, and later only corrects its dates', async () => {
      const id = await bag(ada);
      const frozen = await portion(id, 100);
      const edit = () => patch(ada, `freeze-intervals/${frozen}`, thaw);
      await expectEditTouchesRow(edit, () => row(ada, 'freeze_intervals', frozen));
      await expectEditTouchesRow(edit, () => row(ada, 'bags', id));
      const after = { counter: 250, frozen: 0, portions: [[100, 0.4]] };
      expect(await beans(id)).toMatchObject(after);
      const dates = { frozenAt: '2026-10-30T08:00:00.000Z', thawedAt: '2026-11-25T08:00:00.000Z' };
      const txid = await expectTxid(patch(ada, `freeze-intervals/${frozen}`, dates));
      await expectBoth(txid, id, frozen);
      expect(await beans(id)).toMatchObject(after);
      const stored = await row(ada, 'freeze_intervals', frozen);
      expect(parseTimestamptz(stored!.frozen_at)).toBe(dates.frozenAt);
      expect(parseTimestamptz(stored!.thawed_at)).toBe(dates.thawedAt);
    });

    it('thaws some of a portion once, as one of its own', async () => {
      const id = await bag(ada);
      const from = await portion(id, 100);
      await expectTxid(patch(ada, `freeze-intervals/${from}`, { note: 'Jar' }));
      const part = { id: uuidv7(), splitFrom: from, thawedAt: THAWED, weightGrams: 30 };
      const txid = await expectTxid(post(ada, 'freeze-intervals', part), 201);
      await expectBoth(txid, id, from, part.id);
      const after = {
        counter: 180,
        frozen: 70,
        portions: [
          [70, null],
          [30, 0.1667],
        ],
      };
      expect(await beans(id)).toMatchObject(after);
      const stored = await row(ada, 'freeze_intervals', part.id);
      expect(stored).toMatchObject({ bag_id: id, note: 'Jar' });
      expect(parseTimestamptz(stored!.frozen_at)).toBe(FROZEN);
      expect(await expectTxid(post(ada, 'freeze-intervals', part))).toBeNull();
      expect(await beans(id)).toMatchObject(after);

      // More than it holds takes what there is, and leaves it empty.
      const rest = { ...part, id: uuidv7(), weightGrams: 500 };
      await expectTxid(post(ada, 'freeze-intervals', rest), 201);
      expect(await beans(id)).toMatchObject({ counter: 250, frozen: 0, total: 250 });
      const more = { ...part, id: uuidv7() };
      expect(await expectTxid(post(ada, 'freeze-intervals', more))).toBeNull();
      expect(await row(ada, 'freeze_intervals', more.id)).toBeUndefined();
    });

    it('undoes a thaw once, as far as the counter still has the beans', async () => {
      const id = await bag(ada);
      const frozen = await portion(id, 100);
      await expectTxid(patch(ada, `freeze-intervals/${frozen}`, thaw));
      await expectTxid(patch(ada, `bags/${id}`, { remainingWeightGrams: 60 }));
      const edit = () => patch(ada, `freeze-intervals/${frozen}`, refreeze);
      await expectEditTouchesRow(edit, () => row(ada, 'freeze_intervals', frozen));
      await expectEditTouchesRow(edit, () => row(ada, 'bags', id));
      expect(await beans(id)).toMatchObject({ counter: 0, frozen: 60, portions: [[60, null]] });
    });

    it('undoes a freeze once, and gives back nothing for a thawed portion', async () => {
      const id = await bag(ada);
      const frozen = await portion(id);
      const txid = await expectTxid(remove(ada, `freeze-intervals/${frozen}`));
      await expectBoth(txid, id);
      expect(await expectTxid(remove(ada, `freeze-intervals/${frozen}`))).toBeNull();
      expect(await beans(id)).toMatchObject({ counter: 250, frozen: 0, portions: [] });

      const thawed = await portion(id, 100);
      await expectTxid(patch(ada, `freeze-intervals/${thawed}`, thaw));
      await expectTxid(remove(ada, `freeze-intervals/${thawed}`));
      expect(await beans(id)).toMatchObject({ counter: 250, frozen: 0, portions: [] });
    });

    it('touches the bag also for an edit that moves nothing', async () => {
      const id = await bag(ada);
      const frozen = await portion(id, 100);
      for (const body of [{ note: 'Top shelf' }, { ...refreeze, note: null }]) {
        const txid = await expectTxid(patch(ada, `freeze-intervals/${frozen}`, body));
        await expectBoth(txid, id, frozen);
      }
      expect(await beans(id)).toMatchObject({ counter: 150, frozen: 100 });
    });

    it('leaves the weights as they were through finishing and reopening', async () => {
      const id = await bag(ada);
      await portion(id, 100);
      await expectTxid(patch(ada, `bags/${id}`, { finished: true }));
      const { finished_at } = (await row(ada, 'bags', id))!;
      await expectTxid(patch(ada, `bags/${id}`, { finished: true }));
      expect((await row(ada, 'bags', id))!.finished_at).toEqual(finished_at);
      expect(await beans(id)).toMatchObject({ counter: 150, frozen: 100, status: 'finished' });
      await expectTxid(patch(ada, `bags/${id}`, { finished: false }));
      expect(await beans(id)).toMatchObject({ counter: 150, frozen: 100, status: 'active' });
    });

    it('stores no date after its own clock, nor a thaw before its freeze', async () => {
      const id = await bag(ada);
      const ahead = '2999-01-01T00:00:00.000Z';
      const frozen = uuidv7();
      const body = { id: frozen, bagId: id, frozenAt: ahead, weightGrams: 100 };
      await expectTxid(post(ada, 'freeze-intervals', body), 201);
      const near = (value: string) =>
        Math.abs(Date.parse(parseTimestamptz(value)) - Date.now()) < 10_000;
      const { frozen_at } = (await row(ada, 'freeze_intervals', frozen))!;
      expect(near(frozen_at)).toBe(true);
      // A device whose clock is behind the one that froze it.
      const part = { id: uuidv7(), splitFrom: frozen, thawedAt: FROZEN, weightGrams: 10 };
      await expectTxid(post(ada, 'freeze-intervals', part), 201);
      expect((await row(ada, 'freeze_intervals', part.id))!.thawed_at).toEqual(frozen_at);
      await expectTxid(
        patch(ada, `freeze-intervals/${frozen}`, { frozenAt: ahead, thawedAt: ahead }),
      );
      expect(near((await row(ada, 'freeze_intervals', frozen))!.thawed_at)).toBe(true);
    });
  });

  // Two devices that were offline: what each did arrives after what the other did.
  describe('writes that arrive late', () => {
    it('freeze what is left by then', async () => {
      const id = await bag(ada);
      await expectTxid(patch(ada, `bags/${id}`, { remainingWeightGrams: 30 }));
      await portion(id, 100);
      expect(await beans(id)).toMatchObject({ counter: 0, frozen: 30, status: 'frozen' });
    });

    it('thaw once when both devices did', async () => {
      const id = await bag(ada);
      const frozen = await portion(id, 100);
      await expectTxid(patch(ada, `freeze-intervals/${frozen}`, thaw));
      const later = { frozenAt: FROZEN, thawedAt: '2026-11-21T08:00:00.000Z' };
      await expectTxid(patch(ada, `freeze-intervals/${frozen}`, later));
      expect(await beans(id)).toMatchObject({ counter: 250, frozen: 0, portions: [[100, 0.4]] });
      // Some of it was on the counter with the rest.
      const part = { id: uuidv7(), splitFrom: frozen, thawedAt: THAWED, weightGrams: 30 };
      expect(await expectTxid(post(ada, 'freeze-intervals', part))).toBeNull();
      expect(await beans(id)).toMatchObject({ counter: 250, frozen: 0, portions: [[100, 0.4]] });
    });

    it('thaw the rest when the other device had thawed some', async () => {
      const id = await bag(ada);
      const frozen = await portion(id, 100);
      const part = { id: uuidv7(), splitFrom: frozen, thawedAt: THAWED, weightGrams: 30 };
      await expectTxid(post(ada, 'freeze-intervals', part), 201);
      await expectTxid(patch(ada, `freeze-intervals/${frozen}`, thaw));
      expect(await beans(id)).toMatchObject({ counter: 250, frozen: 0, total: 250 });
    });

    it('are refused or do nothing once the portion is gone', async () => {
      const id = await bag(ada);
      const frozen = await portion(id, 100);
      await expectTxid(remove(ada, `freeze-intervals/${frozen}`));
      expect((await patch(ada, `freeze-intervals/${frozen}`, thaw)).status).toBe(404);
      const part = { id: uuidv7(), splitFrom: frozen, thawedAt: THAWED, weightGrams: 30 };
      expect(await expectTxid(post(ada, 'freeze-intervals', part))).toBeNull();
      expect(await beans(id)).toMatchObject({ counter: 250, frozen: 0, portions: [] });
    });

    it('move weight on a finished bag, which stays finished', async () => {
      const id = await bag(ada);
      const frozen = await portion(id, 100);
      await expectTxid(patch(ada, `bags/${id}`, { finished: true }));
      await expectTxid(patch(ada, `freeze-intervals/${frozen}`, thaw));
      expect(await beans(id)).toMatchObject({ counter: 250, frozen: 0, status: 'finished' });
    });
  });

  describe('writes at the same moment', () => {
    const ROUNDS = 8;

    it('take a freeze that is sent twice once', async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const id = await bag(ada);
        const body = { id: uuidv7(), bagId: id, frozenAt: FROZEN, weightGrams: 100 };
        const answers = await Promise.all([1, 2, 3].map(() => post(ada, 'freeze-intervals', body)));
        expect(answers.map(({ status }) => status).sort()).toEqual([200, 200, 201]);
        expect(await beans(id)).toMatchObject({ counter: 150, frozen: 100 });
      }
    });

    it('never freeze more than there is', async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const id = await bag(ada);
        const freeze = () =>
          post(ada, 'freeze-intervals', {
            id: uuidv7(),
            bagId: id,
            frozenAt: FROZEN,
            weightGrams: 100,
          });
        const answers = await Promise.all([freeze(), freeze(), freeze(), freeze()]);
        expect(answers.map(({ status }) => status).sort()).toEqual([200, 201, 201, 201]);
        const { counter, frozen, portions } = await beans(id);
        expect([counter, frozen]).toEqual([0, 250]);
        expect(portions.map(([weight]) => weight).sort()).toEqual([100, 100, 50].sort());
      }
    });

    it('thaw a portion once, whole or in parts', async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const id = await bag(ada);
        const frozen = await portion(id, 100);
        const part = { id: uuidv7(), splitFrom: frozen, thawedAt: THAWED, weightGrams: 30 };
        await Promise.all([
          patch(ada, `freeze-intervals/${frozen}`, thaw),
          patch(ada, `freeze-intervals/${frozen}`, thaw),
          post(ada, 'freeze-intervals', part),
          post(ada, 'freeze-intervals', part),
        ]);
        expect(await beans(id)).toMatchObject({ counter: 250, frozen: 0, total: 250 });
      }
    });

    it('keep the total through a storm of repeats', async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const id = await bag(ada);
        const [one, two] = [await portion(id, 60.3), await portion(id, 80.4)];
        const part = { id: uuidv7(), splitFrom: one, thawedAt: THAWED, weightGrams: 20.1 };
        const fresh = { id: uuidv7(), bagId: id, frozenAt: FROZEN, weightGrams: 33.3 };
        const writes = [
          () => patch(ada, `freeze-intervals/${one}`, thaw),
          () => patch(ada, `freeze-intervals/${one}`, refreeze),
          () => patch(ada, `freeze-intervals/${two}`, thaw),
          () => remove(ada, `freeze-intervals/${two}`),
          () => post(ada, 'freeze-intervals', part),
          () => post(ada, 'freeze-intervals', fresh),
          () => patch(ada, `bags/${id}`, { finished: round % 2 === 0 }),
        ];
        const answers = await Promise.all([...writes, ...writes].map((write) => write()));
        for (const { status } of answers) expect([200, 201, 404]).toContain(status);
        expect((await beans(id)).total).toBe(250);
      }
    });

    it('either freeze the beans of a bag or delete it', async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const id = await bag(ada);
        const frozen = await portion(id, 100);
        const answers = await Promise.all([
          post(ada, 'freeze-intervals', { id: uuidv7(), bagId: id, frozenAt: FROZEN }),
          patch(ada, `freeze-intervals/${frozen}`, thaw),
          remove(ada, `bags/${id}`),
        ]);
        for (const { status } of answers) expect([200, 201, 404]).toContain(status);
        expect(await row(ada, 'bags', id)).toBeUndefined();
        const left = await sql`SELECT id FROM freeze_intervals WHERE bag_id=${id}`;
        expect(left).toHaveLength(0);
      }
    });
  });

  it('shows nothing of one bar to another, and lets nothing refer to it', async () => {
    const id = await bag(ada);
    const frozen = await portion(id, 100);
    const coffeeId = (await row(ada, 'bags', id))!.coffee_id as string;
    const all = async () => [
      await row(ada, 'coffees', coffeeId),
      await row(ada, 'bags', id),
      await row(ada, 'freeze_intervals', frozen),
    ];
    const before = await all();
    for (const [path, body] of [
      [`coffees/${coffeeId}`, { name: 'Mine' }],
      [`bags/${id}`, { remainingWeightGrams: 0 }],
      [`freeze-intervals/${frozen}`, thaw],
    ] as const) {
      expect((await patch(bob, path, body)).status, path).toBe(404);
      expect(await expectTxid(remove(bob, path)), path).toBeNull();
      expect((await server.request(path, { method: 'PATCH', body })).status).toBe(401);
      expect((await patch(bob, path, { ...body, barId: ada.barId })).status).toBe(400);
    }
    const borrowed = { id: uuidv7(), coffeeId, initialWeightGrams: 250, currency: 'EUR' };
    expect((await post(bob, 'bags', borrowed)).status).toBe(404);
    const theirs = { id: uuidv7(), bagId: id, frozenAt: FROZEN };
    expect((await post(bob, 'freeze-intervals', theirs)).status).toBe(404);
    const part = { id: uuidv7(), splitFrom: frozen, thawedAt: THAWED, weightGrams: 10 };
    expect(await expectTxid(post(bob, 'freeze-intervals', part))).toBeNull();
    // The database itself refuses a reference across bars.
    await expect(
      sql`INSERT INTO freeze_intervals (bar_id, id, bag_id, frozen_at, weight_grams)
        VALUES (${bob.barId}, ${uuidv7()}, ${id}, now(), 1)`,
    ).rejects.toThrow(/foreign key/);
    // An id that another bar has is as good as any, and names a row of its own.
    await expectTxid(post(bob, 'coffees', { id: coffeeId, name: 'Bob’s' }), 201);
    await expectTxid(post(bob, 'bags', { ...borrowed, id }), 201);
    await expectTxid(patch(bob, `bags/${id}`, { remainingWeightGrams: 1 }));
    expect(await all()).toEqual(before);
  });

  it('goes with the account, and only that one', async () => {
    const { addDemoCellar } = await import('../db/demo');
    const leaving = await server.account('Asia/Tokyo');
    const { barId, id: userId } = leaving;
    const context = { barId, userId, zone: 'Asia/Tokyo', now: new Date() };
    await server.db.transaction((tx) => addDemoCellar(tx, context));
    const tables = [
      'grinders',
      'burr_zero_events',
      'brewers',
      'coffees',
      'bags',
      'freeze_intervals',
      'brew_logs',
      'caffeine_entries',
    ];
    const count = async (table: string, barId: string) =>
      (await sql`SELECT id FROM ${sql(table)} WHERE bar_id=${barId}`).length;
    for (const table of tables) expect(await count(table, leaving.barId), table).toBeGreaterThan(0);
    const statuses = await sql`SELECT DISTINCT status FROM bags
      WHERE bar_id=${leaving.barId} ORDER BY status`;
    expect(statuses.map(({ status }) => status)).toEqual([
      'active',
      'finished',
      'frozen',
      'resting',
    ]);
    const adas = await count('bags', ada.barId);
    await sql`DELETE FROM bars WHERE id=${leaving.barId}`;
    for (const table of tables) expect(await count(table, leaving.barId), table).toBe(0);
    expect(await count('bags', ada.barId)).toBe(adas);
  });
});
