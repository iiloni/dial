import { Hono } from 'hono';
import type { AppEnv } from '../context';
import { env } from '../env';
import { requireUser } from '../lib/requireUser';

/** The bar the signed-in user belongs to, as a subquery on `$1`, their id. */
const MEMBER_BARS = 'SELECT bar_id FROM bar_members WHERE user_id = $1';
const IN_BAR = `bar_id IN (${MEMBER_BARS})`;

/**
 * What clients may sync: an explicit column list per table, and the filter that keeps a shape
 * to the rows of the user's bar (ADR 0002), or a user's own rows to that user. Server-only columns
 * stay out. Electric needs the key columns, so `bar_id` is synced where it is one; devices
 * drop it. `docs/sync.md` says how to add a collection.
 */
export const SHAPES: Record<string, { table: string; columns: string[]; where: string }> = {
  bars: {
    table: 'bars',
    columns: ['id', 'time_zone', 'created_at', 'updated_at'],
    where: `id IN (${MEMBER_BARS})`,
  },
  // The user's own row, which belongs to no bar. Keyed by `user_id` alone.
  userSettings: {
    table: 'user_settings',
    columns: [
      'user_id',
      'mode',
      'temp_unit',
      'currency',
      'caffeine_daily_limit_mg',
      'caffeine_half_life_hours',
      'bedtime',
      'bedtime_cutoff_mg',
      'caffeine_presets',
      'sound',
      'created_at',
      'updated_at',
    ],
    where: 'user_id = $1',
  },
  grinders: {
    table: 'grinders',
    columns: [
      'bar_id',
      'id',
      'name',
      'brand',
      'model',
      'burr_note',
      'scale_min',
      'scale_max',
      'scale_step',
      'scale_direction',
      'default_slow_fed',
      'is_default',
      'archived_at',
      'created_at',
      'updated_at',
    ],
    where: IN_BAR,
  },
  burrZeroEvents: {
    table: 'burr_zero_events',
    columns: [
      'bar_id',
      'id',
      'grinder_id',
      'event_type',
      'occurred_at',
      'zero_offset_delta',
      'burr_label',
      'note',
      'created_at',
      'updated_at',
    ],
    where: IN_BAR,
  },
  brewers: {
    table: 'brewers',
    columns: [
      'bar_id',
      'id',
      'name',
      'archetype',
      'default_basket_grams',
      'default_water_temp_c',
      'default_target_ratio',
      'extraction_factor_override',
      'is_default_for_archetype',
      'archived_at',
      'created_at',
      'updated_at',
    ],
    where: IN_BAR,
  },
  coffees: {
    table: 'coffees',
    columns: [
      'bar_id',
      'id',
      'name',
      'roaster',
      'origins',
      'varietals',
      'process',
      'process_note',
      'roast_level',
      'caffeine_class',
      'custom_caffeine_fraction',
      'tasting_notes',
      'peak_start_days',
      'peak_end_days',
      'notes',
      'archived_at',
      'created_at',
      'updated_at',
    ],
    where: IN_BAR,
  },
  bags: {
    table: 'bags',
    columns: [
      'bar_id',
      'id',
      'coffee_id',
      'roast_date',
      'purchase_date',
      'opened_date',
      'initial_weight_grams',
      'remaining_weight_grams',
      'price_cents',
      'currency',
      'status',
      'finished_at',
      'notes',
      'created_at',
      'updated_at',
    ],
    where: IN_BAR,
  },
  freezeIntervals: {
    table: 'freeze_intervals',
    columns: [
      'bar_id',
      'id',
      'bag_id',
      'frozen_at',
      'thawed_at',
      'weight_grams',
      'thaw_share',
      'note',
      'created_at',
      'updated_at',
    ],
    where: IN_BAR,
  },
  brewLogs: {
    table: 'brew_logs',
    columns: [
      'bar_id',
      'id',
      'logged_by',
      'brewed_at',
      'bag_id',
      'coffee_id',
      'grinder_id',
      'brewer_id',
      'archetype',
      'previous_brew_id',
      'ground_frozen',
      'freeze_interval_id',
      'deducted_grams',
      'temperature_mode',
      'drink_style',
      'drink_style_custom',
      'dose_grams',
      'grind_setting',
      'slow_fed',
      'water_temp_c',
      'yield_grams',
      'water_weight_grams',
      'ice_weight_grams',
      'dilution_water_grams',
      'pre_infusion_seconds',
      'brew_time_seconds',
      'steep_time_seconds',
      'pressure_note',
      'extraction_params',
      'taste_bucket',
      'rating',
      'notes',
      'guided_step',
      'guided_recommendation',
      'guided_accepted',
      'snapshot_coffee_name',
      'snapshot_roaster',
      'snapshot_grinder_name',
      'snapshot_brewer_name',
      'snapshot_effective_age_days',
      'snapshot_days_since_opened',
      'snapshot_cost_cents',
      'snapshot_estimated_caffeine_mg',
      'deleted_at',
      'created_at',
      'updated_at',
    ],
    where: IN_BAR,
  },
  // What a user drank is theirs, also in a bar with other members.
  caffeineEntries: {
    table: 'caffeine_entries',
    columns: [
      'bar_id',
      'id',
      'user_id',
      'source',
      'brew_log_id',
      'consumed_at',
      'label',
      'caffeine_mg',
      'servings',
      'deleted_at',
      'created_at',
      'updated_at',
    ],
    where: 'user_id = $1',
  },
};

/**
 * What a client may ask of its shape: where to resume it and how to wait for changes.
 * Electric's other parameters choose rows (`where`, `subset__*`), which is the server's call.
 */
