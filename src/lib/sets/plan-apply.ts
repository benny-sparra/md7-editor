/**
 * Works out what applying a Set to a card folder would write (docs/plan/sets.md §4,
 * docs/plan/sets-build.md §4). A card holds several sets (docs/plan/sysex-sync.md §5): their
 * samples share one pool, so a set's paths are moved to wherever the card already has each
 * sample, or to a free name in the card root. Pure apart from the reads it is given, so it runs
 * against `MemoryCardStore` in tests and against a real folder in the app.
 */
import { ownValue } from '@/lib/own-value'
import { isHashingStore } from '@/lib/card/adapters/device-card-store'
import { findFile } from '@/lib/card/adapters/save-manifest'
import { baseName, parentPath, type CardEntry, type CardStore } from '@/lib/card/card-store'
import { utf8Length } from '@/lib/card/parse'
import { serialiseLoadInfo } from '@/lib/card/serialise'
import { MANIFEST_PATH, MANIFEST_TMP_PATH, type Issue, type LoadInfo } from '@/lib/card/types'
import { validate } from '@/lib/card/validate'
import { cardFileName } from '@/lib/device/card-file-name'
import type { WavInfo } from '@/lib/wav/types'
import { sha256Hex } from '@/lib/workspace/samples-shared'
import type { SampleLibrary } from '@/lib/workspace/types'

import {
  SETS_DIR,
  activeOnCard,
  pathKey,
  readCardSets,
  readManifestFile,
  readManifestText,
  serialiseSetFile,
  setFilePath,
  type CardSets,
} from './card-sets'
import type { SetRecord } from './types'

/** What `planApply` needs to know about the card it is planning for. */
export interface CardState {
  /** Every entry on the card, as `CardStore.walk()` lists them. */
  entries: readonly CardEntry[]
  /** The card's `load_info.json`; `undefined` when it has none, `''` when too large to read. */
  manifestText: string | undefined
  /** The sets in the card's `SETS/` folder. */
  cardSets: CardSets
  /** SHA-256, hex, of a card file. Only called for files whose size matches the Library sample. */
  hashFile(path: string): Promise<string>
  /** The card's folder name, to tell a different card from a changed one when checking drift. */
  label?: string
}

interface PlannedWrite {
  /** A free name in the card root. */
  path: string
  sampleId: string
  bytes: number
}

/** A set's copy of its manifest, in `SETS/`. */
interface SetFileWrite {
  path: string
  text: string
  name: string
}

/** What `applyPlan` writes. */
export interface CardWrites {
  writes: PlannedWrite[]
  /**
   * The set the card plays now, saved from `load_info.json` before that is replaced, so it stays
   * on the card along with any edits made on the device. `null` when its copy is up to date.
   */
  keep: SetFileWrite | null
  /** The applied set's own copy; `null` when the card's is up to date. */
  setFile: SetFileWrite | null
  /** `load_info.json`: `kept` when another set stays active. */
  manifest: 'same' | 'changed' | 'kept'
  /** The manifest of the set being applied, printed the way the firmware does. */
  manifestText: string
  /** The id to write to `SETS/active`; `null` to leave it. */
  pointer: string | null
  /**
   * Files a manifest on the card uses now and none will after, as the card spells them. Removed
   * only if the user asks. Never a mic take, and never a file no manifest used.
   */
  removable: string[]
  /** Bytes apply writes: the WAVs, plus the files above that change. */
  totalBytes: number
}

