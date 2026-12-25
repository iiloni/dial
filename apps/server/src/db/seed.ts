import { TIME_ZONE_HEADER } from '@dial/shared';
import { eq } from 'drizzle-orm';
import { auth } from '../auth';
import { sql as connection, db } from './client';
import { addDemoCellar } from './demo';
import { barMembers, bars, coffees, grinders, user, userSettings } from './schema';

/**
 * Idempotent development fixtures, chosen by `DIAL_SEED_PROFILE`. `basic` creates the admin
 * account; `demo` adds a regular user, whose bar is in another time zone so that the two are
 * easy to tell apart, and gear, a cellar and some weeks of brews to a bar that has none.
 */
const profile = process.env.DIAL_SEED_PROFILE ?? 'none';

const ACCOUNTS = {
  admin: {
    body: { name: 'Admin', email: 'admin@example.com', password: 'adminadmin' },
    timeZone: 'Europe/Berlin',
  },
  user: {
    body: { name: 'Demo User', email: 'user@example.com', password: 'userpassword' },
    timeZone: 'America/New_York',
  },
};

async function ensureAccount({ body, timeZone }: (typeof ACCOUNTS)[keyof typeof ACCOUNTS]) {
  const [existing] = await db.select().from(user).where(eq(user.email, body.email));
  if (existing) return;
  await auth.api.signUpEmail({ body, headers: new Headers({ [TIME_ZONE_HEADER]: timeZone }) });
  console.log(`Seeded account ${body.email} / ${body.password}`);
}

/** They have chosen how to use Dial, so development and tests open on the app and not on the question. */
async function ensureMode({ body }: (typeof ACCOUNTS)[keyof typeof ACCOUNTS]) {
  await db.transaction(async (tx) => {
    const [found] = await tx.select({ id: user.id }).from(user).where(eq(user.email, body.email));
    if (!found) return;
    await tx
      .insert(userSettings)
      .values({ userId: found.id, mode: 'streamlined' })
      .onConflictDoNothing();
  });
}

async function ensureCellar({ body }: (typeof ACCOUNTS)[keyof typeof ACCOUNTS]) {
  await db.transaction(async (tx) => {
    const [bar] = await tx
      .select({ id: bars.id, zone: bars.timeZone, userId: user.id })
      .from(user)
      .innerJoin(barMembers, eq(barMembers.userId, user.id))
      .innerJoin(bars, eq(bars.id, barMembers.barId))
      .where(eq(user.email, body.email));
    if (!bar) return;
    const used = await Promise.all(
      [grinders, coffees].map((table) => tx.$count(table, eq(table.barId, bar.id))),
    );
    if (used.some((count) => count > 0)) return;
    const { id: barId, userId, zone } = bar;
    await addDemoCellar(tx, { barId, userId, zone, now: new Date() });
    console.log(`Seeded gear, a cellar and brews for ${body.email}`);
  });
}

if (profile === 'basic' || profile === 'demo') {
  await ensureAccount(ACCOUNTS.admin);
  await ensureMode(ACCOUNTS.admin);
  if (profile === 'demo') {
    await ensureAccount(ACCOUNTS.user);
    await ensureMode(ACCOUNTS.user);
    await ensureCellar(ACCOUNTS.admin);
    await ensureCellar(ACCOUNTS.user);
  }
} else if (profile !== 'none') {
  throw new Error(`Unknown DIAL_SEED_PROFILE "${profile}". Use none, basic or demo.`);
}

await connection.end();
