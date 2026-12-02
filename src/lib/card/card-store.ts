/**
 * The interface every SD card backend implements: File System Access (WP2), OPFS (WP2) and the
 * in-memory store used by tests (`memory-card-store.ts`).
 *
 * Paths are relative to the card root and `/`-separated, with no leading `/`, matching how the
 * firmware names files (ref 06 §3). A store behaves like a plain filesystem: it lists every entry,
 * dot-files included, and leaves device-specific filtering to validation.
 */

export interface CardEntry {
  path: string
  kind: 'file' | 'dir'
  /** Bytes, for files. */
  size?: number
}

export interface CardStore {
  /** Folder name to show the user. */
  readonly label: string
  readonly writable: boolean
  /** Direct children of `dir` (default: the root), in the store's natural order. */
  list(dir?: string): Promise<CardEntry[]>
  /** Every entry below the root, depth first, parents before children. */
  walk(): AsyncIterable<CardEntry>
  exists(path: string): Promise<boolean>
  read(path: string): Promise<Uint8Array>
  /** Up to `length` bytes from `offset`; shorter at end of file. Used for WAV headers. */
  readRange(path: string, offset: number, length: number): Promise<Uint8Array>
  /** Creates parent folders as needed and replaces an existing file. */
  write(path: string, data: Uint8Array | string): Promise<void>
  /** Removes a file, or a folder and everything in it. */
  remove(path: string): Promise<void>
  /** Moves a file, replacing any file at `to`. Used for the atomic manifest save. */
  rename(from: string, to: string): Promise<void>
}

export type CardStoreErrorCode =
  | 'not-found'
  | 'not-allowed'
  | 'read-only'
  | 'quota'
  | 'invalid-path'
  | 'not-a-file'
  | 'not-a-folder'
  | 'unknown'

export class CardStoreError extends Error {
  readonly code: CardStoreErrorCode
  readonly path: string | undefined

  constructor(code: CardStoreErrorCode, path?: string, options?: ErrorOptions) {
    super(path ? `${code}: ${path}` : code, options)
    this.name = 'CardStoreError'
    this.code = code
    this.path = path
  }
}

/**
 * Normalises a card path to `a/b/c` form. Empty, `.` and `/` mean the root and return `''`.
 * Throws `invalid-path` for `..` segments, which no store may follow.
 */
export function normaliseCardPath(path: string): string {
  const segments = path
    .replaceAll('\\', '/')
    .split('/')
    .filter((segment) => segment !== '' && segment !== '.')
  if (segments.includes('..')) throw new CardStoreError('invalid-path', path)
  return segments.join('/')
}

/** The folder part of a normalised path (`''` for the root). */
export function parentPath(path: string): string {
  const index = path.lastIndexOf('/')
  return index === -1 ? '' : path.slice(0, index)
}

/** The last segment of a path. */
export function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}
