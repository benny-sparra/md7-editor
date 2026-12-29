/**
 * A Set from a zip laid out like a card (docs/plan/set-zip-import.md): a Set export, a card backup
 * or a card folder zipped whole. The zip is untrusted, so its directory is checked before anything
 * is inflated, and only the manifest and the files it uses are inflated at all.
 */
import type { UnzipFileInfo } from 'fflate'

import type { CardEntry } from '@/lib/card/card-store'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { parseLoadInfo } from '@/lib/card/parse'
import { LIMITS, MANIFEST_PATH, type Issue, type LoadInfo } from '@/lib/card/types'
import type { SampleLibrary } from '@/lib/workspace/types'

import { importCard } from './import-card'
import type { SetRecord } from './types'

export type SetZipErrorCode =
  /** Not a zip file, or one `fflate` can't read. */
  | 'not-a-zip'
  /** The zip, or the files its manifest uses, are over `SET_ZIP_LIMITS`. */
  | 'too-large'
  | 'too-many-files'
  /** An entry's name leaves the zip's root: `..`, an absolute path or a drive letter. */
  | 'unsafe-path'
  /** No `load_info.json` at the root, or in a single top folder. */
  | 'no-manifest'
  /** The manifest is too large for the device, or isn't JSON the device can read. */
  | 'invalid-manifest'

export class SetZipError extends Error {
  readonly code: SetZipErrorCode

  constructor(code: SetZipErrorCode, options?: ErrorOptions) {
    super(code, options)
    this.name = 'SetZipError'
    this.code = code
  }
}

const MiB = 1024 ** 2

/** What a zip may hold before it's refused. A full Set is usually well under 50 MiB. */
export const SET_ZIP_LIMITS = {
  /** The zip file itself, checked before it's read into memory. */
  zipBytes: 512 * MiB,
  /** The declared sizes of the files the manifest uses, added up. */
  usedBytes: 512 * MiB,
  /** Entries in the zip's directory, files and folders alike. */
  entries: 4096,
}

/** A `File`, or anything shaped like one. */
export interface SetZipSource {
  readonly name: string
  readonly size?: number
  arrayBuffer(): Promise<ArrayBuffer>
}

interface ZipEntry {
  /** The name as the zip spells it, for `unzipSync`'s filter. */
  name: string
  /** `a/b/c`, with `\` read as `/` and empty and `.` segments dropped. */
  path: string
  /** The larger of the stored and declared sizes, which bounds what inflating it allocates. */
  bytes: number
}

/** The entry's path inside the zip, or null when it would leave the zip's root. */
export function safePath(name: string): string | null {
  const path = name.replaceAll('\\', '/')
  if (path.startsWith('/') || /^[A-Za-z]:/.test(path) || path.includes('\0')) return null
  const segments = path.split('/').filter((segment) => segment !== '' && segment !== '.')
  return segments.includes('..') ? null : segments.join('/')
}

/** Calls `unzipSync`, turning anything it throws other than our own refusals into `not-a-zip`. */
async function unzip(bytes: Uint8Array, filter: (file: UnzipFileInfo) => boolean) {
  // Loaded with the first zip, so the zip code stays out of the main chunk.
  const { unzipSync } = await import('fflate')
  try {
    return unzipSync(bytes, { filter })
  } catch (error) {
    if (error instanceof SetZipError) throw error
    throw new SetZipError('not-a-zip', { cause: error })
  }
}

/** Lists the zip's directory without inflating anything, refusing it if it isn't safe. */
export async function listEntries(
  bytes: Uint8Array,
  limit = SET_ZIP_LIMITS.entries,
): Promise<ZipEntry[]> {
  const entries: ZipEntry[] = []
  await unzip(bytes, (file) => {
    if (entries.length >= limit) throw new SetZipError('too-many-files')
    const path = safePath(file.name)
    if (path === null) throw new SetZipError('unsafe-path')
    if (path !== '') {
      entries.push({ name: file.name, path, bytes: Math.max(file.size, file.originalSize) })
    }
    return false
  })
  return entries
}

/** Folders and files that say nothing about the card: macOS's zip leftovers and hidden files. */
const isNoise = (path: string) => path === '__MACOSX' || path.startsWith('.')

