import { createBagSchema, updateBagSchema } from '@dial/shared';
import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { addBag, editBag, removeBag } from '../lib/cellar';
import { type BarEnv, requireBar } from '../lib/requireBar';
import { answerRefusal, createStatus, idParam, runWrite } from '../lib/writes';

export const bagRoutes = new Hono<BarEnv>()
  .use(requireBar)
  .onError(answerRefusal)
  .post('/', zValidator('json', createBagSchema), async (c) => {
    const values = c.req.valid('json');
    const answer = await runWrite((tx) => addBag(tx, c.get('barId'), values));
    return c.json(answer, createStatus(answer));
  })
  .patch('/:id', idParam, zValidator('json', updateBagSchema), async (c) => {
    const { id } = c.req.valid('param');
    const changes = c.req.valid('json');
    return c.json(await runWrite((tx) => editBag(tx, c.get('barId'), id, changes)));
  })
  .delete('/:id', idParam, async (c) => {
    const { id } = c.req.valid('param');
    return c.json(await runWrite((tx) => removeBag(tx, c.get('barId'), id)));
  });
