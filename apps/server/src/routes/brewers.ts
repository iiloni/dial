import { type Archetype, createBrewerSchema, updateBrewerSchema } from '@dial/shared';
import { zValidator } from '@hono/zod-validator';
import { and, eq, ne } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Transaction } from '../db/client';
import { brewers } from '../db/schema';
import { lockBar } from '../lib/bars';
import { refuseWhileBrewed, removeBrewsOf } from '../lib/brewRefs';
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

const brewerIn = (barId: string, id: string) => and(eq(brewers.barId, barId), eq(brewers.id, id));

/** As for grinders, among the brewers of one archetype. Call it with the bar locked. */
async function clearOtherDefaults(
  tx: Transaction,
  barId: string,
  { id, archetype }: { id: string; archetype: Archetype },
) {
  await tx
    .update(brewers)
    .set({ isDefaultForArchetype: false })
    .where(
      and(
        eq(brewers.barId, barId),
        eq(brewers.archetype, archetype),
        brewers.isDefaultForArchetype,
        ne(brewers.id, id),
      ),
    );
}

export const brewerRoutes = new Hono<BarEnv>()
  .use(requireBar)
  .onError(answerRefusal)
  .post('/', zValidator('json', createBrewerSchema), async (c) => {
    const barId = c.get('barId');
    const values = c.req.valid('json');
    const answer = await runWrite(async (tx) => {
      if (values.isDefaultForArchetype) await lockBar(tx, barId);
      const added = await tx
        .insert(brewers)
        .values({ ...values, barId })
        .onConflictDoNothing()
        .returning({ id: brewers.id });
      if (!added.length) return alreadyMade(tx, brewers, brewerIn(barId, values.id));
      if (values.isDefaultForArchetype) await clearOtherDefaults(tx, barId, values);
      return 'written';
    });
    return c.json(answer, createStatus(answer));
  })
  .patch('/:id', idParam, zValidator('json', updateBrewerSchema), async (c) => {
    const barId = c.get('barId');
    const { id } = c.req.valid('param');
    const { archived, ...changes } = c.req.valid('json');
    const answer = await runWrite(async (tx) => {
      if (changes.isDefaultForArchetype) await lockBar(tx, barId);
      const [updated] = await tx
        .update(brewers)
        .set({ ...changes, archivedAt: archivedAt(archived, brewers.archivedAt) })
        .where(brewerIn(barId, id))
        .returning({ id: brewers.id, archetype: brewers.archetype });
      if (!updated) refuse(404, 'That brewer is gone');
      if (changes.isDefaultForArchetype) await clearOtherDefaults(tx, barId, updated);
      return 'written';
    });
    return c.json(answer);
  })
  /** Its brews go with it, which can only be deleted ones: a brew needs its brewer. */
  .delete('/:id', idParam, async (c) => {
    const barId = c.get('barId');
    const { id } = c.req.valid('param');
    const answer = await runWrite(async (tx) => {
      await lockBar(tx, barId);
      await refuseWhileBrewed(tx, barId, 'brewer', id);
      await removeBrewsOf(tx, barId, 'brewer', id);
      const removed = await tx
        .delete(brewers)
        .where(brewerIn(barId, id))
        .returning({ id: brewers.id });
      return removed.length ? 'written' : 'gone';
    });
    return c.json(answer);
  });
