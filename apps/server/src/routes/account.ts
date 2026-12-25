import { type AccountSession, deleteAccountSchema } from '@dial/shared';
import { zValidator } from '@hono/zod-validator';
import { verifyPassword } from 'better-auth/crypto';
import { and, desc, eq, gt, ne, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../context';
import { db } from '../db/client';
import { account, session } from '../db/schema';
import { deleteUser } from '../lib/deleteUser';
import { forgetAttempts, mayTryPassword } from '../lib/passwordAttempts';
import { isOnlyAdmin, lockAdminMutation } from '../lib/requireAdmin';
import { requireUser } from '../lib/requireUser';

const passwordOf = (userId: string) =>
  and(eq(account.userId, userId), eq(account.providerId, 'credential'));

/**
 * The signed-in user's own account. Better Auth's routes change the name and the password. Its
 * list of sessions answers only in the first day of one and hands out their tokens, and its
 * deletion can be asked for without the password, so those are here.
 */
export const accountRoutes = new Hono<AppEnv>()
  .use(requireUser)
  .use(async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
  })
  .get('/sessions', async (c) => {
    const rows = await db
      .select({
        id: session.id,
        createdAt: session.createdAt,
        userAgent: session.userAgent,
      })
      .from(session)
      .where(and(eq(session.userId, c.get('user')!.id), gt(session.expiresAt, sql`now()`)))
      .orderBy(desc(session.createdAt), session.id);
    const current = c.get('session')!.id;
    return c.json({
      sessions: rows.map(
        (row): AccountSession => ({
          id: row.id,
          createdAt: row.createdAt.toISOString(),
          userAgent: row.userAgent || null,
          current: row.id === current,
        }),
      ),
    });
  })
  /** Every session but the one asking. */
  .delete('/sessions', async (c) => {
    await db
      .delete(session)
      .where(and(eq(session.userId, c.get('user')!.id), ne(session.id, c.get('session')!.id)));
    return c.json({ ok: true });
  })
  /** One that is gone already, or somebody else's, answers the same: there is none left. */
  .delete(
    '/sessions/:id',
    zValidator('param', z.object({ id: z.string().min(1).max(128) })),
    async (c) => {
      const { id } = c.req.valid('param');
      if (id === c.get('session')!.id)
        return c.json({ error: 'Sign out to end the session you are using' }, 409);
      await db
        .delete(session)
        .where(and(eq(session.id, id), eq(session.userId, c.get('user')!.id)));
      return c.json({ ok: true });
    },
  )
  /** Deletes the account with everything in it. The server always keeps an admin. */
  .delete('/', zValidator('json', deleteAccountSchema), async (c) => {
    const userId = c.get('user')!.id;
    if (!mayTryPassword(userId))
      return c.json({ error: 'Too many tries. Wait a minute and try again.' }, 429);
    const [credential] = await db
      .select({ hash: account.password })
      .from(account)
      .where(passwordOf(userId));
    const hash = credential?.hash;
    if (!hash || !(await verifyPassword({ hash, password: c.req.valid('json').password })))
      return c.json({ error: 'That is not your password.' }, 403);
    forgetAttempts(userId);
    const result = await db.transaction(async (tx) => {
      await lockAdminMutation(tx, userId);
      // An admin can have reset the password since it was checked.
      const [now] = await tx
        .select({ hash: account.password })
        .from(account)
        .where(passwordOf(userId));
      if (now && now.hash !== hash) return 'changed';
      if (await isOnlyAdmin(tx, userId)) return 'only-admin';
      await deleteUser(tx, userId);
      return 'deleted';
    });
    if (result === 'changed') return c.json({ error: 'Your password has been reset.' }, 403);
    if (result === 'only-admin')
      return c.json(
        { error: 'You are the only admin. Make somebody else an admin first, in Users.' },
        409,
      );
    return c.json({ ok: true });
  });
