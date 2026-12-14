/**
 * Works out what applying a Set to a card folder would write (docs/plan/sets.md §4,
 * docs/plan/sets-build.md §4). Pure apart from the reads it is given, so it runs against
 * `MemoryCardStore` in tests and against a real folder in the app.
 */
import { baseName, parentPath, type CardEntry, type CardStore } from '@/lib/card/card-store'
import { parseLoadInfo, utf8Length } from '@/lib/card/parse'
import { serialiseLoadInfo } from '@/lib/card/serialise'
import { MANIFEST_PATH, MANIFEST_TMP_PATH, type Issue, type LoadInfo } from '@/lib/card/types'
import { validate } from '@/lib/card/validate'
import type { WavInfo } from '@/lib/wav/types'
import { sha256Hex } from '@/lib/workspace/samples-shared'
import type { SampleLibrary } from '@/lib/workspace/types'

import type { SetRecord } from './types'

/** What `planApply` needs to know about the card it is planning for. */
export interface CardState {
  /** Every entry on the card, as `CardStore.walk()` lists them. */
  entries: readonly CardEntry[]
  /** The card's `load_info.json`, or `undefined` when it has none. */
  manifestText: string | undefined
  /** SHA-256, hex, of a card file. Only called for files whose size matches the Library sample. */
  hashFile(path: string): Promise<string>
  /** The card's folder name, to tell a different card from a changed one when checking drift. */
  label?: string
}

interface PlannedWrite {
  /** Card path to write: the card's own spelling when the file exists, else the Set's. */
  path: string
  sampleId: string
  bytes: number
  reason: 'missing' | 'different'
}

export interface ApplyPlan {
  writes: PlannedWrite[]
  /** Card paths that already hold the Set's audio. */
  unchanged: string[]
  /**
   * Files the card's current manifest uses and the Set doesn't, as the card spells them. Removed
   * only if the user asks. Never a mic take, and never a file no manifest used.
   */
  removable: string[]
  /**
   * Files the card's current manifest uses whose audio the MD-7 won't play after applying: the Set
   * leaves them out, or writes something else over them. As the card spells them.
   */
  dropped: string[]
  /** Card paths the Set uses that have no Library sample behind them, so nothing can be written. */
  unresolved: string[]
  manifest: 'same' | 'changed'
  /** The manifest text apply writes, printed the way the firmware does. */
  manifestText: string
  /** SHA-256, hex, of `manifestText`, for `SetRecord.applied`. */
  manifestHash: string
  /** Bytes apply writes: the WAVs, plus the manifest when it changed. */
  totalBytes: number
  /**
   * Whether the card changed since this Set was last applied: `unknown` when the Set has never
   * been applied (or was applied to another card), `none` when the card still holds that apply
   * or already matches the Set.
   */
  drift: 'none' | 'card-changed' | 'unknown'
  /** `validate()` of the Set against the card as it will be after applying, before removals. */
  issues: Issue[]
  /**
   * Hashes worked out for Library samples that had no `md7.sha256`, by sample id, so the caller
   * can store them.
   */
  filledHashes: Record<string, string>
}

/** Mic takes are the device's own recordings; sync never removes them (sets-build.md §2). */
const MIC_TAKE = /^MIC_TAKE_.*\.wav$/i

/** The card paths a manifest uses, one per file ignoring case, in slot order. */
export function manifestPaths(info: LoadInfo): string[] {
  const seen = new Map<string, string>()
  for (const record of info.slots) {
    const key = record.file.toLowerCase()
    if (!seen.has(key)) seen.set(key, record.file)
  }
  return [...seen.values()]
}

/** Card files keyed by lower-cased path, as FAT matches names without case. */
function filesByPath(entries: readonly CardEntry[]): Map<string, CardEntry> {
  const files = new Map<string, CardEntry>()
  for (const entry of entries) {
    if (entry.kind === 'file') files.set(entry.path.toLowerCase(), entry)
  }
  return files
}

/** Reads what `planApply` needs from a card: its listing, its manifest and a file hasher. */
export async function readCardState(store: CardStore): Promise<CardState> {
  const entries: CardEntry[] = []
  for await (const entry of store.walk()) entries.push(entry)
  const manifest = entries.find((entry) => entry.kind === 'file' && entry.path === MANIFEST_PATH)
  return {
    entries,
    manifestText: manifest && new TextDecoder().decode(await store.read(MANIFEST_PATH)),
    hashFile: async (path) => sha256Hex(await store.read(path)),
    label: store.label,
  }
}

function manifestIsSame(cardText: string | undefined, setText: string): boolean {
  if (cardText === undefined) return false
  if (cardText === setText) return true
  // A manifest written by another tool may be laid out differently but say the same thing.
  const { info, issues } = parseLoadInfo(cardText)
  if (issues.some((issue) => issue.severity === 'error')) return false
  return serialiseLoadInfo(info) === setText
}

