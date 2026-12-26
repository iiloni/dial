import { createGrinderSchema, updateGrinderSchema } from '@dial/shared';
import { zValidator } from '@hono/zod-validator';
import { and, eq, ne } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Transaction } from '../db/client';
import { grinders } from '../db/schema';
import { lockBar } from '../lib/bars';
import { forgetInBrews, refuseWhileBrewed } from '../lib/brewRefs';
import { type BarEnv, requireBar } from '../lib/requireBar';
import {
  alreadyMade,
  answerRefusal,
  archivedAt,
  createStatus,
  idParam,
  refuse,
  runWrite,
} from '../lib/writes';

const grinderIn = (barId: string, id: string) =>
  and(eq(grinders.barId, barId), eq(grinders.id, id));

/** A bar marks one default at most. Call it with the bar locked, or two could each be the last. */
async function clearOtherDefaults(tx: Transaction, barId: string, id: string) {
  await tx
    .update(grinders)
    .set({ isDefault: false })
    .where(and(eq(grinders.barId, barId), grinders.isDefault, ne(grinders.id, id)));
}

export const grinderRoutes = new Hono<BarEnv>()
  .use(requireBar)
  .onError(answerRefusal)
  .post('/', zValidator('json', createGrinderSchema), async (c) => {
    const barId = c.get('barId');
    const values = c.req.valid('json');
    const answer = await runWrite(async (tx) => {
      if (values.isDefault) await lockBar(tx, barId);
      const added = await tx
        .insert(grinders)
        .values({ ...values, barId })
        .onConflictDoNothing()
        .returning({ id: grinders.id });
      if (!added.length) return alreadyMade(tx, grinders, grinderIn(barId, values.id));
      if (values.isDefault) await clearOtherDefaults(tx, barId, values.id);
      return 'written';
    });
    return c.json(answer, createStatus(answer));
  })
  .patch('/:id', idParam, zValidator('json', updateGrinderSchema), async (c) => {
    const barId = c.get('barId');
    const { id } = c.req.valid('param');
    const { archived, ...changes } = c.req.valid('json');
    const answer = await runWrite(async (tx) => {
      if (changes.isDefault) await lockBar(tx, barId);
      const updated = await tx
        .update(grinders)
        .set({ ...changes, archivedAt: archivedAt(archived, grinders.archivedAt) })
        .where(grinderIn(barId, id))
        .returning({ id: grinders.id });
      if (!updated.length) refuse(404, 'That grinder is gone');
      if (changes.isDefault) await clearOtherDefaults(tx, barId, id);
      return 'written';
    });
    return c.json(answer);
  })
  /** Its Burr & Zero Log goes with it. Deleted brews can be kept without it. */
  .delete('/:id', idParam, async (c) => {
    const barId = c.get('barId');
    const { id } = c.req.valid('param');
    const answer = await runWrite(async (tx) => {
      await lockBar(tx, barId);
      await refuseWhileBrewed(tx, barId, 'grinder', id);
      await forgetInBrews(tx, barId, 'grinder', id);
      const removed = await tx
        .delete(grinders)
        .where(grinderIn(barId, id))
        .returning({ id: grinders.id });
      return removed.length ? 'written' : 'gone';
    });
    return c.json(answer);
  });
