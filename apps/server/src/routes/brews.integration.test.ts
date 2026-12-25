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
const BREWED = '2026-11-25T07:30:00.000Z';
const thaw = { frozenAt: FROZEN, thawedAt: THAWED };
const SCALE = { scaleMin: 0, scaleMax: 40, scaleStep: 1 };

type Place = { bagId: string; brewerId: string; grinderId: string };

// Run inside the worktree stack. Each suite migrates and drops its own empty database.
describe.skipIf(!testPostgres)('brews against Postgres', { timeout: 60_000 }, () => {
  let server: TestServer;
  let sql: TestServer['sql'];
  let ada: TestAccount;
  let bob: TestAccount;

  const post = (as: TestAccount, path: string, body: unknown) => server.request(path, { body, as });
  const patch = (as: TestAccount, path: string, body: unknown) =>
    server.request(path, { method: 'PATCH', body, as });
  const remove = (as: TestAccount, path: string) => server.request(path, { method: 'DELETE', as });
  const row = async (table: string, id: string, as = ada) =>
    (await sql`SELECT *, xmin::text FROM ${sql(table)} WHERE bar_id=${as.barId} AND id=${id}`)[0];

  async function add(path: string, values: object, as = ada) {
    const id = uuidv7();
    await expectTxid(post(as, path, { id, ...values }), 201);
    return id;
  }
  /** A bag of Ada's with what it is brewed with. */
  async function place(values: object = {}, as = ada): Promise<Place> {
    const coffeeId = await add('coffees', { name: 'Kenya', roaster: 'Lantern' }, as);
    const bag = { coffeeId, initialWeightGrams: 250, currency: 'EUR', openedDate: '2026-11-01' };
    return {
      bagId: await add('bags', { ...bag, ...values }, as),
      brewerId: await add('brewers', { name: 'Machine', archetype: 'espresso' }, as),
      grinderId: await add('grinders', { name: 'Niche', ...SCALE }, as),
    };
  }
  const freeze = (bagId: string, weightGrams?: number) =>
    add('freeze-intervals', { bagId, frozenAt: FROZEN, weightGrams });
  const brewOf = (at: Place, values: object = {}) => ({
    id: uuidv7(),
    brewedAt: BREWED,
    doseGrams: 18,
    ...at,
    ...values,
  });
  async function log(at: Place, values: object = {}) {
    const brew = brewOf(at, values);
    await expectTxid(post(ada, 'brews', brew), 201);
    return brew.id;
  }
  const ground = (freezeIntervalId: string | null) => ({ groundFrozen: true, freezeIntervalId });

  /** Where the beans of a bag of Ada's are, having checked all that must hold of its brews. */
  async function beans(bagId: string) {
    const bag = (await row('bags', bagId))!;
    const portions = await sql`SELECT * FROM freeze_intervals
      WHERE bar_id=${ada.barId} AND bag_id=${bagId} AND thawed_at IS NULL`;
    const brews = await sql`SELECT * FROM brew_logs WHERE bar_id=${ada.barId} AND bag_id=${bagId}`;
    const tenths = (grams: number) => Number(grams.toFixed(6));
    const frozen = tenths(portions.reduce((sum, one) => sum + one.weight_grams, 0));
    const taken = tenths(brews.reduce((sum, one) => sum + one.deducted_grams, 0));
    const counter: number = bag.remaining_weight_grams;
    expect(counter).toBeGreaterThanOrEqual(0);
    expect(bag.status).toBe(
      bagStatus(
        {
          remainingWeightGrams: counter,
          openedDate: bag.opened_date,
          finishedAt: bag.finished_at,
        },
        frozen,
      ),
    );
    for (const brew of brews) {
      const entries = await sql`SELECT * FROM caffeine_entries
        WHERE bar_id=${ada.barId} AND brew_log_id=${brew.id}`;
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        id: brew.id,
        user_id: ada.id,
        source: 'brew',
        consumed_at: brew.brewed_at,
        label: brew.snapshot_coffee_name,
        caffeine_mg: brew.snapshot_estimated_caffeine_mg,
        deleted_at: brew.deleted_at,
      });
    }
    return { counter, frozen, taken, status: bag.status as string };
  }
  /** One transaction changed all of these. */
  async function expectAll(txid: number | null, rows: [table: string, id: string][]) {
    for (const [table, id] of rows) expect((await row(table, id))!.xmin, table).toBe(String(txid));
  }
  const snapshotOf = async (id: string) =>
    Object.fromEntries(
      Object.entries((await row('brew_logs', id))!).filter(([field]) =>
        field.startsWith('snapshot_'),
      ),
    );

  beforeAll(async () => {
    server = await startTestServer('brews');
    sql = server.sql;
    ada = await server.account('Europe/Berlin');
    bob = await server.account('America/New_York');
  }, 60_000);
  afterAll(async () => server?.stop());

  describe('logging', () => {
    it('takes the dose, opens the bag and adds the caffeine, in one transaction', async () => {
      const at = await place({ openedDate: null, roastDate: '2026-11-10', priceCents: 2200 });
      const brew = brewOf(at, {
        servings: 0.5,
        grindSetting: 4.3,
        extractionParams: [
          { name: 'Zest', value: 'a' },
          { name: '2', value: 'b' },
          { name: '1', value: 'c' },
        ],
      });
      const txid = await expectTxid(post(ada, 'brews', brew), 201);
      await expectAll(txid, [
        ['brew_logs', brew.id],
        ['bags', at.bagId],
        ['caffeine_entries', brew.id],
      ]);
      expect(await beans(at.bagId)).toEqual({
        counter: 232,
        frozen: 0,
        taken: 18,
        status: 'active',
      });
      expect((await row('bags', at.bagId))!.opened_date).toBe('2026-11-25');
      const stored = await row('brew_logs', brew.id);
      expect(stored).toMatchObject({
        logged_by: ada.id,
        archetype: 'espresso',
        drink_style: 'straight_espresso',
        grind_setting: 4.3,
        deducted_grams: 18,
        snapshot_coffee_name: 'Kenya',
        snapshot_roaster: 'Lantern',
        snapshot_grinder_name: 'Niche',
        snapshot_brewer_name: 'Machine',
        // 08:30 in Berlin.
        snapshot_effective_age_days: 15.35,
        snapshot_days_since_opened: 0,
        snapshot_cost_cents: 158,
        snapshot_estimated_caffeine_mg: 188,
        deleted_at: null,
      });
      expect(stored!.extraction_params.map(({ name }: { name: string }) => name)).toEqual([
        'Zest',
        '2',
        '1',
      ]);
      expect((await row('caffeine_entries', brew.id))!.servings).toBe(0.5);
    });

    // A failure would be sent again for good, and hold up every change after it.
    it('stores the cost of the dearest dose there can be', async () => {
      const at = await place({ initialWeightGrams: 1, priceCents: 100_000_000 });
      const id = await log(at, { doseGrams: 1000 });
      expect((await row('brew_logs', id))!.snapshot_cost_cents).toBe(100_000_000_000);
    });

    it('happens once, however often and whenever it is sent', async () => {
      const at = await place();
      const other = await place();
      const portion = await freeze(at.bagId, 100);
      const brew = brewOf(at, ground(portion));
      await expectTxid(post(ada, 'brews', brew), 201);
      const all = async () => [
        await row('brew_logs', brew.id),
        await row('bags', at.bagId),
        await row('freeze_intervals', portion),
        await row('caffeine_entries', brew.id),
      ];
      const before = await all();
      expect(await expectTxid(post(ada, 'brews', brew))).toBeNull();
      expect(await expectTxid(post(ada, 'brews', { ...brew, doseGrams: 30 }))).toBeNull();
      expect(await all()).toEqual(before);
      // Once it is deleted, or its bag is gone, too.
      await expectTxid(patch(ada, `brews/${brew.id}`, { deleted: true }));
      expect(await expectTxid(post(ada, 'brews', brew))).toBeNull();
      expect(await beans(at.bagId)).toMatchObject({ counter: 150, frozen: 100, taken: 0 });
      await expectTxid(patch(ada, `brews/${brew.id}`, { bagId: other.bagId, deleted: false }));
      await expectTxid(remove(ada, `bags/${at.bagId}`));
      expect(await expectTxid(post(ada, 'brews', brew))).toBeNull();
      expect(await beans(other.bagId)).toMatchObject({ counter: 232, taken: 18 });
    });

    it('takes what a bag that runs out still has', async () => {
      const at = await place({ remainingWeightGrams: 25 });
      const [first, second, third] = [await log(at), await log(at), await log(at)];
      const took = async (id: string) => (await row('brew_logs', id))!.deducted_grams;
      expect([await took(first), await took(second), await took(third)]).toEqual([18, 7, 0]);
      expect(await beans(at.bagId)).toMatchObject({ counter: 0, taken: 25, status: 'active' });
      for (const id of [first, second, third])
        await expectTxid(patch(ada, `brews/${id}`, { deleted: true }));
      expect(await beans(at.bagId)).toMatchObject({ counter: 25, taken: 0 });
    });

    it('takes from the freezer, and leaves the bag there when that is all it has', async () => {
      const at = await place();
      const portion = await freeze(at.bagId);
      const brew = brewOf(at, ground(portion));
      const txid = await expectTxid(post(ada, 'brews', brew), 201);
      await expectAll(txid, [
        ['bags', at.bagId],
        ['freeze_intervals', portion],
      ]);
      expect(await beans(at.bagId)).toMatchObject({ counter: 0, frozen: 232, status: 'frozen' });
    });

    it('leaves nothing behind when it is refused', async () => {
      const at = await place({ openedDate: null });
      const other = await place();
      const portion = await freeze(other.bagId, 50);
      const drink = await add('caffeine-entries', {
        source: 'preset',
        consumedAt: BREWED,
        label: 'Tea',
        caffeineMg: 47,
      });
      const before = await row('bags', at.bagId);
      for (const [status, values] of [
        [404, { brewerId: uuidv7() }],
        [404, { bagId: uuidv7() }],
        [400, ground(portion)],
        [400, { freezeIntervalId: portion }],
        [400, { barId: ada.barId }],
        [409, { id: drink }],
      ] as const) {
        const brew = brewOf(at, values);
        expect((await post(ada, 'brews', brew)).status, JSON.stringify(values)).toBe(status);
        expect(await row('brew_logs', brew.id)).toBeUndefined();
      }
      expect(await row('bags', at.bagId)).toEqual(before);
      expect(await row('caffeine_entries', drink)).toMatchObject({ source: 'preset' });
    });

    it('leaves out a grinder, portion or earlier brew that is gone', async () => {
      const at = await place();
      const gone = { grinderId: uuidv7(), previousBrewId: uuidv7(), ...ground(uuidv7()) };
      expect(await row('brew_logs', await log(at, gone))).toMatchObject({
        grinder_id: null,
        snapshot_grinder_name: null,
        previous_brew_id: null,
        ground_frozen: true,
        freeze_interval_id: null,
        deducted_grams: 18,
      });
      const first = await log(at);
      expect((await row('brew_logs', await log(at, { previousBrewId: first })))!).toMatchObject({
        previous_brew_id: first,
      });
      const own = uuidv7();
      await log(at, { id: own, previousBrewId: own });
      expect((await row('brew_logs', own))!.previous_brew_id).toBeNull();
    });

    it('stores no time after its own clock', async () => {
      const id = await log(await place(), { brewedAt: '2999-01-01T00:00:00.000Z' });
      const { brewed_at } = (await row('brew_logs', id))!;
      expect(Math.abs(Date.parse(parseTimestamptz(brewed_at)) - Date.now())).toBeLessThan(10_000);
    });
  });

  // The table of docs/data-model.md, "What each write does".
  describe('an edit, delete or restore', () => {
    /** Sends it three times, and holds each row it is said to change to the rule for edits. */
    async function expectTouches(id: string, body: object, rows: [table: string, id: string][]) {
      for (const [table, each] of [
        ['brew_logs', id] as const,
        ['caffeine_entries', id] as const,
        ...rows,
      ])
        await expectEditTouchesRow(
          () => patch(ada, `brews/${id}`, body),
          () => row(table, each),
        );
    }

    it('of anything but the weight moves none, and touches every row', async () => {
      const at = await place();
      const portion = await freeze(at.bagId, 100);
      const id = await log(at, { ...ground(portion), servings: 0.5 });
      const after = { counter: 150, frozen: 82, taken: 18, status: 'active' };
      for (const body of [
        { rating: 4, notes: 'Plum', tasteBucket: 'balanced' },
        { grindSetting: 4.4, waterTempC: 93.5, yieldGrams: 36, brewTimeSeconds: 28.1 },
        { drinkStyle: 'custom', drinkStyleCustom: 'Bon bon' },
        { grinderId: null },
        { grinderId: at.grinderId },
        { brewedAt: '2026-11-24T07:30:00.000Z' },
        { extractionParams: [{ name: 'Bloom', value: '45 s' }] },
        { extractionParams: null },
      ]) {
        await expectTouches(id, body, [
          ['bags', at.bagId],
          ['freeze_intervals', portion],
        ]);
        expect(await beans(at.bagId), JSON.stringify(body)).toEqual(after);
      }
      expect((await row('caffeine_entries', id))!.servings).toBe(0.5);
    });

    it('of the dose gives back what it took and takes again', async () => {
      const at = await place({ priceCents: 2200 });
      const portion = await freeze(at.bagId, 100);
      const [frozen, room] = [await log(at, ground(portion)), await log(at)];
      await expectTouches(frozen, { doseGrams: 20 }, [
        ['bags', at.bagId],
        ['freeze_intervals', portion],
      ]);
      expect(await beans(at.bagId)).toMatchObject({ counter: 132, frozen: 80, taken: 38 });
      await expectTouches(room, { doseGrams: 15.5 }, [['bags', at.bagId]]);
      expect(await beans(at.bagId)).toMatchObject({ counter: 134.5, frozen: 80 });
      expect(await snapshotOf(room)).toMatchObject({
        snapshot_cost_cents: 136,
        snapshot_estimated_caffeine_mg: 162,
      });
      // More than there is.
      await expectTouches(room, { doseGrams: 500 }, [['bags', at.bagId]]);
      expect(await beans(at.bagId)).toMatchObject({ counter: 0, frozen: 80, taken: 170 });
      await expectTouches(room, { doseGrams: 18 }, [['bags', at.bagId]]);
      expect(await beans(at.bagId)).toMatchObject({ counter: 132, frozen: 80, taken: 38 });
    });

    it('of the bag moves it there, with its coffee, and opens that bag', async () => {
      const at = await place();
      const to = await place({ openedDate: null });
      const portion = await freeze(at.bagId, 100);
      const id = await log(at, ground(portion));
      const first = await expectTxid(patch(ada, `brews/${id}`, { bagId: to.bagId }));
      await expectAll(first, [
        ['bags', at.bagId],
        ['bags', to.bagId],
        ['freeze_intervals', portion],
      ]);
      // Sent again, it knows nothing of the old bag any more.
      await expectTouches(id, { bagId: to.bagId }, [['bags', to.bagId]]);
      expect(await beans(at.bagId)).toMatchObject({ counter: 150, frozen: 100, taken: 0 });
      expect(await beans(to.bagId)).toMatchObject({ counter: 232, taken: 18, status: 'active' });
      expect((await row('bags', to.bagId))!.opened_date).toBe('2026-11-25');
      const { coffee_id } = (await row('bags', to.bagId))!;
      expect(await row('brew_logs', id)).toMatchObject({
        coffee_id,
        ground_frozen: true,
        freeze_interval_id: null,
        snapshot_days_since_opened: 0,
      });
      // With a portion of the new bag.
      const jar = await freeze(at.bagId, 50);
      await expectTouches(id, { bagId: at.bagId, ...ground(jar) }, [
        ['bags', at.bagId],
        ['freeze_intervals', jar],
      ]);
      expect(await beans(at.bagId)).toMatchObject({ counter: 100, frozen: 132, taken: 18 });
      expect(await beans(to.bagId)).toMatchObject({ counter: 250, taken: 0 });
    });

    it('of the portion moves it between the freezer and the counter', async () => {
      const at = await place();
      const [jar, tin] = [await freeze(at.bagId, 100), await freeze(at.bagId, 10)];
      const id = await log(at);
      const bag: [string, string] = ['bags', at.bagId];
      await expectTouches(id, ground(jar), [bag, ['freeze_intervals', jar]]);
      expect(await beans(at.bagId)).toMatchObject({ counter: 140, frozen: 92 });
      const txid = await expectTxid(patch(ada, `brews/${id}`, ground(tin)));
      await expectAll(txid, [bag, ['freeze_intervals', jar], ['freeze_intervals', tin]]);
      expect(await beans(at.bagId)).toMatchObject({ counter: 140, frozen: 100, taken: 10 });
      await expectTouches(id, { groundFrozen: false, freezeIntervalId: null }, [bag]);
      expect(await beans(at.bagId)).toMatchObject({ counter: 122, frozen: 110, taken: 18 });
    });

    it('of the brewer changes what it is and its caffeine', async () => {
      const at = await place();
      const id = await log(at);
      const v60 = await add('brewers', { name: 'V60', archetype: 'pour_over' });
      await expectTouches(id, { brewerId: v60 }, [['bags', at.bagId]]);
      expect(await row('brew_logs', id)).toMatchObject({
        archetype: 'pour_over',
        snapshot_brewer_name: 'V60',
        snapshot_estimated_caffeine_mg: 242,
      });
      expect(await beans(at.bagId)).toMatchObject({ counter: 232, taken: 18 });
    });

    it('deletes and restores, once each', async () => {
      const at = await place();
      const portion = await freeze(at.bagId, 100);
      const id = await log(at, { ...ground(portion), servings: 0.5 });
      const before = await snapshotOf(id);
      const rows: [string, string][] = [
        ['bags', at.bagId],
        ['freeze_intervals', portion],
      ];
      await expectTouches(id, { deleted: true }, rows);
      expect(await beans(at.bagId)).toMatchObject({ counter: 150, frozen: 100, taken: 0 });
      expect((await row('caffeine_entries', id))!.deleted_at).not.toBeNull();
      // The bag has changed since, and the snapshots have not.
      await expectTxid(patch(ada, `bags/${at.bagId}`, { roastDate: '2026-10-01' }));
      await expectTouches(id, { deleted: false }, rows);
      expect(await beans(at.bagId)).toMatchObject({ counter: 150, frozen: 82, taken: 18 });
      expect(await snapshotOf(id)).toEqual(before);
      expect(await row('caffeine_entries', id)).toMatchObject({ deleted_at: null, servings: 0.5 });
    });

    it('of a deleted brew moves nothing until it is restored', async () => {
      const at = await place();
      const id = await log(at);
      await expectTxid(patch(ada, `brews/${id}`, { deleted: true }));
      await expectTouches(id, { doseGrams: 30, rating: 2 }, [['bags', at.bagId]]);
      expect(await beans(at.bagId)).toMatchObject({ counter: 250, taken: 0 });
      await expectTxid(patch(ada, `brews/${id}`, { deleted: false }));
      expect(await beans(at.bagId)).toMatchObject({ counter: 220, taken: 30 });
    });

    it('of the bag of a deleted brew opens that bag once it is restored', async () => {
      const at = await place();
      const to = await place({ openedDate: null });
      const id = await log(at);
      await expectTxid(patch(ada, `brews/${id}`, { deleted: true }));
      await expectTouches(id, { bagId: to.bagId }, [['bags', to.bagId]]);
      expect((await row('bags', to.bagId))!.opened_date).toBeNull();
      expect((await row('brew_logs', id))!.snapshot_days_since_opened).toBeNull();
      await expectTouches(id, { deleted: false }, [['bags', to.bagId]]);
      expect((await row('bags', to.bagId))!.opened_date).toBe('2026-11-25');
      expect((await row('brew_logs', id))!.snapshot_days_since_opened).toBe(0);
    });

    it('is refused whole when a part of it cannot be', async () => {
      const at = await place();
      const other = await place();
      const [own, foreign] = [await freeze(at.bagId, 40), await freeze(other.bagId, 40)];
      const id = await log(at, ground(own));
      const all = async () => [
        await row('brew_logs', id),
        await row('caffeine_entries', id),
        await row('bags', at.bagId),
        await row('bags', other.bagId),
        await row('freeze_intervals', own),
        await row('freeze_intervals', foreign),
      ];
      const before = await all();
      for (const [status, body] of [
        [404, { doseGrams: 5, bagId: uuidv7() }],
        [404, { doseGrams: 5, brewerId: uuidv7() }],
        [400, { doseGrams: 5, ...ground(foreign) }],
        [400, { doseGrams: 5, bagId: other.bagId, ...ground(own) }],
        [400, { doseGrams: 5, servings: 1 }],
        [400, {}],
      ] as const)
        expect((await patch(ada, `brews/${id}`, body)).status, JSON.stringify(body)).toBe(status);
      expect(await all()).toEqual(before);
      expect((await patch(ada, `brews/${uuidv7()}`, { rating: 1 })).status).toBe(404);
    });

    it('keeps snapshots through every change to what it was made with', async () => {
      const at = await place({ roastDate: '2026-11-10', priceCents: 2200 });
      const portion = await freeze(at.bagId, 100);
      const id = await log(at, ground(portion));
      const before = await snapshotOf(id);
      const { coffee_id } = (await row('bags', at.bagId))!;
      for (const [path, body] of [
        [`coffees/${coffee_id}`, { name: 'Peru', roaster: null, archived: true }],
        [`coffees/${coffee_id}`, { caffeineClass: 'decaf', customCaffeineFraction: null }],
        [`bags/${at.bagId}`, { roastDate: null, openedDate: null, priceCents: 1, currency: 'USD' }],
        [`grinders/${at.grinderId}`, { name: 'Encore', archived: true }],
        [`brewers/${at.brewerId}`, { name: 'Old', extractionFactorOverride: 0.1 }],
        [`freeze-intervals/${portion}`, thaw],
      ] as const)
        await expectTxid(patch(ada, path, body));
      await expectTxid(remove(ada, `freeze-intervals/${portion}`));
      expect(await snapshotOf(id)).toEqual(before);
      // Nor does an edit that is about none of them.
      await expectTxid(patch(ada, `brews/${id}`, { rating: 5 }));
      expect(await snapshotOf(id)).toEqual(before);
    });
  });

  // Offline, or from two devices: each arrives after things have changed.
  describe('writes that arrive late', () => {
    it('take from the counter once their portion is thawed or gone', async () => {
      const at = await place();
      const portion = await freeze(at.bagId, 100);
      const early = await log(at, ground(portion));
      await expectTxid(patch(ada, `freeze-intervals/${portion}`, thaw));
      const brew = brewOf(at, ground(portion));
      const txid = await expectTxid(post(ada, 'brews', brew), 201);
      // The device takes it from the portion, and waits for that row too.
      await expectAll(txid, [['freeze_intervals', portion]]);
      expect(await beans(at.bagId)).toMatchObject({ counter: 214, frozen: 0, taken: 36 });
      await expectTxid(patch(ada, `brews/${early}`, { deleted: true }));
      expect(await beans(at.bagId)).toMatchObject({ counter: 232, frozen: 0, taken: 18 });

      const second = await freeze(at.bagId, 50);
      const frozen = await log(at, ground(second));
      const removed = await expectTxid(remove(ada, `freeze-intervals/${second}`));
      await expectAll(removed, [['brew_logs', frozen]]);
      expect(await row('brew_logs', frozen)).toMatchObject({
        ground_frozen: true,
        freeze_interval_id: null,
      });
      await expectTxid(patch(ada, `brews/${frozen}`, { deleted: true }));
      expect(await beans(at.bagId)).toMatchObject({ counter: 232, frozen: 0, taken: 18 });
    });

    it('count from an adjusted weight, whichever came first', async () => {
      const at = await place();
      const id = await log(at);
      await expectTxid(patch(ada, `bags/${at.bagId}`, { remainingWeightGrams: 100 }));
      await log(at, { brewedAt: '2026-11-02T08:00:00.000Z' });
      await expectTxid(patch(ada, `brews/${id}`, { deleted: true }));
      expect(await beans(at.bagId)).toMatchObject({ counter: 100 });
    });

    it('open the bag on the day of the first to arrive', async () => {
      const at = await place({ openedDate: null });
      await log(at);
      const id = await log(at, { brewedAt: '2026-11-20T08:00:00.000Z' });
      expect((await row('bags', at.bagId))!.opened_date).toBe('2026-11-25');
      expect((await row('brew_logs', id))!.snapshot_days_since_opened).toBe(0);
    });

    it('move weight on a finished bag, which stays finished', async () => {
      const at = await place();
      await expectTxid(patch(ada, `bags/${at.bagId}`, { finished: true }));
      await log(at);
      expect(await beans(at.bagId)).toMatchObject({ counter: 232, status: 'finished' });
    });
  });

  describe('writes at the same moment', () => {
    const ROUNDS = 8;

    it('log a brew that is sent several times once', async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const at = await place();
        const brew = brewOf(at);
        const answers = await Promise.all([1, 2, 3].map(() => post(ada, 'brews', brew)));
        expect(answers.map(({ status }) => status).sort()).toEqual([200, 200, 201]);
        expect(await beans(at.bagId)).toMatchObject({ counter: 232, taken: 18 });
      }
    });

    it('take each of their doses from one bag, and never more than it has', async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const at = await place({ remainingWeightGrams: 50 });
        const brews = [1, 2, 3, 4].map(() => brewOf(at));
        await Promise.all(brews.map((brew) => expectTxid(post(ada, 'brews', brew), 201)));
        const took = await Promise.all(
          brews.map(async ({ id }) => (await row('brew_logs', id))!.deducted_grams as number),
        );
        expect(took.sort((a, b) => a - b)).toEqual([0, 14, 18, 18]);
        expect(await beans(at.bagId)).toMatchObject({ counter: 0, taken: 50 });
      }
    });

    it('swap two brews between two bags', async () => {
      const [one, two] = [await place(), await place()];
      const [a, b] = [await log(one), await log(two)];
      for (let round = 0; round < ROUNDS; round++) {
        const [there, back] = round % 2 ? [one, two] : [two, one];
        await Promise.all([
          expectTxid(patch(ada, `brews/${a}`, { bagId: there.bagId })),
          expectTxid(patch(ada, `brews/${b}`, { bagId: back.bagId })),
          log(one),
          log(two),
        ]);
      }
      for (const { bagId } of [one, two])
        expect(await beans(bagId)).toMatchObject({ counter: 250 - 18 * 9, taken: 18 * 9 });
    });

    it('keep every gram through a storm of repeats', async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const at = await place();
        const [jar, tin] = [await freeze(at.bagId, 60.3), await freeze(at.bagId, 30.4)];
        const [a, b] = [await log(at), await log(at, ground(jar))];
        const fresh = brewOf(at, { doseGrams: 21.7, ...ground(tin) });
        const part = { id: uuidv7(), splitFrom: jar, thawedAt: THAWED, weightGrams: 20.1 };
        const writes = [
          () => post(ada, 'brews', fresh),
          () => patch(ada, `brews/${a}`, { deleted: true }),
          () => patch(ada, `brews/${a}`, { deleted: false }),
          () => patch(ada, `brews/${a}`, { doseGrams: 22.3, ...ground(tin) }),
          () => patch(ada, `brews/${b}`, { doseGrams: 15.5 }),
          () => patch(ada, `freeze-intervals/${jar}`, thaw),
          () => patch(ada, `freeze-intervals/${jar}`, { ...thaw, thawedAt: null }),
          () => post(ada, 'freeze-intervals', part),
          () => remove(ada, `freeze-intervals/${tin}`),
          () => patch(ada, `caffeine-entries/${b}`, { servings: 0.25 }),
          () => remove(ada, `grinders/${at.grinderId}`),
          () => remove(ada, `brewers/${at.brewerId}`),
          () => remove(ada, `bags/${at.bagId}`),
        ];
        const answers = await Promise.all([...writes, ...writes].map((write) => write()));
        for (const { status } of answers) expect([200, 201, 404, 409]).toContain(status);
        const { counter, frozen, taken } = await beans(at.bagId);
        expect(Number((counter + frozen + taken).toFixed(6))).toBe(250);
      }
    });

    it('either log a brew or delete what it needs', async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const at = await place();
        const path = round % 2 ? `bags/${at.bagId}` : `brewers/${at.brewerId}`;
        const brew = brewOf(at);
        const [logged, removed] = await Promise.all([post(ada, 'brews', brew), remove(ada, path)]);
        expect([
          [201, 409],
          [404, 200],
        ]).toContainEqual([logged.status, removed.status]);
        expect(Boolean(await row('brew_logs', brew.id))).toBe(logged.status === 201);
      }
    });
  });

  describe('deleting what a brew names', () => {
    it('waits until no brew uses it', async () => {
      const at = await place();
      const id = await log(at);
      for (const [path, error] of [
        [`bags/${at.bagId}`, 'That bag still has brews'],
        [`brewers/${at.brewerId}`, 'That brewer still has brews'],
        [`grinders/${at.grinderId}`, 'That grinder still has brews'],
      ] as const) {
        const refused = await remove(ada, path);
        expect(refused.status).toBe(409);
        expect(await refused.json()).toEqual({ error });
      }
      expect(await beans(at.bagId)).toMatchObject({ counter: 232, taken: 18 });
      expect((await row('brew_logs', id))!.grinder_id).toBe(at.grinderId);
    });

    it('leaves deleted brews without their grinder', async () => {
      const at = await place();
      const id = await log(at);
      await expectTxid(patch(ada, `brews/${id}`, { deleted: true }));
      const txid = await expectTxid(remove(ada, `grinders/${at.grinderId}`));
      await expectAll(txid, [['brew_logs', id]]);
      expect(await row('brew_logs', id)).toMatchObject({
        grinder_id: null,
        snapshot_grinder_name: 'Niche',
      });
      expect(await expectTxid(remove(ada, `grinders/${at.grinderId}`))).toBeNull();
    });

    it.each(['bag', 'brewer'] as const)(
      'removes the deleted brews of a %s for good',
      async (what) => {
        const at = await place();
        const kept = await place();
        const [first, second] = [await log(at), uuidv7()];
        await log(at, { id: second, previousBrewId: first });
        const next = await log(kept, { previousBrewId: second });
        const unrelated = await log(kept, { previousBrewId: next });
        for (const id of [first, second])
          await expectTxid(patch(ada, `brews/${id}`, { deleted: true }));
        const path = what === 'bag' ? `bags/${at.bagId}` : `brewers/${at.brewerId}`;
        const txid = await expectTxid(remove(ada, path));
        for (const id of [first, second]) {
          expect(await row('brew_logs', id)).toBeUndefined();
          expect(await row('caffeine_entries', id)).toBeUndefined();
          expect((await patch(ada, `brews/${id}`, { deleted: false })).status).toBe(404);
        }
        await expectAll(txid, [['brew_logs', next]]);
        expect((await row('brew_logs', next))!.previous_brew_id).toBeNull();
        expect((await row('brew_logs', unrelated))!.previous_brew_id).toBe(next);
        expect(await expectTxid(remove(ada, path))).toBeNull();
      },
    );
  });

  describe('drinks from outside', () => {
    const drink = (values: object = {}) => ({
      id: uuidv7(),
      source: 'preset',
      consumedAt: BREWED,
      label: ' Matcha ',
      caffeineMg: 70,
      ...values,
    });

    it('are added once', async () => {
      const body = drink();
      await expectTxid(post(ada, 'caffeine-entries', body), 201);
      const stored = await row('caffeine_entries', body.id);
      expect(stored).toMatchObject({
        user_id: ada.id,
        source: 'preset',
        brew_log_id: null,
        label: 'Matcha',
        caffeine_mg: 70,
        servings: 1,
      });
      expect(await expectTxid(post(ada, 'caffeine-entries', { ...body, label: 'Tea' }))).toBeNull();
      expect(await row('caffeine_entries', body.id)).toEqual(stored);
      expect((await post(ada, 'caffeine-entries', drink({ source: 'brew' }))).status).toBe(400);
    });

    it('are touched again when the same edit is sent again', async () => {
      const added = drink();
      const { id } = added;
      await expectTxid(post(ada, 'caffeine-entries', added), 201);
      for (const body of [
        { servings: 2.5 },
        { label: 'Tea', caffeineMg: 47, consumedAt: THAWED },
        { deleted: true },
        { deleted: false },
      ])
        await expectEditTouchesRow(
          () => patch(ada, `caffeine-entries/${id}`, body),
          () => row('caffeine_entries', id),
        );
      expect(await row('caffeine_entries', id)).toMatchObject({ caffeine_mg: 47, servings: 2.5 });
      expect((await patch(ada, `caffeine-entries/${uuidv7()}`, { servings: 1 })).status).toBe(404);
    });

    it('are told from those of a brew, of which only the servings change', async () => {
      const at = await place();
      const id = await log(at);
      const path = `caffeine-entries/${id}`;
      await expectEditTouchesRow(
        () => patch(ada, path, { servings: 0 }),
        () => row('caffeine_entries', id),
      );
      const before = await row('caffeine_entries', id);
      for (const body of [
        { caffeineMg: 5 },
        { label: 'Tea' },
        { consumedAt: THAWED },
        { deleted: true },
        { servings: 1, deleted: true },
      ])
        expect((await patch(ada, path, body)).status).toBe(400);
      expect(await row('caffeine_entries', id)).toEqual(before);
      // An edit of the brew leaves them alone.
      await expectTxid(patch(ada, `brews/${id}`, { doseGrams: 20 }));
      expect(await row('caffeine_entries', id)).toMatchObject({ servings: 0, caffeine_mg: 209 });
      await beans(at.bagId);
    });
  });

  it('shows nothing of one bar to another, and lets nothing refer to it', async () => {
    const at = await place();
    const portion = await freeze(at.bagId, 50);
    const id = await log(at, ground(portion));
    const theirs = await place({}, bob);
    const all = async () => [
      await row('brew_logs', id),
      await row('caffeine_entries', id),
      await row('bags', at.bagId),
      await row('freeze_intervals', portion),
    ];
    const before = await all();
    for (const [path, body] of [
      [`brews/${id}`, { deleted: true }],
      [`caffeine-entries/${id}`, { servings: 0 }],
    ] as const) {
      expect((await patch(bob, path, body)).status).toBe(404);
      expect((await server.request(path, { method: 'PATCH', body })).status).toBe(401);
    }
    expect((await post(bob, 'brews', brewOf(at))).status).toBe(404);
    expect((await post(bob, 'brews', brewOf(theirs, { bagId: at.bagId }))).status).toBe(404);
    expect((await post(bob, 'brews', brewOf(theirs, { brewerId: at.brewerId }))).status).toBe(404);
    const borrowed = { previousBrewId: id, grinderId: at.grinderId, ...ground(portion) };
    const own = brewOf(theirs, borrowed);
    await expectTxid(post(bob, 'brews', own), 201);
    expect(await row('brew_logs', own.id, bob)).toMatchObject({
      previous_brew_id: null,
      grinder_id: null,
      snapshot_grinder_name: null,
      freeze_interval_id: null,
    });
    // An id that another bar has names a row of its own.
    await expectTxid(post(bob, 'brews', brewOf(theirs, { id })), 201);
    await expectTxid(patch(bob, `brews/${id}`, { deleted: true }));
    expect(await all()).toEqual(before);
  });

  it('keeps what each member of a bar drank to themselves', async () => {
    const [cara, dan] = [await server.account('UTC'), await server.account('UTC')];
    // Nothing makes a second member yet.
    await sql`UPDATE bar_members SET bar_id=${cara.barId} WHERE user_id=${dan.id}`;
    const member = { ...dan, barId: cara.barId };
    const at = await place({}, cara);
    const brew = brewOf(at);
    await expectTxid(post(cara, 'brews', brew), 201);
    const tea = { source: 'custom', consumedAt: BREWED, label: 'Tea', caffeineMg: 47 };
    const drink = await add('caffeine-entries', tea, cara);
    const own = await add('caffeine-entries', tea, member);

    const { where } = server.shapes.caffeineEntries!;
    const read = async (id: string) =>
      (await sql.unsafe(`SELECT id FROM caffeine_entries WHERE ${where}`, [id])).map(
        (entry) => entry.id,
      );
    expect(await read(dan.id)).toEqual([own]);
    expect((await read(cara.id)).sort()).toEqual([brew.id, drink].sort());
    for (const id of [brew.id, drink]) {
      const refused = await patch(member, `caffeine-entries/${id}`, { servings: 0 });
      expect(refused.status).toBe(404);
      expect(await refused.json()).toEqual({ error: 'That drink is gone' });
    }
    // The brew is the bar's, and its caffeine stays with who logged it.
    const answer = await patch(member, `brews/${brew.id}`, { doseGrams: 20 });
    expect(await answer.json()).toEqual({ txid: expect.any(Number) });
    expect(await row('caffeine_entries', brew.id, cara)).toMatchObject({
      user_id: cara.id,
      caffeine_mg: 209,
    });
    expect(await read(dan.id)).toEqual([own]);
    // Once that account is gone, the brew stays without either.
    await sql`DELETE FROM "user" WHERE id=${cara.id}`;
    expect((await row('brew_logs', brew.id, cara))!.logged_by).toBeNull();
    expect(await row('caffeine_entries', brew.id, cara)).toBeUndefined();
    await expectTxid(patch(member, `brews/${brew.id}`, { deleted: true }));
    expect(await row('bags', at.bagId, cara)).toMatchObject({ remaining_weight_grams: 250 });
  });

  it('is held to its rules by the database itself', async () => {
    const at = await place();
    const id = await log(at);
    const set = (assignment: string, table = 'brew_logs') =>
      sql.unsafe(`UPDATE ${table} SET ${assignment} WHERE id='${id}'`);
    await expect(set('deleted_at=now()')).rejects.toThrow(/brew_logs_deducted/);
    await expect(set('deducted_grams=-1')).rejects.toThrow(/brew_logs_deducted/);
    await expect(set("drink_style_custom='x'")).rejects.toThrow(/brew_logs_drink_style/);
    await expect(set("source='custom'", 'caffeine_entries')).rejects.toThrow(/entries_brew/);
    await expect(set('brew_log_id=NULL', 'caffeine_entries')).rejects.toThrow(/entries_brew/);
    await expect(sql`DELETE FROM bags WHERE id=${at.bagId}`).rejects.toThrow(/foreign key/);
  });
});
