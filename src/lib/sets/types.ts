/**
 * Sets: named, editable collections kept in the browser and applied to a card folder
 * (docs/plan/sets.md, docs/plan/sets-build.md §3). Owned by SET0, which plays the WP0 role for
 * Sets: every later Sets package builds against these types.
 */
import type { LoadInfo } from '@/lib/card/types'

/** A Set's id, from `crypto.randomUUID()`. */
export type SetId = string

/** Where a Set came from, so the UI can say "Copy of …" or "Imported from …". */
type SetOrigin =
  | { kind: 'new' }
  | { kind: 'copy'; setId: SetId }
  | { kind: 'card'; cardLabel: string }
  /** Imported from a zip laid out like a card (docs/plan/set-zip-import.md). */
  | { kind: 'zip'; fileName: string }

/** The last time a Set was applied to a card, for matching an opened card and spotting drift. */
interface SetApplied {
  cardLabel: string
  at: number
  /** SHA-256, hex, of the manifest text that apply wrote. */
  manifestHash: string
}

export interface SetRecord {
  id: SetId
  name: string
  createdAt: number
  updatedAt: number
  /**
   * What the Set writes to a card, exactly as it will land there, so `model.ts` edits and
   * `validate()` work on it unchanged. Slot `file` values are card paths.
   */
  info: LoadInfo
  /**
   * The Library sample id behind each card path `info` uses, keyed by the lower-cased card path,
   * since paths compare without case on the card's FAT.
   */
  files: Record<string, string>
  origin: SetOrigin
  /** The last time this Set was applied to a card. */
  applied?: SetApplied
}

/** A saved state of a Set, kept for undo. */
export interface SetVersion {
  setId: SetId
  savedAt: number
  info: LoadInfo
  files: Record<string, string>
}

/** How many versions a store keeps for each Set; `put` drops the oldest beyond this. */
export const SET_VERSION_LIMIT = 20

export interface SetStore {
  /** Every Set, most recently updated first. Manifests are small, so this returns them whole. */
  list(): Promise<SetRecord[]>
  get(id: SetId): Promise<SetRecord | undefined>
  /** Saves the Set and keeps a version (the oldest beyond `SET_VERSION_LIMIT` is dropped). */
  put(set: SetRecord): Promise<void>
  /** Deletes the Set and its versions. Never touches the Library. */
  remove(id: SetId): Promise<void>
  /** The Set's saved versions, newest first; empty for an unknown Set. */
  versions(id: SetId): Promise<SetVersion[]>
  /** Ids of the Sets that use a Library sample. */
  usedBy(sampleId: string): Promise<SetId[]>
  /** Calls `listener` after each change. Returns a function that stops the calls. */
  subscribe(listener: () => void): () => void
}
