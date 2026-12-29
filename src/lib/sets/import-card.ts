/**
 * Keeps a card's contents as a new Set (docs/plan/sets-build.md §2, "Import card as Set"). Each
 * WAV the manifest uses goes into the Library with the card bytes as both the original and the
 * MD-7 copy, so the Library's hash of the card copy matches the file on the card.
 */
import { ownValue } from '@/lib/own-value'
import { isHashingStore } from '@/lib/card/adapters/device-card-store'
import { baseName, type CardEntry, type CardStore } from '@/lib/card/card-store'
import type { Issue, LoadInfo } from '@/lib/card/types'
import { readWavInfo } from '@/lib/wav/read'
import { importedMusic } from '@/lib/workspace/music'
import { sha256Hex } from '@/lib/workspace/samples-shared'
import type { SampleLibrary } from '@/lib/workspace/types'

import type { SetRecord } from './types'

export interface ImportResult {
  set: SetRecord
  /**
   * Files the manifest uses that couldn't be added: `slot.file-missing` or `wav.unreadable`. The
   * Set still names them, so its manifest matches the card's.
   */
  issues: Issue[]
}

export interface ImportOptions {
  /** Defaults to the card's label. */
  name?: string
  id?: string
  now?: () => number
  /** A Library sample already holding this card file, so it needn't be read. */
  known?: (path: string, entry: CardEntry) => Promise<string | undefined>
}

/**
 * `known` for a card holding samples `files` (a Set's) already names: matched by size, then by
 * hash, which the MD-7 works out itself, so unchanged audio isn't sent over USB.
 */
export function knownSamples(
  store: CardStore,
  files: Readonly<Record<string, string>>,
  library: SampleLibrary,
): NonNullable<ImportOptions['known']> {
  return async (path, entry) => {
    const sampleId = ownValue(files, path.toLowerCase())
    const sample = sampleId === undefined ? undefined : await library.get(sampleId)
    if (!sample?.md7.sha256 || entry.size !== sample.md7.bytes) return undefined
    const hash = isHashingStore(store)
      ? await store.hash(entry.path)
      : await sha256Hex(await store.read(entry.path))
    return hash === sample.md7.sha256 ? sample.id : undefined
  }
}

/**
 * `known` for a card that hashes its own files (the MD-7's): any Library sample whose MD-7 copy has
 * the file's size and hash, whatever set or path it came from. A file it can't match is read. For a
 * card in a folder it matches nothing, as hashing there means reading the file anyway.
 */
export async function librarySamples(
  store: CardStore,
  library: SampleLibrary,
): Promise<ImportOptions['known']> {
  if (!isHashingStore(store)) return undefined
  const samples = await library.list()
  return async (_path, entry) => {
    const sameSize = samples.filter(({ md7 }) => md7.sha256 && md7.bytes === entry.size)
    if (sameSize.length === 0) return undefined
    // A file the card won't hash is read like any other, which reports it if that fails too.
    const hash = await store.hash(entry.path).catch(() => undefined)
    if (hash === undefined) return undefined
    const same = sameSize.filter(({ md7 }) => md7.sha256 === hash)
    // The sample adding the file again would reuse, else one converted to these bytes.
    return (same.find(({ id }) => id === hash) ?? same[0])?.id
  }
}

const sampleName = (path: string) => baseName(path).replace(/\.wav$/i, '')

export async function importCard(
  store: CardStore,
  entries: readonly CardEntry[],
  info: LoadInfo,
  library: SampleLibrary,
  options: ImportOptions = {},
): Promise<ImportResult> {
  const onCard = new Map<string, CardEntry>()
  for (const entry of entries) {
    if (entry.kind === 'file') onCard.set(entry.path.toLowerCase(), entry)
  }

  const files = new Map<string, string>()
  const issues: Issue[] = []
  const seen = new Set<string>()
  for (const { file: path, slot } of info.slots) {
    if (seen.has(path.toLowerCase())) continue
    seen.add(path.toLowerCase())
    const entry = onCard.get(path.toLowerCase())
    if (!entry) {
      issues.push({ code: 'slot.file-missing', severity: 'error', path, slot })
      continue
    }
    const known = await options.known?.(path, entry)
    if (known !== undefined) {
      files.set(path.toLowerCase(), known)
      continue
    }
    let bytes: Uint8Array
    try {
      bytes = await store.read(entry.path)
    } catch {
      issues.push({ code: 'wav.unreadable', severity: 'error', path: entry.path })
      continue
    }
    const read = readWavInfo(bytes)
    if (read.status !== 'ok') {
      issues.push({ code: 'wav.unreadable', severity: 'error', path: entry.path })
      continue
    }
    const sample = await library.add({
      name: sampleName(entry.path),
      fileName: baseName(entry.path),
      original: bytes,
      originalInfo: read.info,
      md7: bytes,
      md7Info: read.info,
      music: importedMusic(bytes, sampleName(entry.path), read.info),
    })
    files.set(path.toLowerCase(), sample.id)
  }

  const now = (options.now ?? Date.now)()
  const set: SetRecord = {
    id: options.id ?? crypto.randomUUID(),
    name: options.name ?? store.label,
    createdAt: now,
    updatedAt: now,
    info: structuredClone(info),
    files: Object.fromEntries(files),
    origin: { kind: 'card', cardLabel: store.label },
  }
  return { set, issues }
}