const CLIENT_PARAMS = [
  'offset',
  'handle',
  'cursor',
  'live',
  'live_sse',
  'experimental_live_sse',
  'expired_handle',
  'log',
  'cache-buster',
];

const opening = new Map<string, Promise<unknown>>();

/** Much longer than a shape takes to build, and much shorter than Electric's 45 s. */
const TURN_WAIT_MS = 5000;

function settledWithin(promise: Promise<unknown>, ms: number) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    promise
      .catch(() => {})
      .finally(() => {
        clearTimeout(timer);
        resolve();
      });
  });
}

/**
 * Runs `open` once earlier calls with the same key are done. Electric can miss a request that
 * reaches a shape another request is still building: it leaves it waiting for the snapshot to
 * start and answers 500 after 45 s. A call waits only so long for one that hangs, and one whose
 * client is gone by its turn is not made.
 */
export async function openInTurn<T>(key: string, signal: AbortSignal, open: () => Promise<T>) {
  const earlier = opening.get(key);
  const turn = earlier
    ? settledWithin(earlier, TURN_WAIT_MS).then(() => {
        signal.throwIfAborted();
        return open();
      })
    : open();
  opening.set(key, turn);
  try {
    return await turn;
  } finally {
    if (opening.get(key) === turn) opening.delete(key);
  }
}

/** What a pooled connection that Electric already closed fails with. */
const STALE_SOCKET_CODES = new Set(['ECONNRESET', 'EPIPE', 'UND_ERR_SOCKET']);

/** Longer than a closed connection takes to fail, and well within a turn (`TURN_WAIT_MS`). */
const STALE_WITHIN_MS = 1000;

function isStaleSocket(error: unknown) {
  // fetch's own error keeps the socket's in its cause, sometimes one level down.
  for (let cause = error, depth = 0; cause instanceof Error && depth < 4; depth++) {
    if ('code' in cause && STALE_SOCKET_CODES.has(String(cause.code))) return true;
    cause = cause.cause;
  }
  return false;
}

/**
 * Reads a shape from Electric, once more if the connection it went out on had been closed.
 * Electric closes idle connections on its own schedule, and a read sent as it does fails at
 * once. A shape read changes nothing, so it is safe to send again, unless its `client` is gone.
 * One that fails later had reached Electric, and the next in turn may be building the shape by
 * then, so it is not.
 */
export async function fetchShape(url: URL, client: AbortSignal, init?: RequestInit) {
  const sent = performance.now();
  try {
    return await fetch(url, init);
  } catch (error) {
    const atOnce = performance.now() - sent < STALE_WITHIN_MS;
    if (client.aborted || !atOnce || !isStaleSocket(error)) throw error;
    return fetch(url, init);
  }
}

/**
 * Auth proxy in front of Electric. Clients never talk to Electric directly;
 * the server decides which table and rows each user can sync.
 */
export const shapeRoutes = new Hono<AppEnv>()
  .use(async (c, next) => {
    await next();
    // Electric answers as if for a CDN, and a browser would keep its responses too. A reload
    // then restarts the shape from a snapshot cached days ago, which counts as caught up until
    // the log replays, so the app shows old rows as current. They are one user's rows besides.
    // Devices keep their own copy (ADR 0003); the HTTP cache adds nothing.
    c.res.headers.set('cache-control', 'no-store');
    // For a cache in front of the server that is set to ignore `no-store`.
    c.res.headers.set('vary', 'cookie, authorization');
  })
  .use(requireUser)
  .get('/:shape', async (c) => {
    const name = c.req.param('shape');
    const shape = Object.hasOwn(SHAPES, name) ? SHAPES[name] : null;
    if (!shape) return c.json({ error: 'Shape not found' }, 404);
    const user = c.get('user')!;
    const incoming = new URL(c.req.url);
    const upstream = new URL('/v1/shape', env.ELECTRIC_URL);

    for (const [key, value] of incoming.searchParams) {
      if (CLIENT_PARAMS.includes(key)) upstream.searchParams.set(key, value);
    }
    upstream.searchParams.set('table', shape.table);
    upstream.searchParams.set('columns', shape.columns.join(','));
    upstream.searchParams.set('where', shape.where);
    upstream.searchParams.set('params[1]', user.id);
    upstream.searchParams.set('secret', env.ELECTRIC_SECRET);

    // Only a read from the start can build a shape, for the first of the user's devices and
    // tabs to open it. One that has started runs to its end, or the next would reach the shape
    // it left half built.
    const { signal } = c.req.raw;
    let response: Response;
    try {
      response = await (upstream.searchParams.get('offset') === '-1'
        ? openInTurn(`${user.id}/${name}`, signal, () => fetchShape(upstream, signal))
        : fetchShape(upstream, signal, { signal }));
    } catch (error) {
      // Nobody is left to answer: the tab closed, or stopped waiting.
      if (signal.aborted) return new Response(null, { status: 499 });
      throw error;
    }
    // Electric refuses the server, not the user, whose device would take its 401 for the end of
    // the session.
    if (response.status === 401 || response.status === 403) {
      await response.body?.cancel();
      console.error(
        `Electric refused the server with ${response.status}. Is ELECTRIC_SECRET its own?`,
      );
      return c.json({ error: 'The server cannot read from Electric' }, 502);
    }
    const headers = new Headers(response.headers);
    // fetch already decoded the body, so these no longer describe it.
    headers.delete('content-encoding');
    headers.delete('content-length');
    return new Response(response.body, { status: response.status, headers });
  });
