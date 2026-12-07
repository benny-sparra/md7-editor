import { matchesEveryWord, searchWords } from '@/lib/text-search'
import { LIBRARY_BANKS, LIBRARY_VOICES } from './catalog'
import type { LibraryFitCode, LibraryVoiceEntry } from './types'

export interface LibrarySearchFilters {
  /** Only voices in this group's banks. */
  readonly group?: string
  /** Only voices in this bank. */
  readonly bank?: string
  /**
   * Only voices whose ignored settings are all in this list: `[]` keeps the voices the MD-7 plays
   * as written, `['velocity']` also those that only lose velocity.
   */
  readonly fitWithin?: readonly LibraryFitCode[]
}

const groupOf = new Map(LIBRARY_BANKS.map((bank) => [bank.id, bank.group]))

/**
 * Finds catalog voices whose name contains every whitespace-separated word of `query`
 * (case-insensitive) and that pass every filter given, in catalog order. An empty query returns
 * every voice the filters keep. Needs no bank file.
 */
export function searchLibrary(
  query: string,
  filters: LibrarySearchFilters = {},
): LibraryVoiceEntry[] {
  const words = searchWords(query)
  const allowed = filters.fitWithin && new Set(filters.fitWithin)
  return LIBRARY_VOICES.filter(
    (voice) =>
      (filters.bank === undefined || voice.bank === filters.bank) &&
      (filters.group === undefined || groupOf.get(voice.bank) === filters.group) &&
      (!allowed || voice.fit.every((code) => allowed.has(code))) &&
      matchesEveryWord(words, [voice.name]),
  )
}
