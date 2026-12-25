import { z } from 'zod';

/** What an API route answers with when it refuses a request. The text is for the user. */
export const errorResponseSchema = z.object({ error: z.string() });
export type ErrorResponse = z.infer<typeof errorResponseSchema>;
