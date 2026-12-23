/**
 * The sets on one SD card (docs/plan/sysex-sync.md §5). `load_info.json` is the set the MD-7
 * plays; each set also has its own copy in `SETS/<id>.json`, which is a manifest with an `id` and
 * a `name`, so copying it over `load_info.json` is enough to switch. `SETS/active` holds the id of
 * the active one. Both are untrusted: anyone can edit a card.
 */
import { baseName, normaliseCardPath, type CardEntry, type CardStore } from '@/lib/card/card-store'
import { parseCJson } from '@/lib/card/cjson'
import { parseLoadInfo } from '@/lib/card/parse'
import { serialiseLoadInfo } from '@/lib/card/serialise'
import { LIMITS, type LoadInfo } from '@/lib/card/types'

export const SETS_DIR = 'SETS'
export const ACTIVE_PATH = `${SETS_DIR}/active`

export const CARD_SET_LIMITS = {
  /** Set files read from one card; any more count as unreadable. */
  sets: 128,
  fileBytes: LIMITS.manifestMaxBytes,
  activeBytes: 128,
  nameChars: 100,
} as const

/** Ids name files, so nothing that could be a path. `crypto.randomUUID()` passes. */
const ID = /^[A-Za-z0-9_-]{1,64}$/

export const setFilePath = (id: string) => `${SETS_DIR}/${id}.json`

export interface CardSet {
  id: string
  name: string
  info: LoadInfo
}

export interface CardSets {
  /** By name. */
  sets: CardSet[]
  /**
   * Set files that can't be read. What they use is unknown, so nothing may be removed from a card
   * that has any.
   */
  broken: string[]
  /** The id in `SETS/active`, when it holds one. */
  pointer: string | null
}

export const noCardSets = (): CardSets => ({ sets: [], broken: [], pointer: null })

/** Whether a manifest could be read at all, however many records it then dropped. */
export function readManifestText(text: string): LoadInfo | null {
  const { info, issues } = parseLoadInfo(text)
  const unreadable = issues.some(
    (issue) => issue.code === 'manifest.invalid-json' || issue.code === 'manifest.too-large',
  )
  return unreadable ? null : info
}

/** A card path as FAT compares it, or `null` for one that climbs out of its folder. */
export function pathKey(path: string): string | null {
  try {
    return normaliseCardPath(path).toLowerCase()
  } catch {
    return null
  }
}

export function serialiseSetFile({ id, name, info }: CardSet): string {
  return serialiseLoadInfo(info, [
    ['id', id],
    ['name', name],
  ])
}

const cleanName = (name: string) =>
  name
    .replace(/\p{Cc}/gu, ' ')
    .trim()
    .slice(0, CARD_SET_LIMITS.nameChars)

function parseSetFile(id: string, text: string): CardSet | null {
  const info = readManifestText(text)
  if (!info || info.slots.some((record) => pathKey(record.file) === null)) return null
  const root = parseCJson(text)?.value as Record<string, unknown> | undefined
  if (!root || root.id !== id || typeof root.name !== 'string') return null
  if (!Array.isArray(root.slots) || !Array.isArray(root.kit)) return null
  return { id, name: cleanName(root.name) || id, info }
}

/** Reads at most one byte past `max`, so an oversized file is noticed without reading it all. */
async function readText(store: CardStore, path: string, max: number): Promise<string | null> {
  try {
    const bytes = await store.readRange(path, 0, max + 1)
    return bytes.byteLength > max ? null : new TextDecoder().decode(bytes)
  } catch {
    return null
  }
}

/**
 * `load_info.json`'s text, or `null` for one over the size limit, which isn't read. The card
 * still has a manifest then: callers must not take it for a card without one.
 */
export async function readManifestFile(
  store: CardStore,
  { path, size = 0 }: CardEntry,
): Promise<string | null> {
  const max = LIMITS.manifestMaxBytes
  if (size > max) return null
  // Bounded for a listing that gave no size.
  const bytes = await store.readRange(path, 0, max + 1)
  return bytes.byteLength > max ? null : new TextDecoder().decode(bytes)
}

export async function readCardSets(
  store: CardStore,
  entries: readonly CardEntry[],
): Promise<CardSets> {
  const result = noCardSets()
  const prefix = `${SETS_DIR.toLowerCase()}/`
  let count = 0
  for (const entry of entries) {
    if (entry.kind !== 'file' || !entry.path.toLowerCase().startsWith(prefix)) continue
    const name = entry.path.slice(prefix.length)
    // Subfolders, and the `._` files macOS leaves on FAT cards, aren't sets.
    if (name.includes('/') || baseName(name).startsWith('.')) continue
    if (name.toLowerCase() === 'active') {
      const text = await readText(store, entry.path, CARD_SET_LIMITS.activeBytes)
      const id = text?.trim() ?? ''
      if (ID.test(id)) result.pointer = id
      continue
    }
    if (!/\.json$/i.test(name)) continue
    const id = name.slice(0, -'.json'.length)
    const readable = ID.test(id) && ++count <= CARD_SET_LIMITS.sets
    const text = readable ? await readText(store, entry.path, CARD_SET_LIMITS.fileBytes) : null
    const set = text === null ? null : parseSetFile(id, text)
    if (set) result.sets.push(set)
    else result.broken.push(entry.path)
  }
  result.sets.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
  return result
}

/**
 * The set the card plays. A set whose manifest `load_info.json` holds wins, so a switch that
 * stopped half way, or one made on the device, is still read right. Otherwise it's the one
 * `SETS/active` names, `changed`: the MD-7 has rewritten `load_info.json` since.
 */
export function activeOnCard(
  cardSets: CardSets,
  manifestText: string | undefined,
): { id: string | null; changed: boolean } {
  if (manifestText === undefined) return { id: null, changed: false }
  const info = readManifestText(manifestText)
  const pointed = cardSets.sets.find((set) => set.id === cardSets.pointer)
  if (info) {
    const text = serialiseLoadInfo(info)
    const holds = (set: CardSet) => serialiseLoadInfo(set.info) === text
    const match = pointed && holds(pointed) ? pointed : cardSets.sets.find(holds)
    if (match) return { id: match.id, changed: false }
  }
  return pointed ? { id: pointed.id, changed: true } : { id: null, changed: false }
}