/**
 * The folder the card's root is in: `''` when the manifest is at the top, or the one folder
 * everything sits in when a card folder was zipped whole. Null when there's no manifest.
 */
function findRoot(entries: readonly ZipEntry[]): string | null {
  const paths = new Set(entries.map((entry) => entry.path.toLowerCase()))
  if (paths.has(MANIFEST_PATH)) return ''
  const tops = new Set(
    entries.map((entry) => entry.path.split('/')[0]).filter((top) => !isNoise(top)),
  )
  if (tops.size !== 1) return null
  const [top] = tops
  return paths.has(`${top.toLowerCase()}/${MANIFEST_PATH}`) ? top : null
}

export interface SetZipContents {
  /** The card the zip holds, read only: the manifest and the files it uses. */
  store: MemoryCardStore
  entries: CardEntry[]
  info: LoadInfo
  /** The manifest's warnings from `parseLoadInfo`. */
  issues: Issue[]
}

/**
 * Reads a zip laid out like a card. Throws `SetZipError` when the zip isn't safe to read, has no
 * manifest or has one the device couldn't read.
 */
export async function readSetZip(bytes: Uint8Array, label: string): Promise<SetZipContents> {
  if (bytes.byteLength > SET_ZIP_LIMITS.zipBytes) throw new SetZipError('too-large')
  const entries = await listEntries(bytes)
  const root = findRoot(entries)
  if (root === null) throw new SetZipError('no-manifest')
  const prefix = root === '' ? '' : `${root.toLowerCase()}/`
  // Card paths, lower-cased, to the zip entry that holds each.
  const files = new Map<string, ZipEntry>()
  for (const entry of entries) {
    const lower = entry.path.toLowerCase()
    if (lower.startsWith(prefix)) files.set(lower.slice(prefix.length), entry)
  }

  const manifest = files.get(MANIFEST_PATH)!
  if (manifest.bytes > LIMITS.manifestMaxBytes) throw new SetZipError('invalid-manifest')
  const { [manifest.name]: manifestBytes } = await unzip(
    bytes,
    (file) => file.name === manifest.name,
  )
  const { info, issues } = parseLoadInfo(new TextDecoder().decode(manifestBytes))
  if (issues.some((issue) => issue.severity === 'error' && issue.code.startsWith('manifest.'))) {
    throw new SetZipError('invalid-manifest')
  }

  // Only the files the manifest uses are inflated; their declared sizes are checked first.
  const used = new Map<string, string>()
  let total = 0
  for (const { file } of info.slots) {
    const entry = files.get(file.toLowerCase())
    if (!entry || used.has(entry.name)) continue
    used.set(entry.name, entry.path.slice(prefix.length))
    total += entry.bytes
  }
  if (total > SET_ZIP_LIMITS.usedBytes) throw new SetZipError('too-large')
  const inflated = await unzip(bytes, (file) => used.has(file.name))

  const store = new MemoryCardStore(
    [
      [MANIFEST_PATH, manifestBytes],
      ...[...used].map(([name, path]): [string, Uint8Array] => [path, inflated[name]]),
    ],
    { label, writable: false },
  )
  const cardEntries: CardEntry[] = []
  for await (const entry of store.walk()) cardEntries.push(entry)
  return { store, entries: cardEntries, info, issues }
}

export interface SetZipImport {
  set: SetRecord
  /** The manifest's warnings, then the files that couldn't be added (as `importCard` gives). */
  issues: Issue[]
}

/**
 * Reads a zip and keeps it as a new Set named `name`, adding each WAV its manifest uses to the
 * Library. Throws `SetZipError` for a zip it refuses.
 */
export async function importSetZip(
  source: SetZipSource,
  library: SampleLibrary,
  options: { name: string; id?: string; now?: () => number },
): Promise<SetZipImport> {
  if (source.size !== undefined && source.size > SET_ZIP_LIMITS.zipBytes) {
    throw new SetZipError('too-large')
  }
  const { store, entries, info, issues } = await readSetZip(
    new Uint8Array(await source.arrayBuffer()),
    options.name,
  )
  const result = await importCard(store, entries, info, library, options)
  return {
    set: { ...result.set, origin: { kind: 'zip', fileName: source.name } },
    issues: [...issues, ...result.issues],
  }
}
