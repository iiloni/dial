import { z } from 'zod';

/**
 * Postgres cannot store a NUL in text, nor half of a surrogate pair in JSON, which cutting a text
 * inside an emoji leaves. A write it refuses would fail the same way on every retry, so both are
 * dropped here.
 */
export const storableText = (value: string) =>
  value.replaceAll('\u0000', '').replace(/\p{Surrogate}/gu, '');

/** A short text a person typed, trimmed. */
export const shortTextSchema = (max: number) =>
  z.string().overwrite(storableText).trim().min(1).max(max);

/** As `shortTextSchema`, for a text that may be left out: null when it is empty. */
export const optionalTextSchema = (max: number) =>
  z
    .string()
    .overwrite(storableText)
    .trim()
    .max(max)
    .nullable()
    .transform((value) => value || null);

/** A list of short texts, without empty ones and repeats that differ only in case. */
export const textListSchema = (maxItems: number, maxLength: number) =>
  z
    .array(z.string().overwrite(storableText).trim().max(maxLength))
    .overwrite((items) => {
      const seen = new Set(['']);
      return items.filter((item) => {
        const key = item.toLowerCase();
        return !seen.has(key) && seen.add(key);
      });
    })
    .max(maxItems);
