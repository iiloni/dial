import { z } from 'zod';

/** One place an account is signed in. Its token, which signs in, never leaves the server. */
export const accountSessionSchema = z.object({
  id: z.string().min(1),
  createdAt: z.iso.datetime(),
  /** What its browser or app called itself. */
  userAgent: z.string().nullable(),
  /** Whether it is the one asking. */
  current: z.boolean(),
});
export type AccountSession = z.infer<typeof accountSessionSchema>;

export const accountSessionsResponseSchema = z.object({ sessions: z.array(accountSessionSchema) });

/** Better Auth's limits for a password, which the server enforces. */
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

/** A session alone is not enough to delete an account: its password is asked for again. */
export const deleteAccountSchema = z
  .object({ password: z.string().min(1).max(PASSWORD_MAX) })
  .strict();
export type DeleteAccount = z.infer<typeof deleteAccountSchema>;
