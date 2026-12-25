import { parseTimestamptz } from '@dial/shared';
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

const scale = { scaleMin: 0, scaleMax: 40, scaleStep: 1 };

// Run inside the worktree stack. Each suite migrates and drops its own empty database.
describe.skipIf(!testPostgres)('gear against Postgres', { timeout: 30_000 }, () => {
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

  async function grinder(as: TestAccount, values: object = {}) {
    const id = uuidv7();
    await expectTxid(post(as, 'grinders', { id, name: 'Niche', ...scale, ...values }), 201);
    return id;
  }
  async function brewer(as: TestAccount, values: object = {}) {
    const id = uuidv7();
    await expectTxid(
      post(as, 'brewers', { id, name: 'V60', archetype: 'pour_over', ...values }),
      201,
    );
    return id;
  }
  async function event(as: TestAccount, grinderId: string, values: object = {}) {
    const id = uuidv7();
    const body = {
      id,
      grinderId,
      eventType: 'adjust_zero',
      occurredAt: '2026-11-01T08:00:00.000Z',
      ...values,
    };
    await expectTxid(post(as, 'burr-zero-events', body), 201);
    return id;
  }
  const defaults = async (as: TestAccount, table = 'grinders', column = 'is_default') =>
    (
      await sql`SELECT id FROM ${sql(table)} WHERE bar_id=${as.barId} AND ${sql(column)} ORDER BY id`
    ).map(({ id }) => id);

  beforeAll(async () => {
    server = await startTestServer('gear');
    sql = server.sql;
    ada = await server.account('Europe/Berlin');
    bob = await server.account('America/New_York');
  }, 60_000);
  afterAll(async () => server?.stop());

  it('adds a grinder once, however often it is sent', async () => {
    const body = { id: uuidv7(), name: 'Encore', ...scale, isDefault: true };
    const txid = await expectTxid(post(ada, 'grinders', body), 201);
    const stored = await row(ada, 'grinders', body.id);
    expect(stored).toMatchObject({
      name: 'Encore',
      scale_step: 1,
      scale_direction: 'lower_is_finer',
      is_default: true,
      archived_at: null,
      xmin: String(txid),
    });
    const later = await grinder(ada, { isDefault: true });
    // The default has moved on, and a late repeat does not take it back.
    const current = await row(ada, 'grinders', body.id);
    expect(await expectTxid(post(ada, 'grinders', { ...body, name: 'Other' }))).toBeNull();
    expect(await row(ada, 'grinders', body.id)).toEqual(current);
    expect(await defaults(ada)).toEqual([later]);
  });

  it('touches the row again when the same edit is sent again', async () => {
    const grinderId = await grinder(ada);
    const eventId = await event(ada, grinderId);
    const brewerId = await brewer(ada);
    const edits: [string, string, string, object[]][] = [
      [
        'grinders',
        'grinders',
        grinderId,
        [
          { name: 'Encore' },
          { ...scale, scaleMax: 50, scaleDirection: 'higher_is_finer' },
          { isDefault: true },
          { archived: true },
          { archived: false },
        ],
      ],
      [
        'burr-zero-events',
        'burr_zero_events',
        eventId,
        [{ zeroOffsetDelta: 1.5 }, { note: null }, { occurredAt: '2026-10-01T08:00:00Z' }],
      ],
      [
        'brewers',
        'brewers',
        brewerId,
        [
          { defaultWaterTempC: 94 },
          { isDefaultForArchetype: true },
          { archived: true },
          { archived: false },
        ],
      ],
    ];
    for (const [path, table, id, bodies] of edits)
      for (const body of bodies)
        await expectEditTouchesRow(
          () => patch(ada, `${path}/${id}`, body),
          () => row(ada, table, id),
        );
  });

  it('marks one grinder as the default, and takes the mark from the others', async () => {
    const one = await grinder(ada, { isDefault: true });
    const two = await grinder(ada);
    await grinder(bob, { isDefault: true });
    const bobs = await defaults(bob);
    const txid = await expectTxid(patch(ada, `grinders/${two}`, { isDefault: true }));
    expect(await defaults(ada)).toEqual([two]);
    expect((await row(ada, 'grinders', one))!.xmin).toBe(String(txid));
    // Archiving keeps the mark, which another grinder can still take.
    await expectTxid(patch(ada, `grinders/${two}`, { archived: true }));
    expect(await defaults(ada)).toEqual([two]);
    await expectTxid(patch(ada, `grinders/${one}`, { isDefault: true }));
    expect(await defaults(ada)).toEqual([one]);
    await expectTxid(patch(ada, `grinders/${one}`, { isDefault: false }));
    expect(await defaults(ada)).toEqual([]);
    expect(await defaults(bob)).toEqual(bobs);
  });

  it('leaves one default when several are set at the same moment', async () => {
    const ids = await Promise.all([1, 2, 3, 4].map(() => grinder(ada)));
    for (let round = 0; round < 5; round++) {
      const added = { id: uuidv7(), name: 'New', ...scale, isDefault: true };
      const answers = await Promise.all([
        ...ids.map((id) => patch(ada, `grinders/${id}`, { isDefault: true })),
        post(ada, 'grinders', added),
      ]);
      expect(answers.map(({ status }) => status)).toEqual([200, 200, 200, 200, 201]);
      expect(await defaults(ada)).toHaveLength(1);
    }
  });

  it('has a default brewer for each archetype', async () => {
    const v60 = await brewer(ada, { isDefaultForArchetype: true });
    const press = await brewer(ada, { archetype: 'immersion', isDefaultForArchetype: true });
    const marked = () => defaults(ada, 'brewers', 'is_default_for_archetype');
    expect(await marked()).toEqual([v60, press].sort());
    const chemex = await brewer(ada);
    await expectTxid(patch(ada, `brewers/${chemex}`, { isDefaultForArchetype: true }));
    expect(await marked()).toEqual([press, chemex].sort());
    expect((await patch(ada, `brewers/${chemex}`, { archetype: 'espresso' })).status).toBe(400);
  });

  it('keeps when something was archived', async () => {
    const id = await grinder(ada);
    await expectTxid(patch(ada, `grinders/${id}`, { archived: true }));
    const { archived_at } = (await row(ada, 'grinders', id))!;
    expect(archived_at).not.toBeNull();
    await expectTxid(patch(ada, `grinders/${id}`, { archived: true, name: 'Old' }));
    expect(await row(ada, 'grinders', id)).toMatchObject({ archived_at, name: 'Old' });
    await expectTxid(patch(ada, `grinders/${id}`, { archived: false }));
    expect((await row(ada, 'grinders', id))!.archived_at).toBeNull();
  });

  it('deletes a grinder with its log, and answers a repeat with nothing', async () => {
    const id = await grinder(ada);
    const kept = await event(ada, await grinder(ada));
    const gone = await event(ada, id);
    expect(await expectTxid(remove(ada, `grinders/${id}`))).not.toBeNull();
    expect(await row(ada, 'grinders', id)).toBeUndefined();
    expect(await row(ada, 'burr_zero_events', gone)).toBeUndefined();
    expect(await row(ada, 'burr_zero_events', kept)).toBeDefined();
    expect(await expectTxid(remove(ada, `grinders/${id}`))).toBeNull();
    expect((await patch(ada, `grinders/${id}`, { name: 'A' })).status).toBe(404);
    const late = {
      id: uuidv7(),
      grinderId: id,
      eventType: 'swap_burrs',
      occurredAt: '2026-11-01T08:00:00Z',
    };
    const refused = await post(ada, 'burr-zero-events', late);
    expect(refused.status).toBe(404);
    expect(await refused.json()).toEqual({ error: 'That grinder is gone' });
  });

  it('keeps an event to the fields of its type, and to the past', async () => {
    const grinderId = await grinder(ada);
    const swap = await event(ada, grinderId, { eventType: 'swap_burrs', burrLabel: 'SSP' });
    const zero = await event(ada, grinderId, { zeroOffsetDelta: -0.4 });
    const before = await row(ada, 'burr_zero_events', swap);
    expect((await patch(ada, `burr-zero-events/${swap}`, { zeroOffsetDelta: 1 })).status).toBe(400);
    expect((await patch(ada, `burr-zero-events/${zero}`, { burrLabel: 'SSP' })).status).toBe(400);
    expect(await row(ada, 'burr_zero_events', swap)).toEqual(before);

    await expectTxid(
      patch(ada, `burr-zero-events/${zero}`, { occurredAt: '2999-01-01T00:00:00Z' }),
    );
    const moved = parseTimestamptz((await row(ada, 'burr_zero_events', zero))!.occurred_at);
    expect(Math.abs(Date.parse(moved) - Date.now())).toBeLessThan(10_000);

    expect(await expectTxid(remove(ada, `burr-zero-events/${zero}`))).not.toBeNull();
    expect(await expectTxid(remove(ada, `burr-zero-events/${zero}`))).toBeNull();
    expect((await patch(ada, `burr-zero-events/${zero}`, { note: 'A' })).status).toBe(404);
  });

  it('shows nothing of one bar to another, and lets nothing refer to it', async () => {
    const grinderId = await grinder(ada);
    const eventId = await event(ada, grinderId);
    const brewerId = await brewer(ada);
    const all = async () => [
      await row(ada, 'grinders', grinderId),
      await row(ada, 'burr_zero_events', eventId),
      await row(ada, 'brewers', brewerId),
    ];
    const before = await all();
    for (const [path, body] of [
      [`grinders/${grinderId}`, { name: 'Mine' }],
      [`burr-zero-events/${eventId}`, { note: 'Mine' }],
      // Bob must not learn the type of an event either.
      [`burr-zero-events/${eventId}`, { burrLabel: 'Mine' }],
      [`brewers/${brewerId}`, { name: 'Mine' }],
    ] as const) {
      expect((await patch(bob, path, body)).status, path).toBe(404);
      expect(await expectTxid(remove(bob, path)), path).toBeNull();
      expect((await server.request(path, { method: 'PATCH', body })).status).toBe(401);
      expect((await patch(bob, path, { ...body, barId: ada.barId })).status).toBe(400);
    }
    const values = { eventType: 'swap_burrs', occurredAt: '2026-11-01T08:00:00Z' };
    const borrowed = { id: uuidv7(), grinderId, ...values };
    expect((await post(bob, 'burr-zero-events', borrowed)).status).toBe(404);
    // An id that another bar has is as good as any.
    await expectTxid(post(bob, 'grinders', { id: grinderId, name: 'Bob’s', ...scale }), 201);
    await expectTxid(remove(bob, `grinders/${grinderId}`));
    expect(await all()).toEqual(before);
  });
});
