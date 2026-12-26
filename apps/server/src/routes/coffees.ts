import { createCoffeeSchema, updateCoffeeSchema } from '@dial/shared';
import { zValidator } from '@hono/zod-validator';
import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { bags, coffees } from '../db/schema';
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

const coffeeIn = (barId: string, id: string) => and(eq(coffees.barId, barId), eq(coffees.id, id));

export const coffeeRoutes = new Hono<BarEnv>()
  .use(requireBar)
  .onError(answerRefusal)
  .post('/', zValidator('json', createCoffeeSchema), async (c) => {
    const barId = c.get('barId');
    const values = c.req.valid('json');
    const answer = await runWrite(async (tx) => {
      const added = await tx
        .insert(coffees)
        .values({ ...values, barId })
        .onConflictDoNothing()
        .returning({ id: coffees.id });
      return added.length ? 'written' : alreadyMade(tx, coffees, coffeeIn(barId, values.id));
    });
    return c.json(answer, createStatus(answer));
  })
  .patch('/:id', idParam, zValidator('json', updateCoffeeSchema), async (c) => {
    const { id } = c.req.valid('param');
    const { archived, ...changes } = c.req.valid('json');
    const answer = await runWrite(async (tx) => {
      const updated = await tx
        .update(coffees)
        .set({ ...changes, archivedAt: archivedAt(archived, coffees.archivedAt) })
        .where(coffeeIn(c.get('barId'), id))
        .returning({ id: coffees.id });
      if (!updated.length) refuse(404, 'That coffee is gone');
      return 'written';
    });
    return c.json(answer);
  })
  .delete('/:id', idParam, async (c) => {
    const barId = c.get('barId');
    const { id } = c.req.valid('param');
    const answer = await runWrite(async (tx) => {
      // The lock keeps a new bag of it out until it is gone.
      const [coffee] = await tx
        .select({ id: coffees.id })
        .from(coffees)
        .where(coffeeIn(barId, id))
        .for('update');
      if (!coffee) return 'gone';
      const [bag] = await tx
        .select({ id: bags.id })
        .from(bags)
        .where(and(eq(bags.barId, barId), eq(bags.coffeeId, id)))
        .limit(1);
      if (bag) refuse(409, 'That coffee still has bags');
      await tx.delete(coffees).where(coffeeIn(barId, id));
      return 'written';
    });
    return c.json(answer);
  });
