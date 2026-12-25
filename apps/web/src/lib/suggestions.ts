import { plainText } from './searchText';

const LIMIT = 4;

/** Up to four of the known texts that start with what is typed, or have a word that does. */
export function suggestionsFor(typed: string, known: readonly string[]) {
  const wanted = plainText(typed);
  if (!wanted) return [];
  return known
    .filter((value) => {
      const text = plainText(value);
      return text !== wanted && (text.startsWith(wanted) || text.includes(` ${wanted}`));
    })
    .slice(0, LIMIT);
}

/** Every text once, however it is written, sorted. */
export function knownTexts(texts: Iterable<string | null>) {
  const known = new Map<string, string>();
  for (const text of texts)
    if (text && !known.has(plainText(text))) known.set(plainText(text), text);
  return [...known.values()].sort((a, b) => a.localeCompare(b));
}
