/** Text as a search compares it: no accents, no capitals, and single spaces. */
export const plainText = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/\s+/g, ' ');

/** Whether every word of a query is somewhere in what is searched, in any order. */
export function matchesSearch(query: string, texts: readonly (string | null)[]) {
  const words = plainText(query).split(' ').filter(Boolean);
  if (words.length === 0) return true;
  const searched = plainText(texts.filter(Boolean).join(' '));
  return words.every((word) => searched.includes(word));
}
