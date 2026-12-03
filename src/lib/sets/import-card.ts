/**
 * Keeps a card's contents as a new Set (docs/plan/sets-build.md §2, "Import card as Set"). Each
 * WAV the manifest uses goes into the Library with the card bytes as both the original and the
 * MD-7 copy, so the Library's hash of the card copy matches the file on the card.
 */
import { baseName, type CardEntry, type CardStore } from '@/lib/card/card-store'
import type { Issue, LoadInfo } from '@/lib/card/types'
import { readWavInfo } from '@/lib/wav/read'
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

  const files: Record<string, string> = {}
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
    })
    files[path.toLowerCase()] = sample.id
  }

  const now = (options.now ?? Date.now)()
  const set: SetRecord = {
    id: options.id ?? crypto.randomUUID(),
    name: options.name ?? store.label,
    createdAt: now,
    updatedAt: now,
    info: structuredClone(info),
    files,
    origin: { kind: 'card', cardLabel: store.label },
  }
  return { set, issues }
}
