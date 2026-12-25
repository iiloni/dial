import { type TxidResponse, updateBarSchema } from '@dial/shared';
import { zValidator } from '@hono/zod-validator';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { db } from '../db/client';
import { bars } from '../db/schema';
import { type BarEnv, requireBar } from '../lib/requireBar';
import { currentTxid } from '../lib/txid';

export const barRoutes = new Hono<BarEnv>()
  .use(requireBar)
  /** A new zone rewrites no stored date: what is computed from them moves by itself. */
  .patch('/', zValidator('json', updateBarSchema), async (c) => {
    const barId = c.get('barId');
    const changes = c.req.valid('json');
    const txid = await db.transaction(async (tx) => {
      const updated = await tx
        .update(bars)
        .set(changes)
        .where(eq(bars.id, barId))
        .returning({ id: bars.id });
      return updated.length ? currentTxid(tx) : null;
    });
    if (txid === null) return c.json({ error: 'Account data not found' }, 404);
    return c.json({ txid } satisfies TxidResponse);
  });
