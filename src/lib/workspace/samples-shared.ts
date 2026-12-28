/** Rules both sample libraries share, so the OPFS one and the in-memory fake behave the same. */
import { matchesEveryWord, searchWords } from '@/lib/text-search'
import { hasFacet } from './facets'
import { copyMusic, matchesMusic } from './music'
import type { LibrarySample, SampleLibrary, SampleQuery, StorageUsage } from './types'

/** SHA-256 of `bytes`, as lower-case hex. */
export async function sha256Hex(bytes: Uint8Array | string): Promise<string> {
  const data = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes.slice()
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * The id a new sample gets: the hash of its original, or of its MD-7 copy when it was made by
 * editing, as several edits of one original must not collide.
 */
export const sampleId = (input: Parameters<SampleLibrary['add']>[0]) =>
  sha256Hex(input.derivedFrom ? input.md7 : input.original)

/** What tags compare by: trimmed and without case, so `Kick` and `kick` are one tag. */
export const tagKey = (tag: string) => tag.trim().toLocaleLowerCase('en')

/**
 * Tidies tags as every store keeps them: splits each entry at commas, as commas separate tags
 * wherever they're typed, trims each piece, and drops empty ones and ones repeated in any case,
 * keeping the first spelling. So no stored tag holds a comma: `['drums, 808', 'Drums']` becomes
 * `['drums', '808']`.
 */
export function normaliseTags(tags: readonly string[] = []): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const entry of tags) {
    for (const piece of entry.split(',')) {
      const tag = piece.trim()
      const key = tagKey(tag)
      if (tag === '' || seen.has(key)) continue
      seen.add(key)
      result.push(tag)
    }
  }
  return result
}

/**
 * A sample matches when it carries every tag in `tags` and none in `notTags`, ignoring case, has
 * the `role` (or none, for `none`), every facet in `facets` and the `bpm` and `key`, and every word of `text` appears,
 * ignoring case, in the name, the original file name or a tag (`matchesEveryWord`).
 */
export function matchesQuery(sample: LibrarySample, query: SampleQuery = {}): boolean {
  if (query.role !== undefined && (sample.role ?? 'none') !== query.role) return false
  if (query.facets?.some((facet) => !hasFacet(sample, facet))) return false
  if (!matchesMusic(sample.music, query)) return false
  if (query.tags?.length || query.notTags?.length) {
    const keys = new Set(sample.tags.map(tagKey))
    if (query.tags?.some((tag) => !keys.has(tagKey(tag)))) return false
    if (query.notTags?.some((tag) => keys.has(tagKey(tag)))) return false
  }
  return matchesEveryWord(searchWords(query.text ?? ''), [
    sample.name,
    sample.source.fileName,
    ...sample.tags,
  ])
}

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })

/** Natural order by name, then oldest first, then by id so the order is stable. */
export function compareSamples(a: LibrarySample, b: LibrarySample): number {
  return (
    collator.compare(a.name, b.name) ||
    a.addedAt - b.addedAt ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  )
}

/** The extension to store an original under: its own, if it has a simple one, else `bin`. */
export function originalExtension(fileName: string): string {
  const match = /\.([a-z0-9]{1,8})$/i.exec(fileName)
  return match ? match[1].toLowerCase() : 'bin'
}

/** A deep copy, so callers can't change stored records through what they're given. */
export function cloneSample(sample: LibrarySample): LibrarySample {
  return {
    id: sample.id,
    name: sample.name,
    source: {
      fileName: sample.source.fileName,
      info: sample.source.info && { ...sample.source.info },
      ...(sample.source.mimeType === undefined ? {} : { mimeType: sample.source.mimeType }),
    },
    md7: {
      info: { ...sample.md7.info },
      bytes: sample.md7.bytes,
      ...(sample.md7.sha256 === undefined ? {} : { sha256: sample.md7.sha256 }),
    },
    tags: [...sample.tags],
    ...(sample.role === undefined ? {} : { role: sample.role }),
    ...copyMusic(sample.music),
    addedAt: sample.addedAt,
    ...(sample.derivedFrom && {
      derivedFrom: {
        name: sample.derivedFrom.name,
        edits: structuredClone(sample.derivedFrom.edits),
      },
    }),
  }
}

/** The parts of `StorageManager` the library uses, every one optional, as browsers differ. */
export interface StorageManagerLike {
  estimate?: () => Promise<StorageEstimate>
  persisted?: () => Promise<boolean>
  persist?: () => Promise<boolean>
}

export const defaultStorage = (): StorageManagerLike | undefined =>
  typeof navigator === 'undefined' ? undefined : navigator.storage

/** Origin storage usage, or zeros when the browser can't say. */
export async function storageUsage(storage: StorageManagerLike | undefined): Promise<StorageUsage> {
  const [estimate, persisted] = await Promise.all([
    storage?.estimate?.().catch(() => undefined),
    storage?.persisted?.().catch(() => false),
  ])
  return {
    used: estimate?.usage ?? 0,
    quota: estimate?.quota ?? 0,
    persisted: persisted ?? false,
  }
}

/** Asks the browser not to evict the workspace. False when it says no or can't be asked. */
export async function requestStoragePersistence(
  storage: StorageManagerLike | undefined,
): Promise<boolean> {
  try {
    return (await storage?.persist?.()) ?? false
  } catch {
    return false
  }
}
