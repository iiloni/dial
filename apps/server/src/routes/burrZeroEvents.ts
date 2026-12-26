import { createBurrZeroEventSchema, suitsBurrEvent, updateBurrZeroEventSchema } from '@dial/shared';
import { zValidator } from '@hono/zod-validator';
import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { burrZeroEvents, grinders } from '../db/schema';
import { type BarEnv, requireBar } from '../lib/requireBar';
import {
  alreadyMade,
  answerRefusal,
  createStatus,
  idParam,
  notAfter,
  refuse,
  runWrite,
} from '../lib/writes';

const eventIn = (barId: string, id: string) =>
  and(eq(burrZeroEvents.barId, barId), eq(burrZeroEvents.id, id));

/** A grinder's Burr & Zero Log. */
export const burrZeroEventRoutes = new Hono<BarEnv>()
  .use(requireBar)
  .onError(answerRefusal)
  .post('/', zValidator('json', createBurrZeroEventSchema), async (c) => {
    const barId = c.get('barId');
    const values = c.req.valid('json');
    const answer = await runWrite(async (tx) => {
      const [grinder] = await tx
        .select({ id: grinders.id })
        .from(grinders)
        .where(and(eq(grinders.barId, barId), eq(grinders.id, values.grinderId)))
        .for('key share');
      if (!grinder) refuse(404, 'That grinder is gone');
      const occurredAt = notAfter(new Date(), values.occurredAt);
      const added = await tx
        .insert(burrZeroEvents)
        .values({ ...values, occurredAt, barId })
        .onConflictDoNothing()
        .returning({ id: burrZeroEvents.id });
      return added.length ? 'written' : alreadyMade(tx, burrZeroEvents, eventIn(barId, values.id));
    });
    return c.json(answer, createStatus(answer));
  })
  .patch('/:id', idParam, zValidator('json', updateBurrZeroEventSchema), async (c) => {
    const barId = c.get('barId');
    const { id } = c.req.valid('param');
    const { occurredAt, ...changes } = c.req.valid('json');
    const answer = await runWrite(async (tx) => {
      // Its type never changes, so there is no need to lock it.
      const [event] = await tx
        .select({ eventType: burrZeroEvents.eventType })
        .from(burrZeroEvents)
        .where(eventIn(barId, id));
      if (event && !suitsBurrEvent(event.eventType, changes))
        refuse(400, 'That field is for the other type of event');
      const updated = await tx
        .update(burrZeroEvents)
        .set({
          ...changes,
          occurredAt: occurredAt === undefined ? undefined : notAfter(new Date(), occurredAt),
        })
        .where(eventIn(barId, id))
        .returning({ id: burrZeroEvents.id });
      if (!updated.length) refuse(404, 'That entry is gone');
      return 'written';
    });
    return c.json(answer);
  })
  .delete('/:id', idParam, async (c) => {
    const { id } = c.req.valid('param');
    const answer = await runWrite(async (tx) => {
      const removed = await tx
        .delete(burrZeroEvents)
        .where(eventIn(c.get('barId'), id))
        .returning({ id: burrZeroEvents.id });
      return removed.length ? 'written' : 'gone';
    });
    return c.json(answer);
  });
