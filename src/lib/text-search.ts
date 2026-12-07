/**
 * The search rule every search box shares: each word of the query must appear, ignoring case,
 * somewhere in the item's texts, so `kick 808` finds a sample named Kick tagged 808.
 */

/** The words of a search query, lower-cased. A blank query has none. */
export const searchWords = (query: string): string[] =>
  query.toLocaleLowerCase('en').split(/\s+/).filter(Boolean)

/**
 * Whether every one of `words` (from `searchWords`) appears inside one of `texts`, or passes
 * `also`. No words match everything.
 */
export function matchesEveryWord(
  words: readonly string[],
  texts: readonly (string | null | undefined)[],
  also?: (word: string) => boolean,
): boolean {
  if (words.length === 0) return true
  const haystack = texts.flatMap((text) => (text ? [text.toLocaleLowerCase('en')] : []))
  return words.every((word) => also?.(word) || haystack.some((text) => text.includes(word)))
}