/** The card's entries as they will be once `plan` is applied, without removals. */
function entriesAfter(
  entries: readonly CardEntry[],
  writes: readonly PlannedWrite[],
  manifestBytes: number,
): CardEntry[] {
  const after = entries
    .filter((entry) => entry.path !== MANIFEST_TMP_PATH && entry.path !== MANIFEST_PATH)
    .map((entry) => ({ ...entry }))
  const byPath = new Map(after.map((entry) => [entry.path.toLowerCase(), entry]))
  const add = (entry: CardEntry) => {
    after.push(entry)
    byPath.set(entry.path.toLowerCase(), entry)
  }
  const addFolders = (path: string) => {
    const folder = parentPath(path)
    if (folder === '' || byPath.has(folder.toLowerCase())) return
    addFolders(folder)
    add({ path: folder, kind: 'dir' })
  }
  for (const write of writes) {
    const existing = byPath.get(write.path.toLowerCase())
    if (existing) {
      existing.size = write.bytes
    } else {
      addFolders(write.path)
      add({ path: write.path, kind: 'file', size: write.bytes })
    }
  }
  after.unshift({ path: MANIFEST_PATH, kind: 'file', size: manifestBytes })
  return after
}

export async function planApply(
  set: SetRecord,
  card: CardState,
  library: SampleLibrary,
): Promise<ApplyPlan> {
  const onCard = filesByPath(card.entries)
  const writes: PlannedWrite[] = []
  const unchanged: string[] = []
  const unresolved: string[] = []
  const filledHashes: Record<string, string> = {}
  const wavBySetPath = new Map<string, WavInfo>()

  const libraryHash = async (sampleId: string, known: string | undefined) => {
    if (known !== undefined) return known
    filledHashes[sampleId] ??= await sha256Hex(await library.readMd7(sampleId))
    return filledHashes[sampleId]
  }

  const setPaths = manifestPaths(set.info)
  for (const path of setPaths) {
    const key = path.toLowerCase()
    const sampleId = set.files[key] as string | undefined
    const sample = sampleId === undefined ? undefined : await library.get(sampleId)
    if (!sample || sampleId === undefined) {
      unresolved.push(path)
      continue
    }
    wavBySetPath.set(key, sample.md7.info)
    const entry = onCard.get(key)
    const bytes = sample.md7.bytes
    if (!entry) {
      writes.push({ path, sampleId, bytes, reason: 'missing' })
      continue
    }
    // Size first: a different size is a different file without reading it (sets-build.md §2).
    const same =
      (entry.size === undefined || entry.size === bytes) &&
      (await card.hashFile(entry.path)) === (await libraryHash(sampleId, sample.md7.sha256))
    if (same) unchanged.push(entry.path)
    else writes.push({ path: entry.path, sampleId, bytes, reason: 'different' })
  }

  const manifestText = serialiseLoadInfo(set.info)
  const manifestBytes = utf8Length(manifestText)
  const manifest = manifestIsSame(card.manifestText, manifestText) ? 'same' : 'changed'

  const setKeys = new Set(setPaths.map((path) => path.toLowerCase()))
  const overwritten = new Set(
    writes.filter((write) => write.reason === 'different').map((write) => write.path.toLowerCase()),
  )
  const removable: string[] = []
  const dropped: string[] = []
  if (card.manifestText !== undefined) {
    for (const path of manifestPaths(parseLoadInfo(card.manifestText).info)) {
      const key = path.toLowerCase()
      const entry = onCard.get(key)
      if (!entry || key === MANIFEST_PATH || key === MANIFEST_TMP_PATH) continue
      if (!setKeys.has(key) || overwritten.has(key)) dropped.push(entry.path)
      if (!setKeys.has(key) && !MIC_TAKE.test(baseName(entry.path))) removable.push(entry.path)
    }
  }

  let drift: ApplyPlan['drift'] = 'unknown'
  const applied = set.applied
  if (applied && (card.label === undefined || card.label === applied.cardLabel)) {
    const cardHash =
      card.manifestText === undefined ? undefined : await sha256Hex(card.manifestText)
    drift = cardHash === applied.manifestHash || manifest === 'same' ? 'none' : 'card-changed'
  }

  const after = entriesAfter(card.entries, writes, manifestBytes)
  const wav = new Map<string, WavInfo>()
  for (const entry of after) {
    const info = entry.kind === 'file' ? wavBySetPath.get(entry.path.toLowerCase()) : undefined
    if (info) wav.set(entry.path, info)
  }

  const wavBytes = writes.reduce((total, write) => total + write.bytes, 0)
  return {
    writes,
    unchanged,
    removable,
    dropped,
    unresolved,
    manifest,
    manifestText,
    manifestHash: await sha256Hex(manifestText),
    totalBytes: wavBytes + (manifest === 'changed' ? manifestBytes : 0),
    drift,
    issues: validate(set.info, after, wav, manifestBytes),
    filledHashes,
  }
}
