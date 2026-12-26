import { createCaffeineEntrySchema, suitsEntry, updateCaffeineEntrySchema } from '@dial/shared';
import { zValidator } from '@hono/zod-validator';
import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { caffeineEntries } from '../db/schema';
import { lockBar } from '../lib/bars';
import { type BarEnv, requireBar } from '../lib/requireBar';
import {
  alreadyMade,
  answerRefusal,
  archivedAt,
  createStatus,
  idParam,
  notAfter,
  refuse,
  runWrite,
} from '../lib/writes';

const ownEntry = (barId: string, userId: string, id: string) =>
  and(
    eq(caffeineEntries.barId, barId),
    eq(caffeineEntries.id, id),
    eq(caffeineEntries.userId, userId),
  );

/**
 * What the user drank. Another member's entry answers as one that does not exist: who drank what is
 * theirs alone. The entry of a brew is made and kept by the brew (lib/brews.ts).
 */
export const caffeineEntryRoutes = new Hono<BarEnv>()
  .use(requireBar)
  .onError(answerRefusal)
  .post('/', zValidator('json', createCaffeineEntrySchema), async (c) => {
    const barId = c.get('barId');
    const userId = c.get('user')!.id;
    const values = c.req.valid('json');
    const answer = await runWrite(async (tx) => {
      // Before the user, whom the row refers to: an account that is deleted holds both this way.
      await lockBar(tx, barId);
      const added = await tx
        .insert(caffeineEntries)
        .values({
          ...values,
          barId,
          userId,
          consumedAt: notAfter(new Date(), values.consumedAt),
        })
        .onConflictDoNothing()
        .returning({ id: caffeineEntries.id });
      return added.length
        ? 'written'
        : alreadyMade(tx, caffeineEntries, ownEntry(barId, userId, values.id));
    });
    return c.json(answer, createStatus(answer));
  })
  .patch('/:id', idParam, zValidator('json', updateCaffeineEntrySchema), async (c) => {
    const { id } = c.req.valid('param');
    const changes = c.req.valid('json');
    const { deleted, consumedAt, ...rest } = changes;
    const own = ownEntry(c.get('barId'), c.get('user')!.id, id);
    const answer = await runWrite(async (tx) => {
      const [entry] = await tx
        .select({ source: caffeineEntries.source })
        .from(caffeineEntries)
        .where(own)
        .for('no key update');
      if (!entry) refuse(404, 'That drink is gone');
      if (!suitsEntry(entry, changes)) refuse(400, 'That follows the brew');
      await tx
        .update(caffeineEntries)
        .set({
          ...rest,
          consumedAt: consumedAt === undefined ? undefined : notAfter(new Date(), consumedAt),
          deletedAt: archivedAt(deleted, caffeineEntries.deletedAt),
        })
        .where(own);
      return 'written';
    });
    return c.json(answer);
  });
