import { createBrewSchema, updateBrewSchema } from '@dial/shared';
import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { addBrew, editBrew } from '../lib/brews';
import { type BarEnv, requireBar } from '../lib/requireBar';
import { answerRefusal, createStatus, idParam, runWrite } from '../lib/writes';

/**
 * Brews. Each write also changes the bag, the portion and the caffeine entry of the brew. Deleting
 * one is an edit, so that it can be undone.
 */
export const brewRoutes = new Hono<BarEnv>()
  .use(requireBar)
  .onError(answerRefusal)
  .post('/', zValidator('json', createBrewSchema), async (c) => {
    const by = { barId: c.get('barId'), userId: c.get('user')!.id };
    const values = c.req.valid('json');
    const answer = await runWrite((tx) => addBrew(tx, by, values));
    return c.json(answer, createStatus(answer));
  })
  .patch('/:id', idParam, zValidator('json', updateBrewSchema), async (c) => {
    const { id } = c.req.valid('param');
    const changes = c.req.valid('json');
    return c.json(await runWrite((tx) => editBrew(tx, c.get('barId'), id, changes)));
  });