export interface ApplyPlan extends CardWrites {
  /** Card paths that already hold the Set's audio. */
  unchanged: string[]
  /** Files no set on the card will use after applying, mic takes included. */
  dropped: string[]
  /** A set file or manifest can't be read, so nothing is offered for removal. */
  removalBlocked: boolean
  /** Card paths the Set uses that have no Library sample behind them, so nothing can be written. */
  unresolved: string[]
  /** SHA-256, hex, of `manifestText`, for `SetRecord.applied`. */
  manifestHash: string
  /** The set becomes the one the card plays. */
  activate: boolean
  /** The card plays something else, so the set may be added without making it active. */
  optional: boolean
  /** Set paths that moved, by lower-cased old path, for `renameSetPaths`. */
  renames: Record<string, string>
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

export interface PlanOptions {
  /** Whether to make the Set the card's active one, where there's a choice. Defaults to true. */
  activate?: boolean
  /**
   * The Set `load_info.json` is known to hold, for a card whose `SETS/` doesn't say, such as one
   * written before cards held several sets.
   */
  current?: { id: string; name: string }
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
  const manifest = findFile(entries, MANIFEST_PATH)
  return {
    cardSets: await readCardSets(store, entries),
    entries,
    manifestText: manifest && ((await readManifestFile(store, manifest)) ?? ''),
    // A card on the other end of a cable says what a file holds without sending it.
    hashFile: async (path) =>
      isHashingStore(store) ? store.hash(path) : sha256Hex(await store.read(path)),
    label: store.label,
  }
}

function manifestIsSame(cardText: string | undefined, setText: string): boolean {
  if (cardText === undefined) return false
  if (cardText === setText) return true
  // A manifest written by another tool may be laid out differently but say the same thing.
  const info = readManifestText(cardText)
  return info !== null && serialiseLoadInfo(info) === setText
}

/** The card's entries as they will be once the writes are done, without removals. */
function entriesAfter(
  entries: readonly CardEntry[],
  files: readonly { path: string; bytes: number }[],
): CardEntry[] {
  const after = entries
    .filter((entry) => entry.path.toLowerCase() !== MANIFEST_TMP_PATH)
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
  for (const file of files) {
    const existing = byPath.get(file.path.toLowerCase())
    if (existing) {
      existing.size = file.bytes
    } else {
      addFolders(file.path)
      add({ path: file.path, kind: 'file', size: file.bytes })
    }
  }
  return after
}

/** `info` and `files` with the paths in `renames` (by lower-cased old path) moved, all at once. */
export function renameSetPaths(
  { info, files }: Pick<SetRecord, 'info' | 'files'>,
  renames: Readonly<Record<string, string>>,
): Pick<SetRecord, 'info' | 'files'> {
  // `fromEntries`, unlike assignment, keeps a key of `__proto__`.
  const moved = Object.fromEntries(
    Object.entries(files).map(([key, sampleId]) => [
      (ownValue(renames, key) ?? key).toLowerCase(),
      sampleId,
    ]),
  )
  const slots = info.slots.map((record) => ({
    ...record,
    file: ownValue(renames, record.file.toLowerCase()) ?? record.file,
  }))
  return { info: { ...info, slots }, files: moved }
}

/** The set `load_info.json` holds now, as far as the card and the caller can tell. */
function outgoingSet(card: CardState, current: PlanOptions['current']) {
  const active = activeOnCard(card.cardSets, card.manifestText)
  const byId = (id: string) => card.cardSets.sets.find((set) => set.id === id)
  if (active.id !== null && !active.changed) return byId(active.id)
  // The caller matched the manifest byte for byte, which beats a `SETS/active` it has outgrown.
  if (current && card.manifestText !== undefined) return byId(current.id) ?? current
  return active.id === null ? undefined : byId(active.id)
}

/** The copy of the outgoing set to save before `targetId` replaces it, if it needs one. */
function keepWrite(
  card: CardState,
  outgoing: { id: string; name: string } | undefined,
  targetId: string,
): SetFileWrite | null {
  if (!outgoing || outgoing.id === targetId || card.manifestText === undefined) return null
  const info = readManifestText(card.manifestText)
  if (!info) return null
  const { id, name } = outgoing
  const existing = card.cardSets.sets.find((set) => set.id === id)
  if (existing && serialiseLoadInfo(existing.info) === serialiseLoadInfo(info)) return null
  return { path: setFilePath(id), text: serialiseSetFile({ id, name, info }), name }
}

/** Files a set writes to the card besides WAVs, with their sizes. */
function textFiles(writes: Omit<CardWrites, 'writes' | 'removable' | 'totalBytes'>) {
  const files = [writes.keep, writes.setFile].flatMap((file) =>
    file ? [{ path: file.path, bytes: utf8Length(file.text) }] : [],
  )
  if (writes.manifest === 'changed') {
    files.push({ path: MANIFEST_PATH, bytes: utf8Length(writes.manifestText) })
  }
  if (writes.pointer !== null) {
    files.push({ path: `${SETS_DIR}/active`, bytes: utf8Length(writes.pointer) })
  }
  return files
}

const totalOf = (files: readonly { bytes: number }[]) =>
  files.reduce((total, file) => total + file.bytes, 0)

/**
 * What making a set already on the card the active one writes: no audio, since every set's samples
 * are there. Null when the card has no readable set `id`.
 */
export function planActivate(
  card: CardState,
  id: string,
  current?: PlanOptions['current'],
): CardWrites | null {
  const target = card.cardSets.sets.find((set) => set.id === id)
  if (!target) return null
  const manifestText = serialiseLoadInfo(target.info)
  const files = {
    keep: keepWrite(card, outgoingSet(card, current), id),
    setFile: null,
    manifest: manifestIsSame(card.manifestText, manifestText)
      ? ('same' as const)
      : ('changed' as const),
    manifestText,
    pointer: card.cardSets.pointer === id ? null : id,
  }
  return { ...files, writes: [], removable: [], totalBytes: totalOf(textFiles(files)) }
}

export async function planApply(
  set: SetRecord,
  card: CardState,
  library: SampleLibrary,
  options: PlanOptions = {},
): Promise<ApplyPlan> {
  const onCard = filesByPath(card.entries)
  const { cardSets } = card
  const outgoing = outgoingSet(card, options.current)
  const optional = card.manifestText !== undefined && outgoing?.id !== set.id
  const activate = !optional || (options.activate ?? true)
  const loadInfo = card.manifestText === undefined ? undefined : readManifestText(card.manifestText)
  const cardCopy = cardSets.sets.find((item) => item.id === set.id)

  const writes: PlannedWrite[] = []
  const unchanged: string[] = []
  const unresolved: string[] = []
  const renames = new Map<string, string>()
  const filledHashes: Record<string, string> = {}
  const wavByKey = new Map<string, WavInfo>()

  const cardHashes = new Map<string, Promise<string>>()
  const cardHash = (path: string) => {
    let hash = cardHashes.get(path)
    if (!hash) cardHashes.set(path, (hash = card.hashFile(path)))
    return hash
  }
  const libraryHash = async (sampleId: string, known: string | undefined) => {
    if (known !== undefined) return known
    filledHashes[sampleId] ??= await sha256Hex(await library.readMd7(sampleId))
    return filledHashes[sampleId]
  }

  // Where else a sample may already be: this set's copy, the root pool, then any other manifest.
  const manifests = [loadInfo, ...cardSets.sets.map((item) => item.info)]
  const used = manifests.flatMap((info) => (info ? manifestPaths(info) : []))
  const pool = [
    ...(cardCopy ? manifestPaths(cardCopy.info) : []),
    ...[...onCard.values()].map((entry) => entry.path).filter((path) => !path.includes('/')),
    ...used,
  ].filter((path) => /\.wav$/i.test(path))

  const missing: { path: string; sampleId: string; hash: string; bytes: number }[] = []
  for (const path of manifestPaths(set.info)) {
    const key = path.toLowerCase()
    const sampleId = ownValue(set.files, key)
    const sample = sampleId === undefined ? undefined : await library.get(sampleId)
    if (!sample || sampleId === undefined) {
      unresolved.push(path)
      continue
    }
    wavByKey.set(key, sample.md7.info)
    const bytes = sample.md7.bytes
    const hash = await libraryHash(sampleId, sample.md7.sha256)
    let found: CardEntry | undefined
    for (const candidate of [path, ...pool]) {
      const entry = onCard.get(candidate.toLowerCase())
      // Size first: a different size is a different file without reading it (sets-build.md §2).
      if (!entry || (entry.size !== undefined && entry.size !== bytes)) continue
      if ((await cardHash(entry.path)) === hash) {
        found = entry
        break
      }
    }
    if (!found) {
      missing.push({ path, sampleId, hash, bytes })
      continue
    }
    unchanged.push(found.path)
    if (found.path.toLowerCase() !== key) renames.set(key, found.path)
  }

  // New names avoid everything in the root, so nothing on the card is ever written over.
  const taken = card.entries.flatMap((entry) => (entry.path.includes('/') ? [] : entry.path))
  const added = new Map<string, string>()
  for (const { path, sampleId, hash, bytes } of missing) {
    const key = path.toLowerCase()
    let target = added.get(hash)
    if (target === undefined) {
      const name = cardFileName(baseName(path), '', taken)
      target = name.toLowerCase() === key ? path : name
      taken.push(target)
      added.set(hash, target)
      writes.push({ path: target, sampleId, bytes })
    }
    if (target.toLowerCase() !== key) renames.set(key, target)
  }

  const moved = renameSetPaths(set, Object.fromEntries(renames))
  const manifestText = serialiseLoadInfo(moved.info)
  const setText = serialiseSetFile({ id: set.id, name: set.name, info: moved.info })
  const upToDate = cardCopy && serialiseSetFile(cardCopy) === setText
  const files = {
    keep: keepWrite(card, outgoing, set.id),
    setFile: upToDate ? null : { path: setFilePath(set.id), text: setText, name: set.name },
    manifest: !activate
      ? ('kept' as const)
      : manifestIsSame(card.manifestText, manifestText)
        ? ('same' as const)
        : ('changed' as const),
    manifestText,
    pointer: null as string | null,
  }
  const nextActive = activate ? set.id : (outgoing?.id ?? null)
  if (nextActive !== null && nextActive !== cardSets.pointer) files.pointer = nextActive

  // What the card's manifests use now, and what they will use once this is written.
  const after = new Map(cardSets.sets.map((item) => [item.id, item.info]))
  if (files.keep && loadInfo && outgoing) after.set(outgoing.id, loadInfo)
  after.set(set.id, moved.info)
  const playing = activate ? moved.info : loadInfo
  let unsafePath = false
  const keysOf = (infos: readonly (LoadInfo | null | undefined)[]) =>
    new Set(
      infos.flatMap((info) =>
        (info ? manifestPaths(info) : []).flatMap((path) => {
          const key = pathKey(path)
          if (key === null) unsafePath = true
          return key ?? []
        }),
      ),
    )
  const usedAfter = keysOf([playing, ...after.values()])
  const dropped: string[] = []
  for (const key of keysOf(manifests)) {
    const entry = onCard.get(key)
    if (!entry || usedAfter.has(key) || !/\.wav$/i.test(key)) continue
    if (!key.startsWith(`${SETS_DIR.toLowerCase()}/`)) dropped.push(entry.path)
  }
  const removalBlocked = unsafePath || loadInfo === null || cardSets.broken.length > 0
  const removable = removalBlocked ? [] : dropped.filter((path) => !MIC_TAKE.test(baseName(path)))

  let drift: ApplyPlan['drift'] = 'unknown'
  const applied = set.applied
  if (applied && (card.label === undefined || card.label === applied.cardLabel)) {
    const noSets = cardSets.sets.length === 0 && cardSets.broken.length === 0
    const held =
      outgoing?.id === set.id || (noSets && !outgoing)
        ? card.manifestText
        : cardCopy && serialiseLoadInfo(cardCopy.info)
    if (held !== undefined) {
      const same =
        (await sha256Hex(held)) === applied.manifestHash || manifestIsSame(held, manifestText)
      drift = same ? 'none' : 'card-changed'
    } else if (noSets && card.manifestText === undefined) {
      drift = 'card-changed'
    }
  }

  const written = textFiles(files)
  const cardAfter = entriesAfter(card.entries, [...writes, ...written])
  const wav = new Map<string, WavInfo>()
  const wavByNewKey = new Map(
    [...wavByKey].map(([key, info]) => [(renames.get(key) ?? key).toLowerCase(), info]),
  )
  for (const entry of cardAfter) {
    const info = entry.kind === 'file' ? wavByNewKey.get(entry.path.toLowerCase()) : undefined
    if (info) wav.set(entry.path, info)
  }

  return {
    ...files,
    writes,
    unchanged,
    removable,
    dropped,
    removalBlocked,
    unresolved,
    manifestHash: await sha256Hex(manifestText),
    activate,
    optional,
    renames: Object.fromEntries(renames),
    totalBytes: totalOf(writes) + totalOf(written),
    drift,
    // The set file is a little longer than the manifest, and the MD-7 may load either.
    issues: validate(moved.info, cardAfter, wav, utf8Length(setText)),
    filledHashes,
  }
}
