/**
 * Shared types for the sound library: other people's DX7 voices, bundled as 32-voice bulk `.syx`
 * files (docs/plan/sound-library.md §4).
 *
 * Owned by LIB0. LIB1 (generator, catalog, `md7Fit`, search, loading) and LIB2 (favourites store)
 * build against these; propose changes rather than editing them.
 */

/** Voices in one library bank: a DX7 32-voice bulk dump. */
export const LIBRARY_BANK_VOICES = 32

/** A licence, as its SPDX identifier. Components turn it into a credit. */
export type LibraryLicence = 'MIT' | 'CC0-1.0'

/** Where a set of banks came from, for credits. */
export interface LibraryGroup {
  /** Stable, lower-case, no `:` or `/`. Also the folder under `public/patch-library/`. */
  readonly id: string
  /** The collection's own name, shown as is. */
  readonly name: string
  /** The collection's home page, an `https:` URL. */
  readonly sourceUrl: string
  readonly licence: LibraryLicence
}

/** One bundled bank file. */
export interface LibraryBank {
  /**
   * Stable once shipped, since favourites are kept by it: lower-case, no `:` or `/`, and unique
   * across every group.
   */
  readonly id: string
  /** The `LibraryGroup.id` it belongs to. */
  readonly group: string
  /** The bank's name, shown as is. */
  readonly name: string
  /**
   * The bank's file, relative to `public/patch-library/` and inside its group's folder, such as
   * `amy/amy-01.syx`. Each file is a 4,104-byte DX7 32-voice bulk dump.
   */
  readonly file: string
}

/**
 * The DX7 settings the MD-7's engine ignores (docs/reference/08-factory-patches.md §2.2). A voice
 * that uses one sounds different on the MD-7 than in Dexed or on a DX7.
 */
export const LIBRARY_FIT_CODES = [
  'level-scaling',
  'rate-scaling',
  'velocity',
  'lfo-delay',
  'transpose',
  'key-sync',
] as const

export type LibraryFitCode = (typeof LIBRARY_FIT_CODES)[number]

/** A voice's id, `bankId:slot`, with `slot` 0–31. */
export type LibraryVoiceId = `${string}:${number}`

/** One voice in the catalog, known without loading its bank. */
export interface LibraryVoiceEntry {
  readonly id: LibraryVoiceId
  /** The voice's 10-character DX7 name, trimmed. */
  readonly name: string
  /** The `LibraryBank.id` it is in. */
  readonly bank: string
  /** Its place in the bank, 0–31. */
  readonly slot: number
  /**
   * The ignored settings it uses, in `LIBRARY_FIT_CODES` order. Empty when the MD-7 plays it as
   * written.
   */
  readonly fit: readonly LibraryFitCode[]
}

/** The id of the voice in `slot` of `bank`. */
export function libraryVoiceId(bank: string, slot: number): LibraryVoiceId {
  return `${bank}:${slot}`
}

/**
 * Splits a voice id into its bank and slot, or returns undefined when it isn't one: an empty bank,
 * or a slot that isn't a whole number 0–31 written plainly. Does not check the bank exists.
 */
export function parseLibraryVoiceId(id: string): { bank: string; slot: number } | undefined {
  const match = /^([^:/]+):(0|[1-9]\d?)$/.exec(id)
  if (!match) return undefined
  const slot = Number(match[2])
  return slot < LIBRARY_BANK_VOICES ? { bank: match[1], slot } : undefined
}
