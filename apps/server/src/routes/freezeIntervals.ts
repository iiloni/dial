import { createFreezeIntervalSchema, updateFreezeIntervalSchema } from '@dial/shared';
import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { editPortion, freeze, removePortion, thawPart } from '../lib/cellar';
import { type BarEnv, requireBar } from '../lib/requireBar';
import { answerRefusal, createStatus, idParam, runWrite } from '../lib/writes';

/** Frozen portions. Each write also changes the bag: what leaves one place is added to the other. */
export const freezeIntervalRoutes = new Hono<BarEnv>()
  .use(requireBar)
  .onError(answerRefusal)
  .post('/', zValidator('json', createFreezeIntervalSchema), async (c) => {
    const barId = c.get('barId');
    const values = c.req.valid('json');
    const answer = await runWrite((tx) =>
      'splitFrom' in values ? thawPart(tx, barId, values) : freeze(tx, barId, values),
    );
    return c.json(answer, createStatus(answer));
  })
  .patch('/:id', idParam, zValidator('json', updateFreezeIntervalSchema), async (c) => {
    const { id } = c.req.valid('param');
    const changes = c.req.valid('json');
    return c.json(await runWrite((tx) => editPortion(tx, c.get('barId'), id, changes)));
  })
  .delete('/:id', idParam, async (c) => {
    const { id } = c.req.valid('param');
    return c.json(await runWrite((tx) => removePortion(tx, c.get('barId'), id)));
  });
