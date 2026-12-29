/**
 * Fixture Sets (docs/plan/sets-build.md §3), built from the card fixtures so a Set and the card it
 * came from agree byte for byte.
 *
 * Imports are relative, like the other fixtures, because Playwright may load this file.
 */
import { KIT_EMPTY, KIT_KEYS, MANIFEST_PATH, type LoadInfo } from '../../lib/card/types.ts'
import type { SetRecord } from '../../lib/sets/types.ts'
import { readWavInfo } from '../../lib/wav/read.ts'
import { MemorySampleLibrary } from '../../lib/workspace/memory-sample-library.ts'
import type { SampleLibrary } from '../../lib/workspace/types.ts'
import { typicalCard, type CardFixture } from './cards.ts'

/** When the fixture Sets were made: 2023-11-14, the same instant the fake device's library uses. */
export const SET_FIXTURE_TIME = 1_700_000_000_000

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const bytesOf = (data: Uint8Array | string) =>
  typeof data === 'string' ? encoder.encode(data) : data

const baseName = (path: string) =>
  path
    .split('/')
    .pop()!
    .replace(/\.wav$/i, '')

/**
 * Adds every WAV on `card` to `library`, as an import would (the card copy is both the original
 * and the MD-7 copy), and returns the Library sample id behind each lower-cased card path.
 */
export async function libraryFromCard(
  card: CardFixture,
  library: SampleLibrary,
): Promise<Record<string, string>> {
  const files: Record<string, string> = {}
  for (const [path, data] of card.files) {
    if (!/\.wav$/i.test(path)) continue
    const bytes = bytesOf(data)
    const read = readWavInfo(bytes)
    if (read.status !== 'ok') throw new Error(`Fixture WAV ${path} doesn't parse: ${read.status}`)
    const sample = await library.add({
      name: baseName(path),
      fileName: path.split('/').pop()!,
      original: bytes,
      originalInfo: read.info,
      md7: bytes,
      md7Info: read.info,
    })
    files[path.toLowerCase()] = sample.id
  }
  return files
}

/** The manifest on a fixture card, which the fixtures print from a typed `LoadInfo`. */
export function cardInfo(card: CardFixture): LoadInfo {
  const manifest = card.files.find(([path]) => path === MANIFEST_PATH)
  if (!manifest) throw new Error(`Fixture card ${card.name} has no manifest`)
  return JSON.parse(decoder.decode(bytesOf(manifest[1]))) as LoadInfo
}

/** A new Set with nothing in it: no slots and an empty kit. */
export function emptySet(overrides: Partial<SetRecord> = {}): SetRecord {
  return {
    id: 'set-empty',
    name: 'Empty',
    createdAt: SET_FIXTURE_TIME,
    updatedAt: SET_FIXTURE_TIME,
    info: {
      version: 3,
      trim_unit: 'frames',
      kit: Array<number>(KIT_KEYS).fill(KIT_EMPTY),
      slots: [],
    },
    files: {},
    origin: { kind: 'new' },
    ...overrides,
  }
}

/**
 * The Set an import of `typicalCard()` gives, with a library holding its WAVs. `files` covers
 * exactly the paths the manifest uses, so the unassigned `COWBELL.wav` is in the library but not
 * the Set. Another `card`, such as `shortCard()`, gives the Set an import of that one would.
 */
export function typicalSet(): Promise<{ set: SetRecord; library: MemorySampleLibrary }>
export function typicalSet<T extends SampleLibrary>(
  library: T,
  card?: CardFixture,
): Promise<{ set: SetRecord; library: T }>
export async function typicalSet(
  library: SampleLibrary = new MemorySampleLibrary({ now: () => SET_FIXTURE_TIME }),
  card = typicalCard(),
): Promise<{ set: SetRecord; library: SampleLibrary }> {
  const all = await libraryFromCard(card, library)
  const info = cardInfo(card)
  const files: Record<string, string> = {}
  for (const slot of info.slots) files[slot.file.toLowerCase()] = all[slot.file.toLowerCase()]
  const set: SetRecord = {
    id: 'set-typical',
    name: 'Typical',
    createdAt: SET_FIXTURE_TIME,
    updatedAt: SET_FIXTURE_TIME,
    info,
    files,
    origin: { kind: 'card', cardLabel: card.name },
  }
  return { set, library }
}
