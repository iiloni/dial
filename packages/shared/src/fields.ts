import { z } from 'zod';
import { roundTo } from './engine/rounding';

// The values that fields share (docs/data-model.md, "Values"), and what every update has in common.

/** A number, rounded to the decimals its field has before its limits are checked. */
export const decimalSchema = (min: number, max: number, digits: number) =>
  z
    .number()
    .overwrite((value) => roundTo(value, digits))
    .min(min)
    .max(max);

/** Grams, as every weight is kept: to 1 decimal. */
export const gramsSchema = (min: number, max: number) => decimalSchema(min, max, 1);

/** An ISO 4217 code. */
export const currencySchema = z.string().regex(/^[A-Z]{3}$/, 'Use a currency code such as USD');

/** A calendar date, `YYYY-MM-DD`, read in the bar's zone. */
export const dateSchema = z.iso
  .date()
  .refine((date) => date >= '2000-01-01' && date < '3000-01-01', 'Use a date from 2000 to 2999');

/**
 * When something happened, as a device says it. The server stores no instant after its own clock:
 * a device's can be ahead.
 */
export const instantSchema = z.iso
  // What is no instant stops here: `toISOString` below would throw on it.
  .datetime({ abort: true })
  .overwrite((instant) => new Date(instant).toISOString())
  .refine((instant) => instant >= '2000-01-01', 'Use a time after 1999');

type Together<T extends z.ZodRawShape> = readonly (readonly (keyof T & string)[])[];

/**
 * An update: only the fields that changed, since the last write wins per field, and no others.
 * Each list of `together` is one field, sent whole or not at all.
 */
export const updateSchemaOf = <T extends z.ZodRawShape>(fields: T, together: Together<T> = []) =>
  z
    .object(fields)
    .partial()
    .strict()
    .refine((changes) => Object.keys(changes).length > 0, 'Nothing to change')
    .refine(
      (changes) =>
        together.every((group) => {
          const sent = group.filter((field) => field in changes).length;
          return sent === 0 || sent === group.length;
        }),
      { error: `Send these together: ${together.map((group) => group.join(', ')).join('; ')}` },
    );
