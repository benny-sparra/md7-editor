/**
 * Local workspace interfaces. Owned by WP0; WP6 implements them over IndexedDB (metadata) and the
 * Origin Private File System (WAV bytes). See docs/plan/README.md §3.
 */
import type { EditOp, MusicalKey, SampleMusic, WavInfo } from '@/lib/wav/types'

/** How an edited sample was made: its original is the unedited audio, and these edits applied to
 * it give the MD-7 copy. */
interface SampleDerivation {
  /** The name of the sample or card file that was edited, for "Made from …". */
  name: string
  edits: EditOp[]
}

/**
 * What a sample is for in a kit (docs/plan/tagging.md §5): a fixed list, so a kit template can
 * rely on it. The ids are stored; their labels come from the locale files.
 */
export const SAMPLE_ROLES = [
  'kick',
  'snare',
  'rim',
  'clap',
  'closed-hat',
  'open-hat',
  'tom',
  'cymbal',
  'perc',
  'bass',
  'synth',
  'vox',
  'fx',
] as const

export type SampleRole = (typeof SAMPLE_ROLES)[number]

/**
 * What a sample is, measured from what it stores rather than set by anyone (tagging.md §6).
 * `edited` means it was made from other audio: an edit or a loop slice.
 */
export const SAMPLE_FACETS = [
  'one-shot',
  'loop',
  'fits-sampler',
  'mono',
  'stereo',
  'edited',
] as const

export type SampleFacet = (typeof SAMPLE_FACETS)[number]

export interface LibrarySample {
  /**
   * SHA-256, hex, of the original file's bytes, so importing the same file twice reuses it. For an
   * edited sample it is the hash of the MD-7 copy instead, since several edits share one original.
   */
  id: string
  name: string
  source: {
    fileName: string
    /** Null when the original isn't a WAV (it was decoded by the browser). */
    info: WavInfo | null
    mimeType?: string
  }
  /** The canonical 16-bit PCM copy that goes on the card. */
  md7: {
    info: WavInfo
    bytes: number
    /**
     * SHA-256, hex, of the MD-7 copy's bytes, which is what a card file is matched against
     * (docs/plan/sets-build.md §2). `add()` always fills it; it is optional because samples added
     * before it existed lack it until Sets sync fills it in.
     */
    sha256?: string
  }
  tags: string[]
  /** What the sample is for in a kit, once the user has chosen or accepted one. */
  role?: SampleRole
  /**
   * Tempo, key and the one-shot flag: read from the file or its name on import, and changed by
   * hand (docs/plan/import-metadata.md §4). Absent, never empty, when nothing is known.
   */
  music?: SampleMusic
  addedAt: number
  /** Set when this sample was made by editing other audio (docs/plan/sample-editing.md §5). */
  derivedFrom?: SampleDerivation
}

export interface SampleQuery {
  text?: string
  /** Tags a sample must all carry. Tags compare without case. */
  tags?: string[]
  /** Tags a sample must carry none of. */
  notTags?: string[]
  /** The role a sample must have, or `none` for samples without one. */
  role?: SampleRole | 'none'
  /** Facets a sample must all have (`sampleFacets`). */
  facets?: SampleFacet[]
  /** The tempo a sample must have, ends included. One without a tempo never matches. */
  bpm?: { min?: number; max?: number }
  /** The key a sample must have. Without `minor`, any scale on that note matches. */
  key?: MusicalKey
}

/**
 * What `SampleLibrary.update` can change. A `role` of null takes the sample's role away. `music`
 * replaces all of it, so an empty one takes it away.
 */
export interface SampleChanges {
  name?: string
  tags?: string[]
  role?: SampleRole | null
  music?: SampleMusic
}

export interface StorageUsage {
  used: number
  quota: number
  persisted: boolean
}

export interface SampleLibrary {
  add(input: {
    name: string
    fileName: string
    original: Uint8Array
    originalInfo: WavInfo | null
    mimeType?: string
    md7: Uint8Array
    md7Info: WavInfo
    tags?: string[]
    role?: SampleRole
    music?: SampleMusic
    derivedFrom?: SampleDerivation
  }): Promise<LibrarySample>
  get(id: string): Promise<LibrarySample | undefined>
  list(query?: SampleQuery): Promise<LibrarySample[]>
  readMd7(id: string): Promise<Uint8Array>
  readOriginal(id: string): Promise<Uint8Array>
  update(id: string, changes: SampleChanges): Promise<LibrarySample>
  /**
   * Stores `md7.sha256` for a sample added before it existed, once Sets sync has worked it out
   * (docs/plan/sets-build.md §2). Does nothing for a sample that already has one or is gone.
   */
  fillMd7Hash(id: string, sha256: string): Promise<void>
  remove(id: string): Promise<void>
  usage(): Promise<StorageUsage>
  requestPersistence(): Promise<boolean>
}

export interface PatchMeta {
  index: number
  favourite: boolean
  /** The user's own labels, trimmed, without empty or repeated ones. */
  tags: string[]
  /** The user's own name for it. Without one it goes by the factory's. */
  name?: string
  /**
   * The user's own version of a Juno-106 factory patch: its tone data in hex (`junoToHex`). The
   * factory data is never changed; without this the patch plays as the factory made it.
   */
  juno?: string
  /** The same for a DX7 factory patch: its 156-byte voice in hex (`dx7ToHex`). */
  dx7?: string
  /**
   * The AMY text of the version this browser last saved to a card. Saving again replaces that one
   * without asking, and any other only after asking.
   */
  saved?: string
}

export interface PatchMetaStore {
  all(): Promise<PatchMeta[]>
  set(meta: PatchMeta): Promise<void>
}

/** Card files starred on the Samples screen. Paths compare without case, as on the card's FAT. */
export interface SampleFavouriteStore {
  /** Every starred card path, lower-cased. */
  all(): Promise<string[]>
  set(file: string, favourite: boolean): Promise<void>
}

/** The last manifest seen on a card, for "what changed" and undo. */
export interface CardSnapshot {
  cardLabel: string
  takenAt: number
  manifestText: string
}

export interface CardSnapshotStore {
  latest(cardLabel: string): Promise<CardSnapshot | undefined>
  list(cardLabel: string): Promise<CardSnapshot[]>
  add(snapshot: CardSnapshot): Promise<void>
  /** Calls `listener` after each `add`. Returns a function that stops the calls. */
  subscribe(listener: () => void): () => void
}
