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

/** What this browser wants the card to have for one patch. */
export interface PatchVersionChange {
  index: number
  /** The user's version, or null for the factory's, which has no line in the file. */
  wire: string | null
  /** The version this browser last saved to a card, if the card should still have it. */
  saved?: string | undefined
}

export interface CardPatchMerge {
  /** The file's new text, or null when there is nothing to write. */
  text: string | null
  /**
   * Patches left as the card has them, because its version is neither the new one nor the one this
   * browser saved: another browser put it there.
   */
  conflicts: number[]
  /** The file is some other kind, so nothing was merged into it. */
  foreign: boolean
}

const lineNumber = (line: string) => {
  const match = /^(\d{1,3}) /.exec(line)
  return match ? Number(match[1]) : null
}

/**
 * Puts `changes` into the card's `patches.txt`, whose text is `text`, or null when it has none.
 * Every other line stays as it is, even one this app can't read. `replace` overwrites versions
 * from elsewhere, and a file of some other kind, rather than reporting them.
 */
export function mergeCardPatches(
  text: string | null,
  changes: readonly PatchVersionChange[],
  { replace = false } = {},
): CardPatchMerge {
  const card = text === null ? null : parseCardPatches(text)
  const foreign = card?.foreign ?? false
  if (foreign && !replace) {
    return { text: null, conflicts: changes.map(({ index }) => index), foreign }
  }
  const write: PatchVersionChange[] = []
  const conflicts: number[] = []
  for (const change of changes) {
    const onCard = card?.patches.get(change.index) ?? null
    if (onCard === change.wire) continue
    if (replace || onCard === null || onCard === change.saved) write.push(change)
    else conflicts.push(change.index)
  }
  if (write.length === 0 && !foreign) return { text: null, conflicts, foreign }

  const changed = new Set(write.map(({ index }) => index))
  const lines = (foreign || text === null ? `${HEADER}\n` : text)
    .split('\n')
    .filter((line, at) => at === 0 || !changed.has(lineNumber(line) ?? -1))
  if (lines.at(-1) === '') lines.pop()
  for (const { index, wire } of write) {
    if (wire === null) continue
    const after = lines.findIndex((line, at) => at > 0 && (lineNumber(line) ?? -1) > index)
    lines.splice(after < 0 ? lines.length : after, 0, `${index} ${wire}`)
  }
  return { text: [...lines, ''].join('\n'), conflicts, foreign }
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
