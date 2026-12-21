/**
 * `patches.txt`, the file in the card's root that holds the user's own versions of factory
 * patches. The MD-7 plays each in place of the factory patch with its number. The format is the
 * sound engine's `doc/patches_file.md`: a header line, then a patch number, a space and the
 * patch's AMY text on each line. The MD-7 only reads it.
 */
export const PATCHES_PATH = 'patches.txt'

const HEADER = 'MD7-PATCHES 1'
/** The MD-7 ignores a larger file. All 256 patches, edited, come to about 150 KB. */
export const PATCHES_MAX_BYTES = 256 * 1024
/** The factory patches that can be replaced: the Juno-106 and DX7 banks. */
const PATCH_COUNT = 256

export interface CardPatches {
  /** AMY text by patch number. */
  patches: ReadonlyMap<number, string>
  /** The card has a `patches.txt` that isn't this kind of file. */
  foreign: boolean
}

/** A user's version of a factory patch, as it goes on the card. */
export interface EditedPatch {
  index: number
  name: string
  wire: string
}

export function serialiseCardPatches(patches: readonly EditedPatch[]): string {
  const lines = patches
    .toSorted((a, b) => a.index - b.index)
    .map(({ index, wire }) => `${index} ${wire}`)
  return [HEADER, ...lines, ''].join('\n')
}

/** Reads the file as the MD-7 does. The text is only ever compared, never played. */
export function parseCardPatches(text: string): CardPatches {
  const [header, ...lines] = text.split(/\r?\n/)
  const patches = new Map<number, string>()
  if (header !== HEADER) return { patches, foreign: true }
  for (const line of lines) {
    const match = /^(\d{1,3}) (\S+)$/.exec(line)
    if (match && Number(match[1]) < PATCH_COUNT) patches.set(Number(match[1]), match[2])
  }
  return { patches, foreign: false }
}

export interface CardPatchChanges {
  /** Patches the card lacks, or has another version of. */
  save: EditedPatch[]
  /** How many the card already has as they are here. */
  same: number
  /** Patch numbers the card has and `edited` doesn't, so they go back to the factory's. */
  drop: number[]
}

/** What replacing the card's patches with `edited` would change. */
export function cardPatchChanges(
  card: CardPatches,
  edited: readonly EditedPatch[],
): CardPatchChanges {
  const save = edited.filter(({ index, wire }) => card.patches.get(index) !== wire)
  const kept = new Set(edited.map(({ index }) => index))
  return {
    save,
    same: edited.length - save.length,
    drop: [...card.patches.keys()].filter((index) => !kept.has(index)).sort((a, b) => a - b),
  }
}
