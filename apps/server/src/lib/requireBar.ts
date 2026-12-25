import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../context';
import { db } from '../db/client';
import { barOf } from './bars';

export type BarEnv = { Variables: AppEnv['Variables'] & { barId: string } };

/** Lets a signed-in user's request through with the bar it may read and write. */
export const requireBar = createMiddleware<BarEnv>(async (c, next) => {
  const user = c.get('user');
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  const barId = await barOf(db, user.id);
  if (!barId) return c.json({ error: 'Account data not found' }, 404);
  c.set('barId', barId);
  await next();
});
