import { idSchema } from '@dial/shared';
import { z } from 'zod';

const id = idSchema.optional().catch(undefined);

/** `/brew`'s search: what to brew, or the brew to make again or to edit (docs/spec.md). */
export const brewSearchSchema = z.object({ bag: id, brewer: id, from: id, edit: id });
export type BrewSearch = z.infer<typeof brewSearchSchema>;
